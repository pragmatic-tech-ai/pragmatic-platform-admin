import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-component'
import { AgentExchangeRefusal, ConsoleAddress, EnvelopeSigner, HiveLevel, MessageKind, Participant, TunnelFrames, TunnelHello, TunnelReady } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import type { IAgentChannelBackend, IDesktopDiscoveryBackend } from '@pragmatic-tech-ai/pragmatic-platform-link'
import { HiveChannelWorld } from '../../hive-channel/tests/hive-channel-world.js'
import { InternalHost, InternalLink } from '../../internal/internal-host.js'
import { InternalSettings } from '../../internal/internal-settings.js'
import { TunnelAdmission } from '../tunnel-admission.js'
import { TunnelAdmitRoute } from '../tunnel-admit-route.js'

class RouteReply
{
    public constructor(public readonly Status: number, public readonly Text: string)
    {
    }
}

class AdmitFixture
{
    public static readonly Loopback = '127.0.0.1'
    public static readonly Secret = 'r'.repeat(40)
    public static readonly Unused = { Handle: () => Promise.reject(new Error('unused')), Discover: () => Promise.reject(new Error('unused')) }

    public static Hello(hive: FakeHiveAgent, world: HiveChannelWorld, names: readonly string[]): string
    {
        return new EnvelopeSigner(hive.Key, hive.Self, world.Clock).Sign(MessageKind.TunnelHello, Participant.Platform, TunnelHello.Create(names, '0.1.0')).Encode()
    }

    public static Post(host: InternalHost, bearer: string | undefined, body: string): Promise<RouteReply>
    {
        const address = host.Address()
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        if (bearer !== undefined)
        {
            headers.authorization = 'Bearer ' + bearer
        }
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: address.address, port: address.port, method: 'POST', path: TunnelAdmitRoute.Path, headers }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', chunk => chunks.push(chunk as Buffer))
                res.on('end', () => resolve(new RouteReply(res.statusCode ?? 0, Buffer.concat(chunks).toString('utf8'))))
            })
            req.on('error', reject)
            req.end(body)
        })
    }
}

describe('TunnelAdmitRoute', () =>
{
    const F = AdmitFixture
    let parent = ''
    let host: InternalHost
    let world: HiveChannelWorld
    let hive: FakeHiveAgent
    let bearer = ''

    before(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'tunnel-admit-route-'))
        const secret = join(parent, 'internal')
        writeFileSync(secret, F.Secret)
        bearer = InternalApiCredential.FromFile(secret).Bearer()
        world = await HiveChannelWorld.Create()
        hive = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await hive.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.RelayedHiveSubdomain('acme-prod'))
        host = new InternalHost(new InternalSettings(0, F.Loopback, secret), {
            Agent: F.Unused as unknown as IAgentChannelBackend, Discovery: F.Unused as unknown as IDesktopDiscoveryBackend, Exchange: world.Exchange, Tunnels: new TunnelAdmission(world.Exchange, world.Names),
        })
        await host.Listen()
    })

    after(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    it('mounts the admission as its own link, and the route is absent without it', () =>
    {
        assert.ok(host.Links.includes(InternalLink.TunnelAdmit))
        const without = new InternalHost(new InternalSettings(0, F.Loopback, join(parent, 'internal')), { Agent: F.Unused as unknown as IAgentChannelBackend, Discovery: F.Unused as unknown as IDesktopDiscoveryBackend, Exchange: world.Exchange })
        assert.ok(!without.Links.includes(InternalLink.TunnelAdmit))
    })

    it('answers the ready frame with the admitted names, under the internal bearer only', async () =>
    {
        const names = ['acme-prod.hives.pragmatic-tech.ai', 'acme-prod-idp.hives.pragmatic-tech.ai']
        const reply = await F.Post(host, bearer, F.Hello(hive, world, names))
        assert.equal(reply.Status, 200)
        const frame = TunnelFrames.Decode(reply.Text)
        assert.ok(frame instanceof TunnelReady)
        assert.deepEqual([...frame.Names], names)
        assert.equal((await F.Post(host, undefined, F.Hello(hive, world, names))).Status, 401)
    })

    it('refuses a foreign name, a replay and a body that is not an envelope with the exchange\'s codes', async () =>
    {
        const foreign = F.Hello(hive, world, ['someone-else.hives.pragmatic-tech.ai'])
        const refused = await F.Post(host, bearer, foreign)
        assert.equal(refused.Status, 403)
        assert.equal(JSON.parse(refused.Text).code, AgentExchangeRefusal.Mismatch)
        const hello = F.Hello(hive, world, ['acme-prod.hives.pragmatic-tech.ai'])
        assert.equal((await F.Post(host, bearer, hello)).Status, 200)
        assert.equal(JSON.parse((await F.Post(host, bearer, hello)).Text).code, AgentExchangeRefusal.Replayed)
        assert.equal(JSON.parse((await F.Post(host, bearer, 'not json')).Text).code, AgentExchangeRefusal.Malformed)
        assert.equal((await F.Post(host, bearer, 'x'.repeat(70 * 1024))).Status, 413)
    })
})
