import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { DesktopDiscoveryEndpoint } from '@pragmatic-tech-ai/pragmatic-platform-link'
import { type IEnvironmentService, type IGraphService, type TenantRecord, TenantAccountIndex } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { ControlPlaneHost } from '../control-plane-host.js'
import type { ConsoleAdvertRecord, IConsoleAdvertLookup } from '../console-advert-registry.js'
import { LocalDesktopDiscoveryBackend } from '../desktop-discovery-backend.js'
import type { IOperatorIdentity } from '../operator-identity.js'
import type { PlatformDeploymentRegistry } from '../platform-deployment-registry.js'
import type { PlatformDirectory } from '../platform-directory.js'
import { ControlPlaneServer } from '../server.js'
import type { TenantProvisioningService } from '../tenant-provisioning-service.js'
import type { HiveObservationRegistry } from '../hive-observation-record.js'
import { HostSessions } from './host-sessions.js'

class RetiredPlane
{
    public static readonly RetiredVariables: readonly string[] = [
        'PRAGMATIC_TENANT_ADMIN_PORT', 'PRAGMATIC_TENANT_ADMIN_BIND', 'PRAGMATIC_TENANT_ADMIN_BASE_DOMAIN',
        'PRAGMATIC_TENANT_ADMIN_EXTERNAL_SCHEME', 'PRAGMATIC_TENANT_ADMIN_EXTERNAL_PORT', 'PRAGMATIC_TENANT_ADMIN_SECRET_TTL_HOURS',
        'PRAGMATIC_TENANT_ADMIN_HEALTH_PROBE_MS', 'PRAGMATIC_TENANT_ADMIN_HEALTH_PROBE_TIMEOUT_MS', 'PRAGMATIC_DESKTOP_TENANT_PLANE_URL'
    ]
    public static readonly SetValue = 'x'
    public static readonly RetiredWord = /retired/
    public static readonly ConsoleWord = /in-hive console/
    public static readonly Loopback = '127.0.0.1'
    public static readonly Ann = 'ann@acme.test'
    public static readonly Console = 'https://console-acme.localtest.me'
    public static readonly PlaneField = 'tenantPlaneUrl'
    public static readonly Bearer = 'Bearer old-plane-desktop-session'
    public static readonly OldPlaneCookie = 'tenant_session=old-plane-desktop-session; cp_session=old-plane-desktop-session'
    public static readonly OldPlanePaths: readonly string[] = [
        '/api/session', '/api/environments', '/api/fleet', '/tenant-api/environments', '/tenant-api/profile', '/desktop/targets', '/desktop/sign-in/begin'
    ]
    public static readonly RetiredPrefixes: readonly string[] = ['/tenant-api/', '/desktop/']
    public static readonly Unauthorized = 401

    public static Get(port: number, path: string, headers: Record<string, string>): Promise<number>
    {
        return RetiredPlane.Send(port, 'GET', path, headers)
    }

    public static Send(port: number, method: string, path: string, headers: Record<string, string>): Promise<number>
    {
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: RetiredPlane.Loopback, port, method, path, headers }, res =>
            {
                res.resume()
                res.on('end', () => resolve(res.statusCode ?? 0))
            })
            req.on('error', reject)
            req.end()
        })
    }

    public static Tenant(id: string): TenantRecord
    {
        return { id, clientId: 'c1', displayName: id, createdAt: '2026-01-01T00:00:00.000Z' }
    }

    public static Advert(tenantId: string): ConsoleAdvertRecord
    {
        return {
            id: tenantId, tenantId, hiveId: 'h1', consoleUrl: RetiredPlane.Console, fingerprints: [], emailDomains: [],
            firstReportedAt: '2026-11-04T10:00:00.000Z', reportedAt: '2026-11-04T10:00:00.000Z'
        }
    }
}

describe('ControlPlaneServer.RequireNoRetiredTenantPlaneSettings', () =>
{
    for (const variable of RetiredPlane.RetiredVariables)
    {
        it(`refuses the start naming ${variable}`, () =>
        {
            const env = { [variable]: RetiredPlane.SetValue } as NodeJS.ProcessEnv
            assert.throws(() => ControlPlaneServer.RequireNoRetiredTenantPlaneSettings(env), (e: Error) =>
                e.message.includes(variable) && RetiredPlane.RetiredWord.test(e.message) && RetiredPlane.ConsoleWord.test(e.message))
        })
    }

    it('starts when none of them is set (unset or blank)', () =>
    {
        const blank = Object.fromEntries(RetiredPlane.RetiredVariables.map(v => [v, ''])) as NodeJS.ProcessEnv
        assert.doesNotThrow(() => ControlPlaneServer.RequireNoRetiredTenantPlaneSettings({}))
        assert.doesNotThrow(() => ControlPlaneServer.RequireNoRetiredTenantPlaneSettings(blank))
    })

    it('has no co-hosted plane start left', () =>
    {
        const server = ControlPlaneServer as unknown as Record<string, unknown>
        assert.equal(server['TenantPlaneStartOf'], undefined)
        assert.equal(server['DesktopTenantPlaneUrlOf'], undefined)
    })
})

describe('retired tenant plane: discovery', () =>
{
    let dir: string

    beforeEach(() =>
    {
        dir = mkdtempSync(join(tmpdir(), 'retired-plane-'))
    })

    afterEach(() =>
    {
        rmSync(dir, { recursive: true, force: true })
    })

    it('discovery answers only in-hive console addresses', async () =>
    {
        const index = new TenantAccountIndex(join(dir, 'tenant-accounts.json'))
        await index.Load()
        await index.Record('acme', 'owner', RetiredPlane.Ann)
        await index.Record('plane-only', 'owner', RetiredPlane.Ann)
        const tenants = [RetiredPlane.Tenant('acme'), RetiredPlane.Tenant('plane-only')]
        const hive = { id: 'h1', tenantId: 'acme', displayName: 'h1', createdAt: '2026-01-01T00:00:00.000Z', cluster: { backend: 'local', mode: 'attach' }, registry: { mode: 'attach' }, console: { baseDomain: 'localtest.me', tls: { source: 'development' } } }
        const directory = { GetTenant: (id: string) => tenants.find(t => t.id === id), ListTenants: () => tenants, ListHives: (id: string) => id === 'acme' ? [hive] : [], GetHive: () => hive } as unknown as PlatformDirectory
        const adverts: IConsoleAdvertLookup = { ForTenant: id => id === 'acme' ? RetiredPlane.Advert(id) : undefined, All: () => [RetiredPlane.Advert('acme')], HasFingerprint: () => false }
        const backend = new LocalDesktopDiscoveryBackend(index, directory, adverts)
        const reply = await backend.Discover(RetiredPlane.Ann)
        assert.equal(reply.Status, 200)
        assert.deepEqual(reply.Body, { tenants: [{ id: 'acme', displayName: 'acme', consoleUrl: RetiredPlane.Console }] })
        assert.equal(RetiredPlane.PlaneField in (reply.Body as object), false)
    })
})

describe('retired tenant plane: the old plane session', () =>
{
    let host: ControlPlaneHost
    let dir: string

    beforeEach(async () =>
    {
        dir = mkdtempSync(join(tmpdir(), 'retired-plane-host-'))
        const index = new TenantAccountIndex(join(dir, 'tenant-accounts.json'))
        await index.Load()
        const directory = { GetTenant: () => undefined, ListTenants: () => [], ListHives: () => [] } as unknown as PlatformDirectory
        const endpoint = new DesktopDiscoveryEndpoint(new LocalDesktopDiscoveryBackend(index, directory), DesktopDiscoveryEndpoint.NewThrottle())
        host = new ControlPlaneHost({ Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: dir, Operator: {} as IOperatorIdentity,
            Sessions: new HostSessions().Sessions, Directory: directory, Deployments: {} as PlatformDeploymentRegistry, Provisioning: {} as TenantProvisioningService,
            Observations: {} as HiveObservationRegistry, TrustedProxy: false, Discovery: endpoint })
        await host.Listen(0, RetiredPlane.Loopback)
    })

    afterEach(async () =>
    {
        await host.Close()
        rmSync(dir, { recursive: true, force: true })
    })

    it('a desktop session of the old plane gets 401', async () =>
    {
        const port = host.Address().port
        for (const path of RetiredPlane.OldPlanePaths)
        {
            const viaCookie = await RetiredPlane.Get(port, path, { cookie: RetiredPlane.OldPlaneCookie })
            const viaBearer = await RetiredPlane.Get(port, path, { authorization: RetiredPlane.Bearer })
            const viaPost = RetiredPlane.RetiredPrefixes.some(prefix => path.startsWith(prefix))
                ? await RetiredPlane.Send(port, 'POST', path, { cookie: RetiredPlane.OldPlaneCookie })
                : RetiredPlane.Unauthorized
            assert.deepEqual([path, viaCookie], [path, RetiredPlane.Unauthorized])
            assert.deepEqual([path, viaBearer], [path, RetiredPlane.Unauthorized])
            assert.deepEqual([path, viaPost], [path, RetiredPlane.Unauthorized])
        }
    })
})
