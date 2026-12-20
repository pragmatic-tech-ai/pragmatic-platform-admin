import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'
import { EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { ConnectIdpRequest, CreateTenantRequest, CustomerApiError, CustomerErrorCode, DomainVerificationRequest, DomainVerificationState, IdpProvider, ListTenantsRequest, NotEntitledReason } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { DomainVerificationRecord, DomainVerifyThrottledError } from '../../tenant-plane/index.js'
import { TxtLookupStatus } from '../../txt-resolver.js'
import { EntitlementSamples } from '../../entitlements/tests/entitlement-samples.js'
import { CustomerFixture, FakeParentIdp } from './customer-fixture.js'
import type { ILedgerTenants } from '../ledger-tenant-client.js'
import { ClientLock } from '../client-lock.js'
import { PlatformCustomerApiService } from '../platform-customer-api-service.js'
import type { PlatformEmailDomains } from '../../platform-email-domains.js'

/** A domain service whose check is throttled (more lookups than the tenant's window allows). */
/** A ClientLock that tells the test when a given number of sections have queued (no timing guesswork). */
class ObservedClientLock extends ClientLock
{
    private runs = 0
    private readonly waiters: Array<{ Count: number, Resolve: () => void }> = []

    public override Run<T>(clientId: string, work: () => Promise<T>): Promise<T>
    {
        const result = super.Run(clientId, work)
        this.runs++
        for (const waiter of this.waiters.filter(w => w.Count <= this.runs))
        {
            waiter.Resolve()
        }
        return result
    }

    /** Resolves once at least `count` sections have been queued. */
    public Queued(count: number): Promise<void>
    {
        if (this.runs >= count)
        {
            return Promise.resolve()
        }
        return new Promise<void>(resolve => { this.waiters.push({ Count: count, Resolve: resolve }) })
    }
}

class ThrottledDomains
{
    private static readonly Message = 'Too many verification attempts'

    public constructor(private readonly inner: PlatformEmailDomains)
    {
    }

    public Holds(tenantId: string, domain: string): boolean
    {
        return this.inner.Holds(tenantId, domain)
    }

    public async CheckForCustomer(): Promise<never>
    {
        throw new DomainVerifyThrottledError(ThrottledDomains.Message)
    }
}

/** Records each register call and, when armed, refuses it with a customer error (as the real ledger client would). */
class RecordingLedger implements ILedgerTenants
{
    public readonly Calls: Array<readonly [string, string, string]> = []
    public Fail: CustomerErrorCode | undefined

    public async Register(clientId: string, tenantId: string, displayName: string): Promise<void>
    {
        this.Calls.push([clientId, tenantId, displayName])
        if (this.Fail !== undefined)
        {
            throw new CustomerApiError(this.Fail)
        }
    }
}

class ServiceCases
{
    public static readonly TenantId = 'acme-main'
    public static readonly OtherTenantId = 'acme-second'
    public static readonly DisplayName = 'Acme main'
    public static readonly Domain = 'acme.test'
    public static readonly OtherDomain = 'acme-two.test'
    public static readonly OtherClient = 'globex'
    public static readonly OtherClientTenant = 'globex-main'
    public static readonly Reserved: readonly string[] = ['admin', 'api', 'pragmatic', 'www']
    public static readonly ShortWaitMs = 20
    public static readonly Concurrent = 4
    public static readonly TwoTenants = { 'tenants': 2, 'hives': 1, 'verified-domains': 1 }
    public static readonly NoDomains = { 'tenants': 1, 'hives': 1 }

    public static async Refusal(work: Promise<unknown>): Promise<{ code: CustomerErrorCode, reason: NotEntitledReason | undefined }>
    {
        try
        {
            await work
        }
        catch (err)
        {
            assert.ok(err instanceof CustomerApiError, 'a CustomerApiError: ' + String(err))
            return { code: err.CustomerCode, reason: err.Reason }
        }
        assert.fail('expected a refusal')
    }

    public static Create(tenantId: string = ServiceCases.TenantId, clientId: string = EntitlementSamples.ClientId): CreateTenantRequest
    {
        return new CreateTenantRequest(clientId, tenantId, ServiceCases.DisplayName)
    }

    public static Domains(domain: string = ServiceCases.Domain, tenantId: string = ServiceCases.TenantId): DomainVerificationRequest
    {
        return new DomainVerificationRequest(EntitlementSamples.ClientId, tenantId, domain)
    }
}

describe('PlatformCustomerApiService: tenants and domains', () =>
{
    const S = EntitlementSamples
    const C = ServiceCases
    SqlTestSessions.Describe('PlatformCustomerApiService', (makeSession, backend) =>
    {
        it(`${backend}: an unknown client is not-admin-of-client`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            assert.deepEqual(await C.Refusal(f.Service().ListTenants(S.Admin(), new ListTenantsRequest(S.ClientId))), { code: CustomerErrorCode.NotAdminOfClient, reason: undefined })
            assert.deepEqual(await C.Refusal(f.Service().CreateTenant(S.Admin(), C.Create())), { code: CustomerErrorCode.NotAdminOfClient, reason: undefined })
        })

        it(`${backend}: a caller not among the admins is not-admin-of-client`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            assert.equal((await C.Refusal(f.Service().ListTenants(CustomerFixture.Stranger, new ListTenantsRequest(S.ClientId)))).code, CustomerErrorCode.NotAdminOfClient)
            assert.equal((await C.Refusal(f.Service().CreateTenant(CustomerFixture.Stranger, C.Create()))).code, CustomerErrorCode.NotAdminOfClient)
        })

        it(`${backend}: creates and lists a tenant`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            const view = await f.Service().CreateTenant(S.Admin(), C.Create())
            assert.equal(view.TenantId, C.TenantId)
            assert.equal(view.ClientId, S.ClientId)
            assert.deepEqual((await f.Service().ListTenants(S.Admin(), new ListTenantsRequest(S.ClientId))).map(tenant => tenant.TenantId), [C.TenantId])
            assert.equal((f.Directory.GetTenant(C.TenantId) as { createdBy?: string }).createdBy, S.Admin().Key)
        })

        it(`${backend}: registers each created tenant in the ledger`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            const ledger = new RecordingLedger()
            const view = await new PlatformCustomerApiService({ ...f.Parts, Ledger: ledger }).CreateTenant(S.Admin(), C.Create())
            assert.equal(view.TenantId, C.TenantId)
            assert.deepEqual(ledger.Calls, [[S.ClientId, C.TenantId, C.DisplayName]])
        })

        it(`${backend}: a ledger register failure refuses the create before the operational record is written`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            const ledger = new RecordingLedger()
            ledger.Fail = CustomerErrorCode.TenantTaken
            const service = new PlatformCustomerApiService({ ...f.Parts, Ledger: ledger })
            assert.equal((await C.Refusal(service.CreateTenant(S.Admin(), C.Create()))).code, CustomerErrorCode.TenantTaken)
            assert.equal(f.Directory.GetTenant(C.TenantId), undefined)
            assert.deepEqual(ledger.Calls, [[S.ClientId, C.TenantId, C.DisplayName]])
        })

        it(`${backend}: suspended refuses create-tenant and start-domain-verification; list and check pass`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            await f.Service().CreateTenant(S.Admin(), C.Create())
            await f.Service().StartDomainVerification(S.Admin(), C.Domains())
            await f.State(S.Statement(2, { State: EntitlementState.Suspended, Limits: { 'tenants': 5, 'hives': 5, 'verified-domains': 5 } }))
            assert.deepEqual(await C.Refusal(f.Service().CreateTenant(S.Admin(), C.Create(C.OtherTenantId))), { code: CustomerErrorCode.NotEntitled, reason: NotEntitledReason.Suspended })
            assert.deepEqual(await C.Refusal(f.Service().StartDomainVerification(S.Admin(), C.Domains(C.OtherDomain))), { code: CustomerErrorCode.NotEntitled, reason: NotEntitledReason.Suspended })
            assert.equal((await f.Service().ListTenants(S.Admin(), new ListTenantsRequest(S.ClientId))).length, 1)
            assert.equal((await f.Service().CheckDomainVerification(S.Admin(), C.Domains())).State, DomainVerificationState.Pending)
        })

        it(`${backend}: a limit the plan does not carry is not-in-plan`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1, { Limits: C.NoDomains }))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId, Limits: C.NoDomains }))
            await f.Service().CreateTenant(S.Admin(), C.Create())
            assert.deepEqual(await C.Refusal(f.Service().StartDomainVerification(S.Admin(), C.Domains())), { code: CustomerErrorCode.NotEntitled, reason: NotEntitledReason.NotInPlan })
        })

        it(`${backend}: a just-born tenant with no statement of its own is judged against the org plan`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.Service().CreateTenant(S.Admin(), C.Create())
            // The ledger has not issued the new tenant a statement of its own yet; the plan is org-level, so the
            // client/org plan governs a tenant-scope operation rather than refusing it `not-in-plan`.
            assert.equal((await f.Service().StartDomainVerification(S.Admin(), C.Domains())).State, DomainVerificationState.Pending)
        })

        it(`${backend}: usage at the limit is limit-reached`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            await f.Service().CreateTenant(S.Admin(), C.Create())
            assert.deepEqual(await C.Refusal(f.Service().CreateTenant(S.Admin(), C.Create(C.OtherTenantId))), { code: CustomerErrorCode.NotEntitled, reason: NotEntitledReason.LimitReached })
            await f.Service().StartDomainVerification(S.Admin(), C.Domains())
            assert.deepEqual(await C.Refusal(f.Service().StartDomainVerification(S.Admin(), C.Domains(C.OtherDomain))), { code: CustomerErrorCode.NotEntitled, reason: NotEntitledReason.LimitReached })
            // Restarting the domain it holds adds nothing, so it is not refused.
            assert.equal((await f.Service().StartDomainVerification(S.Admin(), C.Domains())).Domain, C.Domain)
        })

        it(`${backend}: four concurrent create-tenant at tenants: 1 land exactly one tenant`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            const service = f.Service()
            const outcomes = await Promise.allSettled(Array.from({ length: C.Concurrent }, (_, i) => service.CreateTenant(S.Admin(), C.Create(C.TenantId + i))))
            assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1)
            assert.equal(f.Directory.ListTenants(S.ClientId).length, 1)
            for (const outcome of outcomes.filter(o => o.status === 'rejected'))
            {
                assert.equal(((outcome as PromiseRejectedResult).reason as CustomerApiError).Reason, NotEntitledReason.LimitReached)
            }
        })

        it(`${backend}: a taken tenant id is tenant-taken`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1, { Limits: C.TwoTenants }))
            await f.State(S.Statement(1, { ClientId: C.OtherClient }))
            await f.Service().CreateTenant(S.Admin(), C.Create(C.OtherClientTenant, C.OtherClient))
            await f.State(S.TenantStatement(1, { ClientId: C.OtherClient, TenantId: C.OtherClientTenant }))
            assert.equal((await C.Refusal(f.Service().CreateTenant(S.Admin(), C.Create(C.OtherClientTenant)))).code, CustomerErrorCode.TenantTaken)
        })

        it(`${backend}: a reserved tenant id is invalid-request and nothing is recorded (a malformed one: the e2e test, through the routes)`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            for (const reserved of C.Reserved)
            {
                assert.equal((await C.Refusal(f.Service().CreateTenant(S.Admin(), C.Create(reserved)))).code, CustomerErrorCode.InvalidRequest)
            }
            assert.deepEqual(f.Directory.ListTenants(S.ClientId), [])
        })

        it(`${backend}: a throttled verification check is rate-limited, not unavailable`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            await f.Service().CreateTenant(S.Admin(), C.Create())
            await f.Service().StartDomainVerification(S.Admin(), C.Domains())
            const throttled = new PlatformCustomerApiService({ ...f.Parts, Domains: new ThrottledDomains(f.Domains) as unknown as PlatformEmailDomains })
            assert.equal((await C.Refusal(throttled.CheckDomainVerification(S.Admin(), C.Domains()))).code, CustomerErrorCode.RateLimited)
        })

        it(`${backend}: a section that cannot start within the lock's wait limit is unavailable`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            const lock = new ObservedClientLock(C.ShortWaitMs)
            const service = new PlatformCustomerApiService({ ...f.Parts, Lock: lock })
            // The blocker holds the section until the service's section has queued behind it AND the wait limit has
            // passed (not for a fixed time), so a slow machine cannot let the lock go before the service asks for it.
            let release: () => void = () => {}
            const held = new Promise<void>(resolve => { release = resolve })
            const blocker = lock.Run(S.ClientId, () => held)
            const refusal = C.Refusal(service.CreateTenant(S.Admin(), C.Create()))
            await lock.Queued(2)
            await new Promise<void>(resolve => setTimeout(resolve, C.ShortWaitMs * 3))
            release()
            await blocker
            assert.equal((await refusal).code, CustomerErrorCode.Unavailable)
            assert.deepEqual(f.Directory.ListTenants(S.ClientId), [])
        })

        it(`${backend}: a tenant of another client is unknown-tenant`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            await f.State(S.Statement(1, { ClientId: C.OtherClient }))
            await f.Service().CreateTenant(S.Admin(), C.Create(C.OtherClientTenant, C.OtherClient))
            await f.State(S.TenantStatement(1, { ClientId: C.OtherClient, TenantId: C.OtherClientTenant }))
            assert.equal((await C.Refusal(f.Service().StartDomainVerification(S.Admin(), C.Domains(C.Domain, C.OtherClientTenant)))).code, CustomerErrorCode.UnknownTenant)
            assert.equal((await C.Refusal(f.Service().CheckDomainVerification(S.Admin(), C.Domains(C.Domain, C.OtherClientTenant)))).code, CustomerErrorCode.UnknownTenant)
        })

        it(`${backend}: a domain another tenant holds is domain-taken`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            await f.State(S.Statement(1, { ClientId: C.OtherClient }))
            await f.Service().CreateTenant(S.Admin(), C.Create())
            await f.Service().CreateTenant(S.Admin(), C.Create(C.OtherClientTenant, C.OtherClient))
            await f.State(S.TenantStatement(1, { ClientId: C.OtherClient, TenantId: C.OtherClientTenant }))
            const other = await f.Service().StartDomainVerification(S.Admin(), new DomainVerificationRequest(C.OtherClient, C.OtherClientTenant, C.Domain))
            f.Txt.Answer = { status: TxtLookupStatus.Found, records: [[other.RecordValue]] }
            assert.equal((await f.Service().CheckDomainVerification(S.Admin(), new DomainVerificationRequest(C.OtherClient, C.OtherClientTenant, C.Domain))).State, DomainVerificationState.Verified)
            assert.equal((await C.Refusal(f.Service().StartDomainVerification(S.Admin(), C.Domains()))).code, CustomerErrorCode.DomainTaken)
        })

        it(`${backend}: another tenant's unproven claim never blocks the owner who proves the domain`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            await f.State(S.Statement(1, { ClientId: C.OtherClient }))
            await f.Service().CreateTenant(S.Admin(), C.Create())
            await f.Service().CreateTenant(S.Admin(), C.Create(C.OtherClientTenant, C.OtherClient))
            await f.State(S.TenantStatement(1, { ClientId: C.OtherClient, TenantId: C.OtherClientTenant }))
            await f.Service().StartDomainVerification(S.Admin(), new DomainVerificationRequest(C.OtherClient, C.OtherClientTenant, C.Domain))
            const owner = await f.Service().StartDomainVerification(S.Admin(), C.Domains())
            f.Txt.Answer = { status: TxtLookupStatus.Found, records: [[owner.RecordValue]] }
            assert.equal((await f.Service().CheckDomainVerification(S.Admin(), C.Domains())).State, DomainVerificationState.Verified)
            assert.equal((await C.Refusal(f.Service().StartDomainVerification(S.Admin(), new DomainVerificationRequest(C.OtherClient, C.OtherClientTenant, C.Domain)))).code, CustomerErrorCode.DomainTaken)
        })

        it(`${backend}: check answers verified once the TXT record resolves`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            await f.State(S.TenantStatement(1, { TenantId: C.TenantId }))
            await f.Service().CreateTenant(S.Admin(), C.Create())
            const started = await f.Service().StartDomainVerification(S.Admin(), C.Domains())
            assert.equal(started.State, DomainVerificationState.Pending)
            assert.equal(started.RecordName, DomainVerificationRecord.NameFor(C.Domain))
            assert.ok(started.RecordValue.startsWith(DomainVerificationRecord.ValuePrefix))
            assert.equal((await f.Service().CheckDomainVerification(S.Admin(), C.Domains())).State, DomainVerificationState.Pending)
            f.Txt.Answer = { status: TxtLookupStatus.Found, records: [[started.RecordValue]] }
            assert.equal((await f.Service().CheckDomainVerification(S.Admin(), C.Domains())).State, DomainVerificationState.Verified)
        })
    })
})

describe('PlatformCustomerApiService: connect IdP (T-B4)', () =>
{
    const S = EntitlementSamples
    const C = ServiceCases
    SqlTestSessions.Describe('PlatformCustomerApiService connect-idp', (makeSession, backend) =>
    {
        it(`${backend}: an admin connects an OIDC provider; the upstream is configured on the org parent realm and the callback returned`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            const request = new ConnectIdpRequest(S.ClientId, IdpProvider.Oidc, 'client', 'secret', 'https://idp.acme.com', null, null, null, null, null)
            const connection = await f.Service().ConnectIdp(S.Admin(), request)
            assert.equal(connection.RealmId, 'org-' + S.ClientId)
            assert.equal(connection.CallbackUrl, 'https://login.test/realms/org-' + S.ClientId + '/broker/oidc/callback')
            assert.equal(f.ParentIdp.connected.length, 1)
            assert.deepEqual(f.ParentIdp.connected[0].upstream, { kind: 'oidc', settings: { clientId: 'client', issuer: 'https://idp.acme.com' }, secret: 'secret' })
        })

        it(`${backend}: a stranger is refused and the seam is not touched`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            const request = new ConnectIdpRequest(S.ClientId, IdpProvider.Google, 'client', 'secret', null, null, null, null, null, null)
            assert.equal((await C.Refusal(f.Service().ConnectIdp(CustomerFixture.Stranger, request))).code, CustomerErrorCode.NotAdminOfClient)
            assert.equal(f.ParentIdp.connected.length, 0)
        })

        it(`${backend}: a rejected configuration is invalid-request, and the seam unconfigured is unavailable`, async () =>
        {
            const f = await CustomerFixture.Open(await makeSession())
            await f.State(S.Statement(1))
            const request = new ConnectIdpRequest(S.ClientId, IdpProvider.Oidc, 'client', 'secret', 'https://idp.acme.com', null, null, null, null, null)
            f.ParentIdp.failConnectWith = FakeParentIdp.InvalidSource()
            assert.equal((await C.Refusal(f.Service().ConnectIdp(S.Admin(), request))).code, CustomerErrorCode.InvalidRequest)
            const offService = new PlatformCustomerApiService({ ...f.Parts, ParentIdp: undefined })
            assert.equal((await C.Refusal(offService.ConnectIdp(S.Admin(), request))).code, CustomerErrorCode.Unavailable)
        })
    })
})
