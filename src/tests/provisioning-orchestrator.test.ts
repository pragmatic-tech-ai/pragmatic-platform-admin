import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientRegistry } from '../client-registry.js'
import { TenantRegistry } from '../tenant-registry.js'
import { HiveRegistry } from '../hive-registry.js'
import { HiveBackend, InfraMode, InvalidRecordIdError, type HiveRecord } from '../tenant-plane/index.js'
import { PlatformDirectory, RecordExistsError, TenantClientMismatchError, UnknownClientError, UnknownTenantError } from '../platform-directory.js'
import { CustomerApiError, NotEntitledReason } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { TestEntitlements } from './test-entitlements.js'
import type { PlatformDeploymentRegistry } from '../platform-deployment-registry.js'
import { ProvisionFailedError, ProvisioningOrchestrator, type ProvisionInput } from '../provisioning-orchestrator.js'
import { FakeProvisioning } from './fake-provisioning.js'
import type { ISealedSecrets } from '../tenant-plane/index.js'
import type { HyperscalerConnection, HyperscalerUpstream, ParentLinkProvision } from '../parent-idp-provisioner.js'
import { FakeParentIdpBase } from './parent-idp-fixture.js'

/** A stand-in sealed secret store: an in-memory map, so a test can see what the orchestrator sealed and deleted. */
class FakeCredentials implements ISealedSecrets
{
    public readonly entries = new Map<string, Buffer>()

    public async Get(ref: string): Promise<Buffer | undefined>
    {
        return this.entries.get(ref)
    }

    public async Put(ref: string, value: Buffer): Promise<void>
    {
        this.entries.set(ref, value)
    }

    public async Delete(ref: string): Promise<void>
    {
        this.entries.delete(ref)
    }
}

/** A stand-in for the parent-IdP provisioning seam: records the org realms it ensured and the broker clients it registered
 *  and deregistered, and can be made to fail at either step. */
class FakeBroker extends FakeParentIdpBase
{
    public readonly ensured: Array<{ clientId: string; displayName: string }> = []
    public readonly registered: string[] = []
    public readonly deregistered: string[] = []
    public failEnsure = false
    public failRegister = false
    public ca: string | undefined

    public async EnsureOrgRealm(clientId: string, displayName: string): Promise<void>
    {
        if (this.failEnsure)
        {
            throw new Error(OrchestratorFixture.UnsafeMessage)
        }
        this.ensured.push({ clientId, displayName })
    }

    public async Register(_clientId: string, tenantId: string, hiveId: string): Promise<ParentLinkProvision>
    {
        if (this.failRegister)
        {
            throw new Error(OrchestratorFixture.UnsafeMessage)
        }
        this.registered.push(tenantId)
        return {
            clientId: 'broker-' + tenantId,
            secret: FakeBroker.Secret,
            redirectUri: 'https://' + hiveId + '-idp.test/realms/' + tenantId + '/broker/parent/callback',
            issuer: FakeBroker.Issuer,
            groups: [FakeBroker.Group, FakeBroker.TenantGroupPrefix + tenantId],
            groupsClaim: undefined,
            ...(this.ca === undefined ? {} : { ca: this.ca })
        }
    }

    public async Deregister(_clientId: string, tenantId: string): Promise<void>
    {
        this.deregistered.push(tenantId)
    }

    public async ConnectHyperscaler(clientId: string, _upstream: HyperscalerUpstream): Promise<HyperscalerConnection>
    {
        const realmId = 'org-' + clientId
        return { realmId, callbackUrl: 'https://login.test/realms/' + realmId + '/broker/oidc/callback' }
    }

    // The operator-group management surface (EnsureOperatorGroup, SeedOperator, …) is exercised in
    // parent-idp-provisioner.test.ts; the orchestrator never calls it, so FakeParentIdpBase's no-op defaults stand in here.

    public static readonly Secret = 'broker-secret-should-not-surface'
    public static readonly Issuer = 'https://parent.test/realms/central'
    public static readonly Group = '/operators'
    public static readonly TenantGroupPrefix = '/tenant-admins/'
}

class FaultyDirectory extends PlatformDirectory
{
    public FailCreateHive = false
    public FailDeleteTenant = false

    public override async CreateHive(input: Parameters<PlatformDirectory['CreateHive']>[0]): Promise<HiveRecord>
    {
        if (this.FailCreateHive)
        {
            throw new Error(OrchestratorFixture.UnsafeMessage)
        }
        return super.CreateHive(input)
    }

    public override async DeleteTenant(id: string): Promise<void>
    {
        if (this.FailDeleteTenant)
        {
            throw new Error(OrchestratorFixture.UnsafeMessage)
        }
        return super.DeleteTenant(id)
    }

}

class OrchestratorFixture
{
    public static readonly UnsafeMessage = 'leaky-detail-should-not-surface'
    public static readonly Now = '2026-10-29T12:00:00.000Z'

    public directory!: FaultyDirectory
    public provisioning!: FakeProvisioning
    public orchestrator!: ProvisioningOrchestrator
    public statements = new TestEntitlements()
    public broker?: FakeBroker
    public credentials?: FakeCredentials

    public static async Create(broker?: FakeBroker): Promise<OrchestratorFixture>
    {
        const f = new OrchestratorFixture()
        const dir = await mkdtemp(join(tmpdir(), 'orch-'))
        f.directory = new FaultyDirectory(
            new ClientRegistry(join(dir, 'clients.json')),
            new TenantRegistry(join(dir, 'tenants.json')),
            new HiveRegistry(join(dir, 'hives.json')),
            { List: () => [] },
            () => new Date(OrchestratorFixture.Now))
        await f.directory.Load()
        // The clients ledger's client the provisioning starts from (operators never create clients).
        await f.directory.RecordClient({ id: 'c1', displayName: 'Existing' })
        f.provisioning = new FakeProvisioning(f.directory)
        f.broker = broker
        // The seam's broker secret goes to the sealed store, so it is wired only when the seam (broker) is.
        f.credentials = broker === undefined ? undefined : new FakeCredentials()
        f.orchestrator = new ProvisioningOrchestrator(f.directory, f.provisioning.AsService(), TestEntitlements.Gate(f.directory, f.statements), broker, f.credentials)
        return f
    }

    public static Input(): ProvisionInput
    {
        return {
            client: { existing: true, id: 'c1' },
            tenant: { id: 't1', displayName: 'Tenant One', ownerEmail: 'owner@example.com' },
            hive: {
                id: 'h1',
                displayName: 'Hive One',
                cluster: { backend: HiveBackend.Local, mode: InfraMode.Attach, configRef: 'kube-ref' },
                registry: { mode: InfraMode.Attach, endpoint: 'registry.example.com', credentialRef: 'cred-ref' }
            }
        }
    }

    /** Nothing provisioned: the client alone, as it was, and no broker secret left sealed. */
    public AssertStoresEmpty(): void
    {
        assert.deepEqual(this.directory.ListClients().map(c => c.displayName), ['Existing'])
        assert.equal(this.directory.ListTenants().length, 0)
        assert.equal(this.directory.ListHives().length, 0)
        assert.equal(this.credentials?.entries.size ?? 0, 0)
    }

    public async CaptureFailure(): Promise<ProvisionFailedError>
    {
        try
        {
            await this.orchestrator.Provision(OrchestratorFixture.Input())
        }
        catch (e)
        {
            assert.ok(e instanceof ProvisionFailedError)
            return e
        }
        throw new Error('expected ProvisionFailedError')
    }
}

test('happy path provisions tenant + hive for the existing client and returns both secrets', async () =>
{
    const f = await OrchestratorFixture.Create()
    const result = await f.orchestrator.Provision(OrchestratorFixture.Input())
    assert.equal(result.client.id, 'c1')
    assert.equal(result.tenant.id, 't1')
    assert.equal(result.hive.id, 'h1')
    assert.equal(result.secrets.ownerEmail, 'owner@example.com')
    assert.equal(result.secrets.ownerPassword, FakeProvisioning.Password)
    assert.ok(f.directory.GetClient('c1'))
    assert.ok(f.directory.GetTenant('t1'))
    assert.ok(f.directory.GetHive('h1'))
})

test('an unsafe hive id (=b, "b ") is refused before ANY write', async () =>
{
    for (const id of ['=b', 'b '])
    {
        const f = await OrchestratorFixture.Create()
        const input = OrchestratorFixture.Input()
        input.hive.id = id
        await assert.rejects(() => f.orchestrator.Provision(input), (e: unknown) => e instanceof InvalidRecordIdError && /hive id must be/.test(e.message))
        f.AssertStoresEmpty()
        assert.equal(f.provisioning.Calls.length, 0)
        }
})

test('an existing client is used as is: tenant + hive created, the client untouched', async () =>
{
    const f = await OrchestratorFixture.Create()
    const result = await f.orchestrator.Provision(OrchestratorFixture.Input())
    assert.equal(result.client.displayName, 'Existing')
    assert.equal(result.tenant.clientId, 'c1')
    assert.equal(result.secrets.ownerPassword, FakeProvisioning.Password)
    assert.equal(f.directory.ListClients().length, 1)
    assert.ok(f.directory.GetHive('h1'))
})

test('an existing tenant is used as is: only the hive is created, no Owner secrets', async () =>
{
    const f = await OrchestratorFixture.Create()
    await f.directory.CreateTenant({ id: 't1', clientId: 'c1', displayName: 'Existing T' })
    const input = OrchestratorFixture.Input()
    input.tenant = { existing: true, id: 't1' }
    const result = await f.orchestrator.Provision(input)
    assert.equal(result.tenant.displayName, 'Existing T')
    assert.equal(result.hive.tenantId, 't1')
    assert.equal(result.secrets.ownerPassword, undefined)
    assert.equal(result.secrets.ownerEmail, undefined)
    assert.equal(f.provisioning.Calls.length, 0)
})

test('a failure after an existing client + tenant never rolls them back', async () =>
{
    const f = await OrchestratorFixture.Create()
    await f.directory.CreateTenant({ id: 't1', clientId: 'c1', displayName: 'Existing T' })
    f.directory.FailCreateHive = true
    const input = OrchestratorFixture.Input()
    input.tenant = { existing: true, id: 't1' }
    await assert.rejects(() => f.orchestrator.Provision(input), (e: unknown) =>
        e instanceof ProvisionFailedError && e.rollback.rolledBack.length === 0 && e.rollback.residue.length === 0)
    assert.ok(f.directory.GetClient('c1'))
    assert.ok(f.directory.GetTenant('t1'))
})

test('an unknown existing client or tenant is refused with zero writes', async () =>
{
    const f = await OrchestratorFixture.Create()
    const input = OrchestratorFixture.Input()
    input.client = { existing: true, id: 'nobody' }
    await assert.rejects(() => f.orchestrator.Provision(input), UnknownClientError)
    input.client = { existing: true, id: 'c1' }
    input.tenant = { existing: true, id: 't1' }
    await assert.rejects(() => f.orchestrator.Provision(input), UnknownTenantError)
    assert.equal(f.directory.ListTenants().length, 0)
    assert.equal(f.directory.ListHives().length, 0)
})

test('an existing tenant of another client is refused with zero writes', async () =>
{
    const f = await OrchestratorFixture.Create()
    await f.directory.RecordClient({ id: 'c2', displayName: 'Two' })
    await f.directory.CreateTenant({ id: 't1', clientId: 'c2', displayName: 'T' })
    const input = OrchestratorFixture.Input()
    input.tenant = { existing: true, id: 't1' }
    await assert.rejects(() => f.orchestrator.Provision(input), TenantClientMismatchError)
    assert.equal(f.directory.ListHives().length, 0)
})

test('duplicate tenant id -> RecordExistsError and ZERO writes', async () =>
{
    const f = await OrchestratorFixture.Create()
    await f.directory.RecordClient({ id: 'other', displayName: 'Other' })
    await f.directory.CreateTenant({ id: 't1', clientId: 'other', displayName: 'Existing' })
    await assert.rejects(() => f.orchestrator.Provision(OrchestratorFixture.Input()), RecordExistsError)
    assert.equal(f.directory.ListClients().length, 2)
    assert.equal(f.directory.ListTenants().length, 1)
    assert.equal(f.directory.ListHives().length, 0)
    assert.equal(f.provisioning.Calls.length, 0)
})

test('duplicate hive id -> RecordExistsError and ZERO writes', async () =>
{
    const f = await OrchestratorFixture.Create()
    const seed = OrchestratorFixture.Input()
    await f.directory.RecordClient({ id: 'other', displayName: 'Other' })
    await f.directory.CreateTenant({ id: 'otherT', clientId: 'other', displayName: 'OT' })
    await f.directory.CreateHive({ id: 'h1', tenantId: 'otherT', displayName: 'Existing', cluster: seed.hive.cluster, registry: seed.hive.registry })
    await assert.rejects(() => f.orchestrator.Provision(OrchestratorFixture.Input()), RecordExistsError)
    assert.equal(f.directory.ListClients().length, 2)
    assert.equal(f.directory.ListTenants().length, 1)
    assert.equal(f.directory.ListHives().length, 1)
    assert.equal(f.provisioning.Calls.length, 0)
})

test('CreateHive failure rolls back the tenant and reports residue', async () =>
{
    const f = await OrchestratorFixture.Create()
    f.directory.FailCreateHive = true
    const err = await f.CaptureFailure()
    assert.ok(err.rollback.rolledBack.includes('tenant:t1'))
    assert.ok(err.rollback.residue.includes('idp-realm:t1'))
    f.AssertStoresEmpty()
})

test('rolling back a provisioned tenant also forgets its discovery-index accounts', async () =>
{
    const f = await OrchestratorFixture.Create()
    f.directory.FailCreateHive = true
    await f.CaptureFailure()
    assert.deepEqual(f.provisioning.Forgotten, ['t1'])
})

test('ProvisionFailedError carries no secret', async () =>
{
    const f = await OrchestratorFixture.Create()
    f.directory.FailCreateHive = true
    const err = await f.CaptureFailure()
    const blob = err.message + JSON.stringify(err.rollback)
    assert.ok(!blob.includes(FakeProvisioning.Password))
})

test('tenant provision failure reports idp-realm residue and leaves the client alone', async () =>
{
    const f = await OrchestratorFixture.Create()
    f.provisioning.FailWith = new Error(OrchestratorFixture.UnsafeMessage)
    const err = await f.CaptureFailure()
    assert.ok(!err.rollback.rolledBack.some(step => step.startsWith('client:')))
    assert.ok(err.rollback.residue.includes('idp-realm:t1'))
    f.AssertStoresEmpty()
})

test('a failing DeleteTenant during rollback is reported in residue (with idp-realm)', async () =>
{
    const f = await OrchestratorFixture.Create()
    f.directory.FailCreateHive = true
    f.directory.FailDeleteTenant = true
    const err = await f.CaptureFailure()
    assert.ok(err.rollback.residue.includes('tenant:t1'))
    assert.ok(err.rollback.residue.includes('idp-realm:t1'))
    assert.ok(!err.rollback.rolledBack.includes('tenant:t1'))
})

test('with the parent-IdP seam on, provisioning a new tenant registers its broker client, seals the secret and records the link', async () =>
{
    const broker = new FakeBroker()
    const f = await OrchestratorFixture.Create(broker)
    const result = await f.orchestrator.Provision(OrchestratorFixture.Input())
    assert.deepEqual(broker.ensured, [{ clientId: 'c1', displayName: 'Existing' }])
    assert.deepEqual(broker.registered, ['t1'])
    assert.equal(broker.deregistered.length, 0)
    // The non-secret broker fields ride back for the operator; the SECRET does not.
    assert.equal(result.secrets.brokerClientId, 'broker-t1')
    assert.equal(result.secrets.brokerRedirectUri, 'https://h1-idp.test/realms/t1/broker/parent/callback')
    assert.ok(!(JSON.stringify(result.secrets)).includes(FakeBroker.Secret), 'the broker secret never rides back in the response')
    // The secret is sealed in the store, and the tenant record carries the link descriptor (the ref, never the secret).
    const ref = ProvisioningOrchestrator.BrokerSecretRefOf('t1')
    assert.equal(f.credentials?.entries.get(ref)?.toString('utf8'), FakeBroker.Secret)
    const tenant = f.directory.GetTenant('t1')
    assert.equal(tenant?.brokerClientId, 'broker-t1')
    assert.equal(tenant?.brokerSecretRef, ref)
    assert.equal(tenant?.parentIssuer, FakeBroker.Issuer)
    assert.deepEqual(tenant?.operatorGroups, [FakeBroker.Group, FakeBroker.TenantGroupPrefix + tenant?.id])
    assert.equal(tenant?.operatorGroupsClaim, undefined)
})

test('with the seam on, enrolling a hive for an EXISTING tenant registers no broker client (the realm already has one)', async () =>
{
    const broker = new FakeBroker()
    const f = await OrchestratorFixture.Create(broker)
    await f.directory.CreateTenant({ id: 't1', clientId: 'c1', displayName: 'Existing T' })
    const input = OrchestratorFixture.Input()
    input.tenant = { existing: true, id: 't1' }
    const result = await f.orchestrator.Provision(input)
    assert.equal(broker.ensured.length, 0)
    assert.equal(broker.registered.length, 0)
    assert.equal(result.secrets.brokerClientId, undefined)
})

test('an org-realm provisioning failure rolls back the tenant and registers no broker client', async () =>
{
    const broker = new FakeBroker()
    broker.failEnsure = true
    const f = await OrchestratorFixture.Create(broker)
    const err = await f.CaptureFailure()
    assert.ok(err.rollback.rolledBack.includes('tenant:t1'))
    assert.equal(broker.registered.length, 0)
    assert.equal(broker.deregistered.length, 0)
    assert.ok(!err.rollback.rolledBack.some(s => s.startsWith('broker-client:')))
    f.AssertStoresEmpty()
})

test('a broker-registration failure rolls back the tenant and never deregisters (nothing was registered)', async () =>
{
    const broker = new FakeBroker()
    broker.failRegister = true
    const f = await OrchestratorFixture.Create(broker)
    const err = await f.CaptureFailure()
    assert.ok(err.rollback.rolledBack.includes('tenant:t1'))
    assert.equal(broker.registered.length, 0)
    assert.equal(broker.deregistered.length, 0)
    assert.ok(!err.rollback.rolledBack.some(s => s.startsWith('broker-client:')))
    f.AssertStoresEmpty()
})

test('a failure after a successful broker registration (CreateHive) deregisters the broker client', async () =>
{
    const broker = new FakeBroker()
    const f = await OrchestratorFixture.Create(broker)
    f.directory.FailCreateHive = true
    const err = await f.CaptureFailure()
    assert.deepEqual(broker.registered, ['t1'])
    assert.deepEqual(broker.deregistered, ['t1'])
    assert.ok(err.rollback.rolledBack.includes('broker-secret:t1'))
    assert.ok(err.rollback.rolledBack.includes('broker-client:t1'))
    assert.ok(err.rollback.rolledBack.includes('tenant:t1'))
    f.AssertStoresEmpty()
})

test('a per-call parent (input.parentIdp) is used in place of the configured seam, and only it', async () =>
{
    const configured = new FakeBroker()
    const supplied = new FakeBroker()
    const f = await OrchestratorFixture.Create(configured)
    const result = await f.orchestrator.Provision({ ...OrchestratorFixture.Input(), parentIdp: supplied })
    assert.deepEqual(supplied.ensured, [{ clientId: 'c1', displayName: 'Existing' }])
    assert.deepEqual(supplied.registered, ['t1'])
    assert.deepEqual(configured.ensured, [])
    assert.deepEqual(configured.registered, [])
    assert.equal(result.secrets.brokerClientId, 'broker-t1')
    assert.equal(f.credentials?.entries.get(ProvisioningOrchestrator.BrokerSecretRefOf('t1'))?.toString('utf8'), FakeBroker.Secret)
})

test('a per-call parent that carries a private CA records it on the tenant parent link, and the control plane\'s own parent records none', async () =>
{
    const pem = '-----BEGIN CERTIFICATE-----\nMIIBTESTONLY\n-----END CERTIFICATE-----\n'
    const supplied = new FakeBroker()
    supplied.ca = pem
    const f = await OrchestratorFixture.Create(new FakeBroker())
    await f.orchestrator.Provision({ ...OrchestratorFixture.Input(), parentIdp: supplied })
    assert.equal(f.directory.GetTenant('t1')?.parentCa, pem)

    const own = await OrchestratorFixture.Create(new FakeBroker())
    await own.orchestrator.Provision(OrchestratorFixture.Input())
    assert.equal(own.directory.GetTenant('t1')?.parentCa, undefined)
})

test('a per-call parent works with no configured seam, and rolls the broker client back at the supplied parent only', async () =>
{
    const supplied = new FakeBroker()
    const f = await OrchestratorFixture.Create(new FakeBroker())
    // Rebuild without a configured parent but with the sealed store, as a control plane with the seam off would have it.
    f.orchestrator = new ProvisioningOrchestrator(f.directory, f.provisioning.AsService(), TestEntitlements.Gate(f.directory, f.statements), undefined, f.credentials)
    f.directory.FailCreateHive = true
    await assert.rejects(() => f.orchestrator.Provision({ ...OrchestratorFixture.Input(), parentIdp: supplied }), (e: unknown) => e instanceof ProvisionFailedError)
    assert.deepEqual(supplied.registered, ['t1'])
    assert.deepEqual(supplied.deregistered, ['t1'], 'the rollback deregisters at the supplied parent')
    f.AssertStoresEmpty()
})

test('a failing broker Deregister during rollback is reported in residue, not rolledBack', async () =>
{
    const broker = new class extends FakeBroker
    {
        public override async Deregister(): Promise<void>
        {
            throw new Error(OrchestratorFixture.UnsafeMessage)
        }
    }()
    const f = await OrchestratorFixture.Create(broker)
    f.directory.FailCreateHive = true
    const err = await f.CaptureFailure()
    assert.ok(err.rollback.residue.includes('broker-client:t1'))
    assert.ok(!err.rollback.rolledBack.includes('broker-client:t1'))
})

test('ProvisionFailedError carries no broker secret', async () =>
{
    const broker = new FakeBroker()
    const f = await OrchestratorFixture.Create(broker)
    f.directory.FailCreateHive = true
    const err = await f.CaptureFailure()
    const blob = err.message + JSON.stringify(err.rollback)
    assert.ok(!blob.includes(FakeBroker.Secret))
})

test('with no seam configured, provisioning registers no broker client and returns no broker secrets', async () =>
{
    const f = await OrchestratorFixture.Create()
    const result = await f.orchestrator.Provision(OrchestratorFixture.Input())
    assert.equal(result.secrets.brokerClientId, undefined)
    assert.equal(result.secrets.brokerRedirectUri, undefined)
})

test('a client at its tenant or hive limit, or without a statement, is refused not-entitled with zero writes', async () =>
{
    // create-tenant is gated against the client cap (client scope); enrol-hive against the new tenant own plan (tenant
    // scope). Each case states the client statement and, where the refusal is the tenant's, the tenant statement for t1.
    const cases: ReadonlyArray<{ client?: Record<string, number>; tenant?: Record<string, number>; reason: NotEntitledReason }> = [
        { client: { 'tenants': 0, 'hives': 5 }, reason: NotEntitledReason.LimitReached },
        { client: undefined, reason: NotEntitledReason.NotInPlan },
        { client: { 'tenants': 5 }, tenant: { 'hives': 0 }, reason: NotEntitledReason.LimitReached },
        { client: { 'tenants': 5 }, tenant: { 'tenants': 5 }, reason: NotEntitledReason.NotInPlan },
    ]
    for (const { client, tenant, reason } of cases)
    {
        const f = await OrchestratorFixture.Create()
        f.statements.State('c1', client === undefined ? undefined : { Limits: client })
        f.statements.TenantState('t1', tenant === undefined ? undefined : { Limits: tenant })
        await assert.rejects(() => f.orchestrator.Provision(OrchestratorFixture.Input()), (e: unknown) => e instanceof CustomerApiError && e.Reason === reason)
        f.AssertStoresEmpty()
        assert.equal(f.provisioning.Calls.length, 0)
        }
})

test('FederateTenant federates an unfederated hosted tenant against the configured seam, recording the link and returning it without the secret', async () =>
{
    const broker = new FakeBroker()
    const f = await OrchestratorFixture.Create(broker)
    await f.directory.CreateTenant({ id: 't1', clientId: 'c1', displayName: 'Existing' })
    const result = await f.orchestrator.FederateTenant('t1')
    assert.ok(result !== undefined)
    assert.equal(result.alreadyFederated, false)
    assert.equal(result.parentIssuer, FakeBroker.Issuer)
    assert.equal(result.parentRealm, 'org-c1')
    assert.equal(result.brokerClientId, 'broker-t1')
    assert.deepEqual(result.operatorGroups, [FakeBroker.Group, FakeBroker.TenantGroupPrefix + 't1'])
    // The configured seam was used: the org realm ensured with the client's display name, the broker client registered.
    assert.deepEqual(broker.ensured, [{ clientId: 'c1', displayName: 'Existing' }])
    assert.deepEqual(broker.registered, ['t1'])
    // The link is recorded on the tenant; the broker secret is sealed into the store and never rides back on the result.
    const tenant = f.directory.GetTenant('t1')
    assert.equal(tenant?.brokerClientId, 'broker-t1')
    assert.equal(tenant?.parentIssuer, FakeBroker.Issuer)
    assert.deepEqual(tenant?.operatorGroups, [FakeBroker.Group, FakeBroker.TenantGroupPrefix + 't1'])
    assert.equal(f.credentials?.entries.get(ProvisioningOrchestrator.BrokerSecretRefOf('t1'))?.toString('utf8'), FakeBroker.Secret)
    assert.ok(!JSON.stringify(result).includes(FakeBroker.Secret), 'the broker secret never surfaces on the federation result')
})

test('FederateTenant is idempotent: an already-federated tenant keeps its link and is not re-registered', async () =>
{
    const broker = new FakeBroker()
    const f = await OrchestratorFixture.Create(broker)
    await f.directory.CreateTenant({ id: 't1', clientId: 'c1', displayName: 'Existing' })
    await f.orchestrator.FederateTenant('t1')
    const again = await f.orchestrator.FederateTenant('t1')
    assert.ok(again !== undefined)
    assert.equal(again.alreadyFederated, true)
    assert.equal(again.brokerClientId, 'broker-t1')
    assert.equal(again.parentRealm, 'org-c1')
    assert.equal(broker.registered.length, 1, 'the broker client is registered exactly once across re-runs')
    assert.equal(broker.ensured.length, 1, 'the org realm is ensured exactly once across re-runs')
})

test('FederateTenant returns undefined when no parent seam is configured, writing nothing', async () =>
{
    const f = await OrchestratorFixture.Create()
    await f.directory.CreateTenant({ id: 't1', clientId: 'c1', displayName: 'Existing' })
    const result = await f.orchestrator.FederateTenant('t1')
    assert.equal(result, undefined)
    assert.equal(f.directory.GetTenant('t1')?.brokerClientId, undefined)
})

test('FederateTenant rejects an unknown tenant', async () =>
{
    const f = await OrchestratorFixture.Create(new FakeBroker())
    await assert.rejects(() => f.orchestrator.FederateTenant('ghost'), (e: unknown) => e instanceof UnknownTenantError)
})
