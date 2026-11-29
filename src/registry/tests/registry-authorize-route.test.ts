import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-component'
import type { IAgentChannelBackend, IDesktopDiscoveryBackend } from '@pragmatic-tech-ai/pragmatic-platform-link'
import { ReleaseState, type ManifestRecord } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { InternalHost, InternalLink } from '../../internal/internal-host.js'
import { InternalSettings } from '../../internal/internal-settings.js'
import { RegistryAuthorizeRoute } from '../registry-authorize-route.js'
import { RegistryAuthorizer, RegistryRefusal, type IRegistryHives, type IRegistryReleases, type IRunningReleases } from '../registry-authorizer.js'

class RouteReply
{
    public constructor(public readonly Status: number, public readonly Text: string)
    {
    }
}

class StubWorld implements IRegistryHives, IRegistryReleases, IRunningReleases
{
    public static readonly Digest = 'sha256:' + '1'.repeat(64)
    public static readonly Repository = 'pragmatic-tech-ai/pragmatic-env-server'
    public readonly Manifest: ManifestRecord = {
        id: '0.1.0-early.20', image: 'x', publishedAt: '2026-11-24T00:00:00.000Z',
        release: { state: ReleaseState.Verified, images: { 'pragmatic-env-server': { repository: 'ghcr.io/' + StubWorld.Repository, digest: StubWorld.Digest } } as never },
    }
    public Revoked = false

    public GetHive(id: string): unknown
    {
        return id === 'acme' ? { id, tenantId: 't', registryRevoked: this.Revoked } : undefined
    }

    public AllManifests(): readonly ManifestRecord[]
    {
        return [this.Manifest]
    }

    public AdmittedFor(): readonly ManifestRecord[]
    {
        return [this.Manifest]
    }

    public RunningVersionsOf(): readonly string[] | undefined
    {
        return undefined
    }
}

class RouteFixture
{
    public static readonly Loopback = '127.0.0.1'
    public static readonly Secret = 'r'.repeat(40)
    public static readonly Unused = { Handle: () => Promise.reject(new Error('unused')), Discover: () => Promise.reject(new Error('unused')) }

    public static Post(host: InternalHost, bearer: string | undefined, body: unknown): Promise<RouteReply>
    {
        const address = host.Address()
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        if (bearer !== undefined)
        {
            headers.authorization = 'Bearer ' + bearer
        }
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: address.address, port: address.port, method: 'POST', path: RegistryAuthorizeRoute.Path, headers }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', chunk => chunks.push(chunk as Buffer))
                res.on('end', () => resolve(new RouteReply(res.statusCode ?? 0, Buffer.concat(chunks).toString('utf8'))))
            })
            req.on('error', reject)
            req.end(typeof body === 'string' ? body : JSON.stringify(body))
        })
    }
}

describe('RegistryAuthorizeRoute', () =>
{
    const F = RouteFixture
    let parent = ''
    let host: InternalHost
    let bearer = ''
    const world = new StubWorld()
    const ask = { HiveId: 'acme', Repository: StubWorld.Repository, Digest: StubWorld.Digest }

    before(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'registry-authorize-route-'))
        const secret = join(parent, 'internal')
        writeFileSync(secret, F.Secret)
        bearer = InternalApiCredential.FromFile(secret).Bearer()
        host = new InternalHost(new InternalSettings(0, F.Loopback, secret), {
            Agent: F.Unused as unknown as IAgentChannelBackend, Discovery: F.Unused as unknown as IDesktopDiscoveryBackend, Registry: new RegistryAuthorizer(world, world, world),
        })
        await host.Listen()
    })

    after(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    it('is its own link, absent without the authorizer', () =>
    {
        assert.ok(host.Links.includes(InternalLink.RegistryAuthorize))
        const without = new InternalHost(new InternalSettings(0, F.Loopback, join(parent, 'internal')), { Agent: F.Unused as unknown as IAgentChannelBackend, Discovery: F.Unused as unknown as IDesktopDiscoveryBackend })
        assert.ok(!without.Links.includes(InternalLink.RegistryAuthorize))
    })

    it('answers allowed, then the refusal reason, under the internal bearer only', async () =>
    {
        const allowed = await F.Post(host, bearer, ask)
        assert.deepEqual([allowed.Status, JSON.parse(allowed.Text)], [200, { Allowed: true }])
        world.Revoked = true
        assert.deepEqual(JSON.parse((await F.Post(host, bearer, ask)).Text), { Allowed: false, Reason: RegistryRefusal.Revoked })
        world.Revoked = false
        assert.deepEqual(JSON.parse((await F.Post(host, bearer, { ...ask, HiveId: 'nobody' })).Text), { Allowed: false, Reason: RegistryRefusal.UnknownHive })
        assert.equal((await F.Post(host, undefined, ask)).Status, 401)
    })

    it('refuses a body that is not exactly a hive id, a pragmatic-tech-ai repository and a sha256 digest', async () =>
    {
        assert.equal((await F.Post(host, bearer, { ...ask, Digest: 'latest' })).Status, 400)
        assert.equal((await F.Post(host, bearer, { ...ask, Repository: 'library/alpine' })).Status, 400)
        assert.equal((await F.Post(host, bearer, { ...ask, Repository: 'pragmatic-tech-ai/../x' })).Status, 400)
        assert.equal((await F.Post(host, bearer, { ...ask, Extra: 1 })).Status, 400)
        assert.equal((await F.Post(host, bearer, { HiveId: 'acme' })).Status, 400)
        assert.equal((await F.Post(host, bearer, 'not json')).Status, 400)
        assert.equal((await F.Post(host, bearer, 'x'.repeat(5000))).Status, 413)
    })
})
