import { HiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { TestEntitlements } from './test-entitlements.js'
import { EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { EntitlementSamples } from '../entitlements/tests/entitlement-samples.js'
import { strict as assert } from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { FakeProvisioning } from './fake-provisioning.js'
import type { PlatformDeploymentRegistry } from '../platform-deployment-registry.js'
import { ControlPlaneHost } from '../control-plane-host.js'
import { type IEnvironmentService, type IGraphService, HiveOrchestratorFactory, type IHiveOrchestrator, type HiveRecord, type IIdpService } from '../tenant-plane/index.js'
import { RolloutFixture } from './rollout-fixture.js'
import { NoInfraTargetError } from '../no-infra-target.js'
import { OperatorRole, type IOperatorIdentity, type OperatorPrincipal, type OperatorSummary } from '../operator-identity.js'
import { HostSessions } from './host-sessions.js'
import { ClientRegistry } from '../client-registry.js'
import { TenantRegistry } from '../tenant-registry.js'
import { HiveRegistry } from '../hive-registry.js'
import { InvalidTenantIdError, type IdpConnection } from '../idp-service.js'
import { PlatformDirectory, RecordExistsError, RecordKind } from '../platform-directory.js'
import { PlacementRegistry } from '../placement/placement-registry.js'
import { PlacementState, PlacementStore, type PlacementRecord } from '../placement/placement-record.js'
import { MemoryRecordMap } from '../tenant-plane/index.js'

type Reply = { status: number; body: string; cacheControl?: string }

class FakeOperator implements IOperatorIdentity
{
    public static readonly Token = 'valid-token'
    public static readonly Email = 'op@example.com'
    public static readonly PrincipalId = 'p1'

    /** The operator the planted session names. */
    public static Principal(): OperatorPrincipal
    {
        return { email: FakeOperator.Email, principalId: FakeOperator.PrincipalId, role: OperatorRole.Full }
    }

    public async Verify(email: string, password: string): Promise<OperatorPrincipal | null>
    {
        return null
    }

    public async PrincipalOf(principalId: string): Promise<OperatorPrincipal | null>
    {
        return { email: FakeOperator.Email, principalId, role: OperatorRole.Full }
    }

    public async ListOperators(): Promise<readonly OperatorSummary[]>
    {
        return []
    }

    public async SetOperatorRole(_email: string, _role: OperatorRole, _actorPrincipalId: string): Promise<void>
    {
    }

    public async ChangeOwnPassword(_p: string, _c: string, _n: string): Promise<boolean> { return false }
    public async ResetOperatorPassword(_email: string): Promise<string>
    {
        return ''
    }

    public async SetOperatorDisabled(_email: string, _disabled: boolean, _actorPrincipalId: string): Promise<void>
    {
    }

    public async RevokeOperatorSessions(_email: string): Promise<void>
    {
    }

    public async CreateOperator(_email: string, _password: string, _role: OperatorRole): Promise<void>
    {
    }
}

class Harness
{
    public static readonly AuthCookie = 'cp_session=valid-token'

    public static ProvisionBody(): { client: Record<string, unknown>; tenant: Record<string, unknown>; hive: Record<string, unknown> }
    {
        return {
            client: { existing: true, id: 'acme' },
            tenant: { id: 't1', displayName: 'T', ownerEmail: 'o@x.test' },
            hive: { id: 'h1', displayName: 'H', cluster: { backend: 'local', mode: 'provision' }, registry: { mode: 'provision' } }
        }
    }

    public static Send(host: ControlPlaneHost, method: string, path: string, body?: unknown, authed: boolean = true): Promise<Reply>
    {
        const text = body === undefined ? undefined : JSON.stringify(body)
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        if (authed)
        {
            headers.cookie = Harness.AuthCookie
        }
        if (text !== undefined)
        {
            headers['content-length'] = String(Buffer.byteLength(text))
        }
        const addr = host.Address()
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: addr.address, port: addr.port, method, path, headers }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', c => chunks.push(c as Buffer))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, cacheControl: res.headers['cache-control'], body: Buffer.concat(chunks).toString('utf8') }))
            })
            req.on('error', reject)
            req.end(text)
        })
    }
}

class FakeIdpService implements IIdpService
{
    private static readonly Failure = 'idp teardown failed'
    public TornDown: string[] = []
    public Fail = false

    public async EnsureForTenant(): Promise<IdpConnection>
    {
        throw new Error('not used')
    }

    public async ConnectForTenant(_tenantId: string): Promise<IdpConnection | undefined>
    {
        return undefined
    }

    public async TeardownForTenant(tenantId: string): Promise<void>
    {
        if (this.Fail)
        {
            throw new Error(FakeIdpService.Failure)
        }
        this.TornDown.push(tenantId)
    }
}

/** The read-only clients routes' requests. */
class ReadOnlyClients
{
    public static readonly Post = 'POST'
    public static readonly Put = 'PUT'
    public static readonly Delete = 'DELETE'
    public static readonly Get = 'GET'
    public static readonly Clients = '/api/clients'
    public static readonly Acme = '/api/clients/acme'
    public static readonly AcmeId = 'acme'
    public static readonly AcmeName = 'Acme'
    public static readonly Globex = 'globex'
    public static readonly GlobexName = 'Globex'
    public static readonly Renamed = 'Renamed'
    public static readonly MethodNotAllowed = 405
}

describe('ControlPlaneHost platform routes', () =>
{
    let host: ControlPlaneHost
    let fake: FakeProvisioning
    let parent: string
    let idp: FakeIdpService
    let deployments: PlatformDeploymentRegistry
    let statements: TestEntitlements
    let placements: PlacementRegistry
    let placementStore: PlacementStore

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-platform-'))
        const root = join(parent, 'static')
        mkdirSync(root)
        writeFileSync(join(root, 'index.html'), '<h1>portal</h1>')
        const directory = new PlatformDirectory(
            new ClientRegistry(join(parent, 'clients.json')),
            new TenantRegistry(join(parent, 'tenants.json')),
            new HiveRegistry(join(parent, 'hives.json')),
            { List: () => [] })
        await directory.Load()
        await directory.RecordClient({ id: 'acme', displayName: 'Acme' })
        deployments = await RolloutFixture.Create(parent, directory, new HiveOrchestratorFactory())
        const sessions = await HostSessions.With(FakeOperator.Token, FakeOperator.Principal())
        placementStore = new PlacementStore(new MemoryRecordMap<PlacementRecord>())
        await placementStore.Load()
        placements = new PlacementRegistry(placementStore)
        host = new ControlPlaneHost({ Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: root, Operator: new FakeOperator(), Sessions: sessions.Sessions,
            Directory: directory, Entitlements: TestEntitlements.Gate(directory, statements = new TestEntitlements()), Deployments: deployments, Provisioning: (fake = new FakeProvisioning(directory)).AsService(), Observations: RolloutFixture.Observations(parent),
            Placements: placements, Idp: (idp = new FakeIdpService()) })
        await host.Listen(0, '127.0.0.1')
    })

    afterEach(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    it('challenges an unauthenticated clients request with 401', async () =>
    {
        assert.equal((await Harness.Send(host, 'GET', '/api/clients', undefined, false)).status, 401)
    })

    it('operators cannot create, edit or delete clients (405: the client routes are read-only)', async () =>
    {
        const R = ReadOnlyClients
        assert.equal((await Harness.Send(host, R.Post, R.Clients, { id: R.Globex, displayName: R.GlobexName })).status, R.MethodNotAllowed)
        assert.equal((await Harness.Send(host, R.Put, R.Acme, { id: R.AcmeId, displayName: R.Renamed })).status, R.MethodNotAllowed)
        assert.equal((await Harness.Send(host, R.Delete, R.Acme)).status, R.MethodNotAllowed)
        const list = JSON.parse((await Harness.Send(host, R.Get, R.Clients)).body)
        assert.deepEqual(list.map((c: { id: string, displayName: string }) => [c.id, c.displayName]), [[R.AcmeId, R.AcmeName]])
    })

    it('the client view shows state, the client cap and version, never a plan or a price', async () =>
    {
        statements.State('acme', { State: EntitlementState.Suspended, Limits: { 'tenants': 2, 'hives': 3 } })
        const one = JSON.parse((await Harness.Send(host, 'GET', '/api/clients/acme')).body)
        // The client summary carries account state and the client-wide cap; a plan belongs to each tenant, not the client.
        assert.deepEqual(Object.keys(one.entitlement).sort(), ['admins', 'issuedAt', 'limits', 'state', 'version'])
        assert.equal(one.entitlement.state, EntitlementState.Suspended)
        assert.deepEqual(one.entitlement.limits, { 'tenants': 2, 'hives': 3 })
        assert.equal(one.entitlement.version, 1)
        assert.deepEqual(one.entitlement.admins, [{ issuer: EntitlementSamples.Issuer, subject: EntitlementSamples.AdminSubject, email: EntitlementSamples.AdminEmail }])
        assert.ok(!/price|amount|currency|paddle|subscription/i.test(JSON.stringify(one)))
        assert.deepEqual(JSON.parse((await Harness.Send(host, 'GET', '/api/clients')).body)[0].entitlement, one.entitlement)
        statements.State('acme', undefined)
        assert.equal(JSON.parse((await Harness.Send(host, 'GET', '/api/clients/acme')).body).entitlement, undefined)
    })

    it('the tenant view shows the tenant plan, its own state and its hives/verified-domains budget, never a price', async () =>
    {
        statements.State('acme', { Limits: { 'tenants': 5 } })
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })).status, 201)
        statements.TenantState('t1', { State: EntitlementState.Suspended, Limits: { 'hives': 2, 'verified-domains': 4 } })
        const one = JSON.parse((await Harness.Send(host, 'GET', '/api/tenants/t1')).body)
        // The tenant summary carries its plan, its own state and its budget; a plan belongs to the tenant, not the client.
        assert.deepEqual(Object.keys(one.entitlement).sort(), ['issuedAt', 'limits', 'planId', 'state', 'version'])
        assert.equal(one.entitlement.planId, EntitlementSamples.PlanId)
        assert.equal(one.entitlement.state, EntitlementState.Suspended)
        assert.deepEqual(one.entitlement.limits, { 'hives': 2, 'verified-domains': 4 })
        assert.ok(!/price|amount|currency|paddle|subscription/i.test(JSON.stringify(one)))
        assert.deepEqual(JSON.parse((await Harness.Send(host, 'GET', '/api/tenants')).body).find((t: { id: string }) => t.id === 't1').entitlement, one.entitlement)
        statements.TenantState('t1', undefined)
        assert.equal(JSON.parse((await Harness.Send(host, 'GET', '/api/tenants/t1')).body).entitlement, undefined)
    })

    it('an operator creating a tenant or a hive for a client at its limit is refused with not-entitled limit-reached', async () =>
    {
        statements.State('acme', { Limits: { 'tenants': 1, 'hives': 0 } })
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })).status, 201)
        const tenant = await Harness.Send(host, 'POST', '/api/tenants', { id: 't2', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        assert.equal(tenant.status, 403)
        assert.deepEqual([JSON.parse(tenant.body).code, JSON.parse(tenant.body).reason], ['not-entitled', 'limit-reached'])
        // enrol-hive is gated against the tenant own plan now: t1 has no hive budget.
        statements.TenantState('t1', { Limits: { 'hives': 0 } })
        const hive = await Harness.Send(host, 'POST', '/api/hives', { id: 'h1', tenantId: 't1', displayName: 'H', cluster: { backend: 'local', mode: 'provision' }, registry: { mode: 'provision' } })
        assert.equal(hive.status, 403)
        assert.deepEqual([JSON.parse(hive.body).code, JSON.parse(hive.body).reason], ['not-entitled', 'limit-reached'])
        assert.equal(JSON.parse((await Harness.Send(host, 'GET', '/api/hives')).body).length, 0)
        statements.State('acme', { State: EntitlementState.Suspended, Limits: { 'tenants': 5 } })
        assert.equal(JSON.parse((await Harness.Send(host, 'POST', '/api/tenants', { id: 't3', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })).body).reason, 'suspended')
    })

    it('an operator-created tenant names its operator as createdBy; an operator-created hive is Hosted', async () =>
    {
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })).status, 201)
        assert.match(fake.Calls[0]?.createdBy ?? '', /^operator:.+@/)
        assert.equal((await Harness.Send(host, 'POST', '/api/hives', { id: 'h1', tenantId: 't1', displayName: 'H', cluster: { backend: 'local', mode: 'attach' }, registry: { mode: 'attach' } })).status, 201)
        assert.equal(JSON.parse((await Harness.Send(host, 'GET', '/api/hives/h1')).body).level, HiveLevel.Hosted)
    })

    it('POST /api/tenants/ID/placement requests a hosted hive for the tenant (201) and names the operator as requestedBy', async () =>
    {
        await Harness.Send(host, 'POST', '/api/tenants', { id: 'tenant-1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        const r = await Harness.Send(host, 'POST', '/api/tenants/tenant-1/placement')
        assert.equal(r.status, 201)
        const body = JSON.parse(r.body)
        assert.ok(body.id.startsWith(PlacementRegistry.IdPrefix))
        assert.deepEqual([body.tenantId, body.clientId, body.state], ['tenant-1', 'acme', PlacementState.Requested])
        assert.match(placements.Get(body.id)?.requestedBy ?? '', /^operator:.+@/)
    })

    it('a repeated placement request is idempotent: the tenant\'s live placement is returned (200), not a second one', async () =>
    {
        await Harness.Send(host, 'POST', '/api/tenants', { id: 'tenant-1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        const first = JSON.parse((await Harness.Send(host, 'POST', '/api/tenants/tenant-1/placement')).body)
        const again = await Harness.Send(host, 'POST', '/api/tenants/tenant-1/placement')
        assert.equal(again.status, 200)
        assert.equal(JSON.parse(again.body).id, first.id)
        assert.equal(placements.List().length, 1)
    })

    it('a placed placement emits its serving label (host handle) so a dependent can be repointed after a re-placement (#58c)', async () =>
    {
        await Harness.Send(host, 'POST', '/api/tenants', { id: 'tenant-1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        // A placement that has been placed on a hive carries the serving label (`<tenant>-<suffix>`).
        await placementStore.Put({ id: 'pl-seeded', clientId: 'acme', tenantId: 'tenant-1', state: PlacementState.Placed, requestedBy: 'operator:o@x.test', requestedAt: new Date().toISOString(), label: 'tenant-1-ab12' })
        const r = await Harness.Send(host, 'POST', '/api/tenants/tenant-1/placement')
        assert.equal(r.status, 200)
        assert.equal(JSON.parse(r.body).label, 'tenant-1-ab12')
    })

    it('a placement request for an unknown tenant is 404, and one the tenant plan forbids is 403 not-entitled', async () =>
    {
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants/nope/placement')).status, 404)
        await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        statements.TenantState('t1', { Limits: { 'hives': 0 } })
        const refused = await Harness.Send(host, 'POST', '/api/tenants/t1/placement')
        assert.equal(refused.status, 403)
        assert.deepEqual([JSON.parse(refused.body).code, JSON.parse(refused.body).reason], ['not-entitled', 'limit-reached'])
        assert.equal(placements.List().length, 0)
    })

    it('provisions a tenant and reveals the one-time Owner password with no-store', async () =>
    {
        const r = await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        assert.equal(r.status, 201)
        assert.equal(r.cacheControl, 'no-store')
        const body = JSON.parse(r.body)
        assert.equal(body.id, 't1')
        assert.deepEqual(body.owner, { email: 'o@x.test', principalId: 'owner', password: FakeProvisioning.Password })
    })

    it('POST /api/tenants answers 201 with owner {email, principalId} and no password in in-hive mode', async () =>
    {
        fake.RecordOnly = true
        const r = await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        assert.equal(r.status, 201)
        const body = JSON.parse(r.body)
        assert.deepEqual(body.owner, { email: 'o@x.test', principalId: 'owner' })
        assert.equal(r.body.includes('password'), false)
    })

    it('rejects a tenant create without ownerEmail or with a reserved _ id', async () =>
    {
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T' })).status, 400)
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: '' })).status, 400)
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: '_sys', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })).status, 400)
        assert.equal(fake.Calls.length, 0)
    })

    it('reserves the e2e- id prefix for disposable test tenants (a production create with it is 400, a disposable one is 201)', async () =>
    {
        // Load-bearing for the orphan-broker cleanup: a production (untagged) tenant can never be born with the reserved
        // prefix through the governed create surface, so a broker named broker-e2e-… belongs only to a disposable tenant.
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: 'e2e-prod', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })).status, 400)
        assert.equal(fake.Calls.length, 0)
        // A disposable (temporary+teardown) create with the prefix is the one create that may use it.
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: 'e2e-test', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test', tags: ['temporary', 'teardown'] })).status, 201)
    })

    it('maps provisioning failures to 400 and 409', async () =>
    {
        const body = { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' }
        fake.FailWith = new InvalidTenantIdError('bad id')
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', body)).status, 400)
        fake.FailWith = new RecordExistsError(RecordKind.Tenant, 't1')
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', body)).status, 409)
    })

    it('answers 503 with the plain message when there is no Docker/cluster target (D28 interim)', async () =>
    {
        fake.FailWith = new NoInfraTargetError()
        const r = await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        assert.equal(r.status, 503)
        assert.deepEqual(JSON.parse(r.body), { error: 'no Docker/cluster target configured' })
    })

    it('maps a cascade violation to 409 and an unknown parent to 404', async () =>
    {
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })).status, 201)
        assert.equal((await Harness.Send(host, 'DELETE', '/api/clients/acme')).status, 405)
        assert.equal((await Harness.Send(host, 'POST', '/api/tenants', { id: 't2', clientId: 'nope', displayName: 'T', ownerEmail: 'o@x.test' })).status, 404)
        const hive = { id: 'h1', tenantId: 't1', displayName: 'H', cluster: { backend: 'local', mode: 'provision' }, registry: { mode: 'provision' } }
        assert.equal((await Harness.Send(host, 'POST', '/api/hives', hive)).status, 201)
        assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1')).status, 409)
        assert.equal((await Harness.Send(host, 'GET', '/api/hives/h1')).status, 200)
        assert.equal((await Harness.Send(host, 'DELETE', '/api/hives/h1')).status, 200)
        assert.equal((await Harness.Send(host, 'GET', '/api/hives/h1')).status, 404)
        assert.equal((await Harness.Send(host, 'POST', '/api/hives', { ...hive, cluster: { backend: 'bogus', mode: 'provision' } })).status, 400)
    })

    it('deleting a tenant tears down its IdP; the hives guard precedes; a teardown failure leaves the record', async () =>
    {
        await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        const hive = { id: 'h1', tenantId: 't1', displayName: 'H', cluster: { backend: 'local', mode: 'provision' }, registry: { mode: 'provision' } }
        await Harness.Send(host, 'POST', '/api/hives', hive)
        assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1')).status, 409)
        assert.deepEqual(idp.TornDown, [])
        await Harness.Send(host, 'DELETE', '/api/hives/h1')
        idp.Fail = true
        assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1')).status, 500)
        assert.equal((await Harness.Send(host, 'GET', '/api/tenants/t1')).status, 200)
        assert.deepEqual(fake.Forgotten, [], 'a failed delete keeps the tenant and its sessions')
        idp.Fail = false
        assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1')).status, 200)
        assert.deepEqual(idp.TornDown, ['t1'])
        // ForgetTenant ends the tenant's sessions (both kinds) and closes its relays and sockets.
        assert.deepEqual(fake.Forgotten, ['t1'])
        assert.equal((await Harness.Send(host, 'GET', '/api/tenants/t1')).status, 404)
    })

    it('deleting a tenant with no IdP record is a no-op teardown and still succeeds', async () =>
    {
        await Harness.Send(host, 'POST', '/api/tenants', { id: 't2', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t2')).status, 200)
        assert.deepEqual(idp.TornDown, ['t2'])
    })

    it('deleting a Provision-mode hive deletes the record and reaches no cluster', async () =>
    {
        await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        const hive = { id: 'h1', tenantId: 't1', displayName: 'H', cluster: { backend: 'local', mode: 'provision' }, registry: { mode: 'provision' } }
        await Harness.Send(host, 'POST', '/api/hives', hive)
        assert.equal((await Harness.Send(host, 'DELETE', '/api/hives/h1')).status, 200)
        assert.equal((await Harness.Send(host, 'GET', '/api/hives/h1')).status, 404)
    })

    it('POST /api/provision as Full operator -> 201 with the records and the Owner secret', async () =>
    {
        const r = await Harness.Send(host, 'POST', '/api/provision', Harness.ProvisionBody())
        assert.equal(r.status, 201)
        assert.equal(r.cacheControl, 'no-store')
        const body = JSON.parse(r.body)
        assert.equal(body.client.id, 'acme')
        assert.equal(body.tenant.id, 't1')
        assert.equal(body.hive.id, 'h1')
        assert.ok(body.secrets.ownerPassword.length > 0)
        const fetched = await Harness.Send(host, 'GET', '/api/tenants/t1')
        assert.equal(fetched.status, 200)
        assert.ok(!fetched.body.includes(body.secrets.ownerPassword))
    })

    it('POST /api/provision with a new client -> 400 and zero writes (the clients ledger owns clients)', async () =>
    {
        const body = Harness.ProvisionBody()
        body.client = { id: 'globex', displayName: 'Globex' }
        const r = await Harness.Send(host, 'POST', '/api/provision', body)
        assert.equal(r.status, 400)
        assert.equal(JSON.parse((await Harness.Send(host, 'GET', '/api/tenants')).body).length, 0)
        assert.equal(JSON.parse((await Harness.Send(host, 'GET', '/api/clients')).body).length, 1)
    })

    it('POST /api/provision onto an existing client and tenant -> 201, hive created, no Owner secrets', async () =>
    {
        await Harness.Send(host, 'POST', '/api/tenants', { id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test' })
        const body = Harness.ProvisionBody()
        body.client = { existing: true, id: 'acme' }
        body.tenant = { existing: true, id: 't1' }
        const r = await Harness.Send(host, 'POST', '/api/provision', body)
        assert.equal(r.status, 201)
        const result = JSON.parse(r.body)
        assert.equal(result.hive.tenantId, 't1')
        assert.equal(result.secrets.ownerPassword, undefined)
        assert.equal(JSON.parse((await Harness.Send(host, 'GET', '/api/clients')).body).length, 1)
    })

    it('POST /api/provision with a non-boolean existing flag -> 400', async () =>
    {
        const bad = Harness.ProvisionBody()
        bad.client = { existing: 'yes', id: 'acme' }
        const r = await Harness.Send(host, 'POST', '/api/provision', bad)
        assert.equal(r.status, 400)
    })

    it('POST /api/provision with an invalid cluster -> 400 and zero writes', async () =>
    {
        const bad = Harness.ProvisionBody()
        bad.hive.cluster = { backend: 'bogus', mode: 'provision' }
        const r = await Harness.Send(host, 'POST', '/api/provision', bad)
        assert.equal(r.status, 400)
        for (const path of ['/api/tenants', '/api/hives'])
        {
            assert.equal(JSON.parse((await Harness.Send(host, 'GET', path)).body).length, 0, path)
        }
        assert.equal(JSON.parse((await Harness.Send(host, 'GET', '/api/clients')).body).length, 1)
    })
})
