import { TestEntitlements } from './test-entitlements.js'
import { strict as assert } from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import { HiveLevel } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { HiveLevel as CustomerHiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { FakeProvisioning } from './fake-provisioning.js'
import { RolloutFixture } from './rollout-fixture.js'
import { HostSessions } from './host-sessions.js'
import { ControlPlaneHost } from '../control-plane-host.js'
import { type IEnvironmentService, type IGraphService } from '../tenant-plane/index.js'
import { OperatorRole, type IOperatorIdentity, type OperatorPrincipal, type OperatorSummary } from '../operator-identity.js'
import { HiveChannelWorld } from '../hive-channel/tests/hive-channel-world.js'
import { OperatorIntentRoutes } from '../intents/operator-intent-routes.js'
import { RolloutIntents } from '../intents/rollout-intents.js'
import { PlatformHiveOrchestratorFactory } from '../platform-hive-orchestrator-factory.js'

type Reply = { status: number; body: string }

/** A minimal operator identity: every request runs as one operator.full human session (ceilings do not gate it). */
class Operator implements IOperatorIdentity
{
    public static readonly Token = 'valid-token'
    public static readonly Email = 'op@example.com'

    public static Principal(): OperatorPrincipal
    {
        return { email: Operator.Email, principalId: 'p1', role: OperatorRole.Full }
    }

    public async Verify(): Promise<OperatorPrincipal | null> { return null }
    public async PrincipalOf(principalId: string): Promise<OperatorPrincipal | null> { return { email: Operator.Email, principalId, role: OperatorRole.Full } }
    public async ListOperators(): Promise<readonly OperatorSummary[]> { return [] }
    public async SetOperatorRole(): Promise<void> {}
    public async ChangeOwnPassword(): Promise<boolean> { return false }
    public async ResetOperatorPassword(): Promise<string> { return '' }
    public async SetOperatorDisabled(): Promise<void> {}
    public async RevokeOperatorSessions(): Promise<void> {}
    public async CreateOperator(): Promise<void> {}
}

class Harness
{
    public static Send(host: ControlPlaneHost, method: string, path: string, body?: unknown): Promise<Reply>
    {
        const headers: Record<string, string> = { 'content-type': 'application/json', cookie: 'cp_session=' + Operator.Token }
        const addr = host.Address()
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: addr.address, port: addr.port, method, path, headers }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', c => chunks.push(c as Buffer))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
            })
            req.on('error', reject)
            req.end(body === undefined ? undefined : JSON.stringify(body))
        })
    }
}

describe('ControlPlaneHost platform.environment.create (disposable-tenant env-create, B)', () =>
{
    const EnvName = 'graph-demo'
    let host: ControlPlaneHost
    let parent: string
    let world: HiveChannelWorld
    let hiveId: string

    async function Start(withIntents: boolean): Promise<void>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-env-create-'))
        const root = join(parent, 'static')
        mkdirSync(root)
        writeFileSync(join(root, 'index.html'), '<h1>portal</h1>')
        world = await HiveChannelWorld.Create()
        const agent = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await agent.Enrol(await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Enrolled), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        hiveId = agent.Self.Id
        // TenantA ('acme') is the disposable test tenant that owns the enrolled hive.
        await world.Directory.SetTenantTags(HiveChannelWorld.TenantA, [ObjectTag.Temporary, ObjectTag.Teardown])
        const factory = new PlatformHiveOrchestratorFactory(undefined, parent)
        const deployments = await RolloutFixture.Create(parent, world.Directory, factory, new RolloutIntents(world.Publisher, world.Intents))
        const sessions = await HostSessions.With(Operator.Token, Operator.Principal())
        host = new ControlPlaneHost({
            Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: root, Operator: new Operator(), Sessions: sessions.Sessions,
            Directory: world.Directory, Entitlements: TestEntitlements.Gate(world.Directory), Deployments: deployments,
            Provisioning: new FakeProvisioning(world.Directory).AsService(), Observations: RolloutFixture.Observations(parent),
            ...(withIntents ? { Intents: new OperatorIntentRoutes(world.Publisher, world.Intents, deployments) } : {}),
        })
        await host.Listen(0, '127.0.0.1')
    }

    afterEach(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    describe('with the intent routes configured', () =>
    {
        beforeEach(async () => Start(true))

        it('creates a DEV environment by default on a disposable tenant by publishing a create-environment intent, and dedupes a repeat', async () =>
        {
            const r = await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/environment`, { environment: EnvName })
            assert.equal(r.status, 201, r.body)
            const parsed = JSON.parse(r.body) as { tenantId: string; hiveId: string; environment: string; intentId: string }
            assert.equal(parsed.tenantId, HiveChannelWorld.TenantA)
            assert.equal(parsed.hiveId, hiveId)
            assert.equal(parsed.environment, EnvName)
            assert.ok(parsed.intentId.length > 0, 'an intent id is returned')
            // The hive now holds exactly one signed create-environment intent for a DEVELOPMENT environment (the
            // default, the authoring env the graph-viewer journey needs) of that name.
            const open = world.Intents.ForHive(hiveId)
            assert.equal(open.length, 1)
            assert.equal(open[0]?.action.Kind, 'create-environment')
            assert.equal(open[0]?.action.Environment, EnvName)
            assert.equal(open[0]?.action.Purpose, 'development')
            // A repeat answers the same open intent (idempotent), publishing nothing new.
            const again = await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/environment`, { environment: EnvName })
            assert.equal(again.status, 201, again.body)
            assert.equal((JSON.parse(again.body) as { intentId: string }).intentId, parsed.intentId)
            assert.equal(world.Intents.ForHive(hiveId).length, 1)
        })

        it('honours an explicit runtime purpose, and refuses an unknown one (400)', async () =>
        {
            const rt = await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/environment`, { environment: 'rt-env', purpose: 'runtime' })
            assert.equal(rt.status, 201, rt.body)
            const open = world.Intents.ForHive(hiveId)
            assert.equal(open.length, 1)
            assert.equal(open[0]?.action.Purpose, 'runtime')
            // An unrecognised purpose is Malformed → 400, and publishes nothing further.
            const bad = await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/environment`, { environment: 'bogus-env', purpose: 'staging' })
            assert.equal(bad.status, 400, bad.body)
            assert.equal(world.Intents.ForHive(hiveId).length, 1)
        })

        it('rejects a missing or empty environment name (400), publishing nothing', async () =>
        {
            for (const body of [{}, { environment: '' }, { environment: 123 }])
            {
                assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/environment`, body)).status, 400, JSON.stringify(body))
            }
            assert.equal(world.Intents.ForHive(hiveId).length, 0)
        })

        it('refuses a production (untagged) tenant 403, and an unknown tenant 404', async () =>
        {
            // TenantB ('globex') carries no disposable tag → the DisposableTenant(Temporary) guard refuses it.
            assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantB}/environment`, { environment: EnvName })).status, 403)
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/ghost/environment', { environment: EnvName })).status, 404)
        })

        it('409s a disposable tenant that has no enrolled hive to create the environment on', async () =>
        {
            await world.Directory.CreateTenant({ id: 'solo', clientId: HiveChannelWorld.ClientId, displayName: 'Solo' })
            await world.Directory.SetTenantTags('solo', [ObjectTag.Temporary, ObjectTag.Teardown])
            const r = await Harness.Send(host, 'POST', '/api/tenants/solo/environment', { environment: EnvName })
            assert.equal(r.status, 409, r.body)
        })

        it('creates a graph on the tenant hive by publishing a create-graph intent, and dedupes a repeat', async () =>
        {
            const r = await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/graphs`, { environment: EnvName, name: 'sales', description: 'the sales graph' })
            assert.equal(r.status, 201, r.body)
            const parsed = JSON.parse(r.body) as { tenantId: string; hiveId: string; environment: string; graph: string; intentId: string }
            assert.equal(parsed.tenantId, HiveChannelWorld.TenantA)
            assert.equal(parsed.hiveId, hiveId)
            assert.equal(parsed.environment, EnvName)
            assert.equal(parsed.graph, 'sales')
            assert.ok(parsed.intentId.length > 0, 'an intent id is returned')
            // The hive now holds exactly one signed create-graph intent for that environment+graph, which the console applies.
            const open = world.Intents.ForHive(hiveId)
            assert.equal(open.length, 1)
            assert.equal(open[0]?.action.Kind, 'create-graph')
            assert.equal(open[0]?.action.Environment, EnvName)
            assert.equal(open[0]?.action.Name, 'sales')
            assert.equal(open[0]?.action.Description, 'the sales graph')
            // A repeat with the same shape answers the same open intent (idempotent), publishing nothing new.
            const again = await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/graphs`, { environment: EnvName, name: 'sales', description: 'the sales graph' })
            assert.equal(again.status, 201, again.body)
            assert.equal((JSON.parse(again.body) as { intentId: string }).intentId, parsed.intentId)
            assert.equal(world.Intents.ForHive(hiveId).length, 1)
        })

        it('defaults a missing graph description to empty, and refuses a conflicting repeat (409)', async () =>
        {
            const r = await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/graphs`, { environment: EnvName, name: 'ops' })
            assert.equal(r.status, 201, r.body)
            assert.equal(world.Intents.ForHive(hiveId)[0]?.action.Description, '')
            // Same graph, different description → conflicting-request, publishes nothing further.
            const conflict = await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/graphs`, { environment: EnvName, name: 'ops', description: 'changed' })
            assert.equal(conflict.status, 409, conflict.body)
            assert.equal(world.Intents.ForHive(hiveId).length, 1)
        })

        it('rejects a missing environment or name, and a malformed (non-label) name (400), publishing nothing', async () =>
        {
            for (const body of [{ name: 'g' }, { environment: EnvName }, { environment: EnvName, name: '' }, { environment: EnvName, name: 'Bad Name' }, { environment: EnvName, name: 'g', description: 42 }])
            {
                assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/graphs`, body)).status, 400, JSON.stringify(body))
            }
            assert.equal(world.Intents.ForHive(hiveId).length, 0)
        })

        it('404s an unknown tenant for graph-create', async () =>
        {
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/ghost/graphs', { environment: EnvName, name: 'g', description: 'd' })).status, 404)
        })
    })

    describe('with the intent routes NOT configured', () =>
    {
        beforeEach(async () => Start(false))

        it('does not mount the env-create route at all (404)', async () =>
        {
            await world.Directory.SetTenantTags(HiveChannelWorld.TenantA, [ObjectTag.Temporary, ObjectTag.Teardown])
            assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${HiveChannelWorld.TenantA}/environment`, { environment: EnvName })).status, 404)
        })
    })
})
