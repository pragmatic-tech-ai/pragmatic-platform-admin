import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { ControlPlaneHost } from '../control-plane-host.js'
import { type IEnvironmentService, type IGraphService, type TenantRecord, TenantAccountIndex } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import type { ConsoleAdvertRecord, IConsoleAdvertLookup } from '../console-advert-registry.js'
import { LocalDesktopDiscoveryBackend } from '../desktop-discovery-backend.js'
import { DesktopDiscoveryEndpoint } from '@pragmatic-tech-ai/pragmatic-platform-link'
import type { IOperatorIdentity } from '../operator-identity.js'
import { HostSessions } from './host-sessions.js'
import type { PlatformDeploymentRegistry } from '../platform-deployment-registry.js'
import type { PlatformDirectory } from '../platform-directory.js'
import type { TenantProvisioningService } from '../tenant-provisioning-service.js'
import type { HiveObservationRegistry } from '../hive-observation-record.js'

class ComposeFixture
{
    public static readonly Loopback = '127.0.0.1'
    public static readonly Ann = 'ann@acme.test'
    public static readonly Console = 'https://console-acme.localtest.me'
    public static readonly HopA = '203.0.113.1'
    public static readonly HopB = '203.0.113.2'
    public static readonly Limit = 10

    public static Post(port: number, headers: Record<string, string>): Promise<number>
    {
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: ComposeFixture.Loopback, port, method: 'POST', path: '/api/desktop/discover', headers: { 'content-type': 'application/json', ...headers } }, res =>
            {
                res.resume()
                res.on('end', () => resolve(res.statusCode ?? 0))
            })
            req.on('error', reject)
            req.end(JSON.stringify({ email: ComposeFixture.Ann }))
        })
    }
}

describe('ControlPlaneHost desktop discovery route', () =>
{
    const dirs: string[] = []
    let host: ControlPlaneHost

    async function Start(trustedProxy: boolean): Promise<void>
    {
        const dir = mkdtempSync(join(tmpdir(), 'discover-host-'))
        dirs.push(dir)
        const index = new TenantAccountIndex(join(dir, 'tenant-accounts.json'))
        await index.Load()
        await index.Record('acme', 'owner', ComposeFixture.Ann)
        const tenant: TenantRecord = { id: 'acme', clientId: 'c1', displayName: 'Acme', createdAt: '2026-01-01T00:00:00.000Z' }
        const hive = { id: 'h1', tenantId: 'acme', displayName: 'h1', createdAt: '2026-01-01T00:00:00.000Z', cluster: { backend: 'local', mode: 'attach' }, registry: { mode: 'attach' }, console: { baseDomain: 'localtest.me', tls: { source: 'development' } } }
        const directory = { GetTenant: (id: string) => id === 'acme' ? tenant : undefined, ListTenants: () => [tenant], ListHives: () => [hive], GetHive: () => hive } as unknown as PlatformDirectory
        const advert: ConsoleAdvertRecord = { id: 'acme', tenantId: 'acme', hiveId: 'h1', consoleUrl: ComposeFixture.Console, fingerprints: [], emailDomains: [], firstReportedAt: '2026-11-04T10:00:00.000Z', reportedAt: '2026-11-04T10:00:00.000Z' }
        const adverts: IConsoleAdvertLookup = { ForTenant: () => advert, All: () => [advert], HasFingerprint: () => false }
        const endpoint = new DesktopDiscoveryEndpoint(new LocalDesktopDiscoveryBackend(index, directory, adverts), DesktopDiscoveryEndpoint.NewThrottle())
        host = new ControlPlaneHost({ Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: dir, Operator: {} as IOperatorIdentity,
            Sessions: new HostSessions().Sessions, Directory: directory, Deployments: {} as PlatformDeploymentRegistry, Provisioning: {} as TenantProvisioningService,
            Observations: {} as HiveObservationRegistry, TrustedProxy: trustedProxy, Discovery: endpoint })
        await host.Listen(0, ComposeFixture.Loopback)
    }

    beforeEach(async () =>
    {
        await Start(false)
    })

    afterEach(async () =>
    {
        await host.Close()
        for (const dir of dirs.splice(0))
        {
            rmSync(dir, { recursive: true, force: true })
        }
    })

    it('serves discovery without an operator session', async () =>
    {
        assert.equal(await ComposeFixture.Post(host.Address().port, {}), 200)
    })

    it('refuses a browser request that carries an Origin header', async () =>
    {
        assert.equal(await ComposeFixture.Post(host.Address().port, { origin: 'http://evil.test' }), 403)
    })

    it('keys the throttle on the forwarded address behind a trusted proxy', async () =>
    {
        await host.Close()
        await Start(true)
        const port = host.Address().port
        for (const hop of [ComposeFixture.HopA, ComposeFixture.HopB])
        {
            for (let i = 0; i < ComposeFixture.Limit; i++)
            {
                assert.equal(await ComposeFixture.Post(port, { 'x-forwarded-for': hop }), 200)
            }
        }
        assert.equal(await ComposeFixture.Post(port, { 'x-forwarded-for': ComposeFixture.HopA }), 429)
        assert.equal(await ComposeFixture.Post(port, { 'x-forwarded-for': ComposeFixture.HopB }), 429)
    })

    it('ignores x-forwarded-for without a trusted proxy (one shared budget)', async () =>
    {
        const port = host.Address().port
        for (let i = 0; i < ComposeFixture.Limit; i++)
        {
            await ComposeFixture.Post(port, { 'x-forwarded-for': `10.0.0.${i}` })
        }
        assert.equal(await ComposeFixture.Post(port, { 'x-forwarded-for': ComposeFixture.HopB }), 429)
    })
})
