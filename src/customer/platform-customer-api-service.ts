import { EntitledOperation, EntitlementDecision, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { CentralLoginSubject, EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { ConnectIdpRequest, ConsoleAddressChoice, CustomerIds, IdpConnection, IdpProvider, RelayedLabels, CustomerApiError, CustomerApiGate, CustomerErrorCode, CustomerErrorCodes, EnrolmentStart, EnvironmentRequest, HiveLevel, SuggestedRelayedLabel, TenantView } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import type { ILedgerTenants } from './ledger-tenant-client.js'
import type { CreateTenantRequest, DomainVerification, DomainVerificationRequest, HiveView, ICustomerApiService, LeaveHiveRequest, ListHivesRequest, ListTenantsRequest, RequestEnvironmentRequest, StartEnrolmentRequest, SuggestRelayedLabelRequest } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { ConsoleAddress, CreateEnvironment, type EnvironmentPurpose, type IntentAction } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { IntentRefusal, IntentRefusedError } from '../intents/intent-publisher.js'
import type { IntentRecord } from '../intents/intent-record.js'
import { DomainNotClaimedError, DomainVerificationUnavailableError, DomainVerifyThrottledError, EmailDomainsNotEditableError, IdpAdminError, InvalidEmailDomainError, InvalidRecordIdError, type TenantRecord } from '../tenant-plane/index.js'
import type { HyperscalerUpstream, IParentIdpProvisioner } from '../parent-idp-provisioner.js'
import type { IClientStatements } from '../entitlements/client-statements.js'
import type { ITenantStatements } from '../entitlements/tenant-statements.js'
import { RecordExistsError, UnknownClientError, UnknownTenantError, type PlatformDirectory } from '../platform-directory.js'
import { DomainTakenError, type PlatformEmailDomains } from '../platform-email-domains.js'
import { ClientLock, ClientLockTimeoutError } from './client-lock.js'
import type { ClientUsage } from './client-usage.js'
import { HiveViews } from './hive-views.js'
import { EngineInstallCommand, InvalidInstallLabelError, InvalidInstallReleaseError, InvalidInstallTenantError } from '../enrolment/engine-install-command.js'
import { EnrolmentAgentKind } from '../enrolment/enrolment-code-record.js'
import type { EnrolmentCodeIssuer } from '../enrolment/enrolment-code-issuer.js'
import { PlacementRegistry } from '../placement/placement-registry.js'
import { PlacementState, type PlacementRecord } from '../placement/placement-record.js'
import type { HiveObservationRecord } from '../hive-observation-record.js'
import { PlatformHiveRecords, type PlatformHiveRecord } from '../platform-records.js'
import { HiveNames, type HiveNameBook } from '../hive-names/hive-names.js'
import { randomBytes } from 'node:crypto'

/** The platform release a tenant's install command names (PlatformDeploymentRegistry.InstallReleaseFor). */
export interface IInstallReleases
{
    InstallReleaseFor(tenantId: string): string | undefined
}

/** A hive's agent registration (PlatformDeploymentRegistry): leaving revokes it, so a forgotten agent stops dialling home. */
export interface IHiveRegistrations
{
    DeregisterHive(hiveId: string): Promise<void>
}

/** A hive's last report (HiveObservationRegistry). */
export interface IHiveReports
{
    LatestRecord(hiveId: string): HiveObservationRecord | undefined
}

/** The console adverts (ConsoleAdvertRegistry): leaving a hive forgets its advert, so its domain claims stop counting. */
export interface IHiveAdverts
{
    ForgetHive(hiveId: string): Promise<void>
}

/** Where a requested environment is recorded as a signed intent (IntentPublisher, C3.4). */
export interface IEnvironmentIntents
{
    Publish(hiveId: string, action: IntentAction, publishedBy: string): Promise<IntentRecord>
    /** The hive's open create-environment intent for `environment`, when there is one (a repeated request answers it;
     *  one for another purpose throws IntentRefusedError conflicting-request). */
    OpenCreateOf(hiveId: string, environment: string, purpose: string): IntentRecord | undefined
    /** Runs `work` alone among the hive's publishes (the dedupe and its publish in one turn). */
    ForHive<T>(hiveId: string, work: () => Promise<T>): Promise<T>
    /** Publish for a caller inside ForHive. */
    PublishInTurn(hiveId: string, action: IntentAction, publishedBy: string): Promise<IntentRecord>
}

/** The operator activity log (the console's AuditTrail): what operators must follow up is recorded there. */
export interface IOperatorActivity
{
    Record(actor: string, action: string, target: string, status: number, note?: string): Promise<void>
}

/** What the customer API service works over. */
export interface CustomerApiServiceParts
{
    /** The client-scope statements (admins, account state, `tenants` cap) and the tenant-scope statements (each
     *  tenant's plan, state and `hives`/`verified-domains` budget): the sink implements both. */
    Statements: IClientStatements & ITenantStatements
    Directory: PlatformDirectory
    Domains: PlatformEmailDomains
    Usage: ClientUsage
    /** Shared with the operator side, so an operator's create and a customer's are decided one at a time per scope (a
     *  client for `create-tenant`, a tenant for `enrol-hive`/`verify-email-domain`). */
    Lock: ClientLock
    Codes: EnrolmentCodeIssuer
    Placements: PlacementRegistry
    Releases: IInstallReleases
    Registrations: IHiveRegistrations
    Reports: IHiveReports
    Adverts: IHiveAdverts
    Intents: IEnvironmentIntents
    /** Who holds which hive names: a relayed label is suggested and accepted only while free. */
    Names: HiveNameBook
    /** The suggester's random source (bytes); default `randomBytes`. */
    Random?: (size: number) => Buffer
    /** Without it nothing is recorded for operators (tests). */
    Activity?: IOperatorActivity
    /** Opens each created tenant's commercial record in the clients ledger (D1). Off when the ledger link is unset
     *  (tests, environments without the link): a created tenant is then not registered in the ledger. */
    Ledger?: ILedgerTenants
    /** The parent-IdP provisioning seam (federated-parent IdP): connect-your-IdP configures the org parent realm's
     *  upstream over it. Off when the seam is unconfigured, so ConnectIdp refuses `unavailable`. */
    ParentIdp?: IParentIdpProvisioner
    Now?: () => Date
}

/**
 * The platform admin console's customer API over its platform directory. Every operation first checks the caller
 * against the client's newest entitlement statement (CustomerApiGate: one of its customer admins; a gated operation
 * allowed at the current usage). A gated operation's decision and its write run in one ClientLock section, so usage is
 * counted at the moment of the decision. A tenant the client does not own reads as unknown, like one that does not
 * exist. Reads, checks and leaving are never gated (a suspended client still lists and leaves).
 */
export class PlatformCustomerApiService implements ICustomerApiService
{
    /** Tenant ids a customer may not take: names of the platform's own services and hosts, and words that would read as
     *  ours in a host name. Operators are not bound by it. */
    public static readonly ReservedTenantIds: ReadonlySet<string> = CustomerIds.ReservedWords
    public static readonly LeaveAction = 'POST'
    public static readonly LeaveTarget = '/internal/customer/v1/leave-hive'
    private static readonly HostedLeftPrefix = 'customer left hosted hive '
    private static readonly HostedLeftSuffix = ': cluster still placed, remove it (C5.1 automates this)'
    private static readonly StatusOk = 200
    private static readonly LabelLockKey = 'relayed-labels'
    /** Used instead of the tenant id when the tenant id starts with a reserved word (so a suggestion is never reserved). Not itself reserved. */
    private static readonly NeutralPrefix = 'hive'
    private static readonly LabelAlphabet = 'abcdefghijklmnopqrstuvwxyz234567'
    private static readonly LabelCharacters = 4
    private static readonly LabelSeparator = '-'
    private static readonly LabelTries = 32
    private static readonly AlphabetMask = 31
    private static readonly CustomerPrefix = 'customer:'
    // The realm source-setting keys connect-your-IdP writes per provider (pragmatic-tenant-idp descriptor; the client
    // secret is referenced by the provisioner, not set here).
    private static readonly ClientIdSetting = 'clientId'
    private static readonly HostedDomainSetting = 'hostedDomain'
    private static readonly DirectoryTenantIdSetting = 'tenantId'
    private static readonly IssuerSetting = 'issuer'
    private static readonly DiscoveryUrlSetting = 'discoveryUrl'
    private static readonly ScopesSetting = 'scopes'
    private static readonly GroupsClaimSetting = 'groupsClaim'
    private static readonly RefusalCodes: ReadonlyMap<IntentRefusal, CustomerErrorCode> = new Map([
        [IntentRefusal.HiveTakesNoIntents, CustomerErrorCode.HiveTakesNoIntents],
        [IntentRefusal.TooManyOpen, CustomerErrorCode.RateLimited],
        [IntentRefusal.ConflictingRequest, CustomerErrorCode.InvalidRequest],
    ])

    private readonly labelLock = new ClientLock()

    public constructor(protected readonly parts: CustomerApiServiceParts)
    {
    }

    public CreateTenant(customer: CentralLoginSubject, request: CreateTenantRequest): Promise<TenantView>
    {
        return this.Locked(request.ClientId, async () =>
        {
            await this.RequireEntitled(customer, request.ClientId, EntitledOperation.CreateTenant)
            if (PlatformCustomerApiService.ReservedTenantIds.has(request.TenantId))
            {
                throw new CustomerApiError(CustomerErrorCode.InvalidRequest)
            }
            try
            {
                // D1: open the tenant's commercial record in the clients ledger first (idempotent), so the operational
                // record is created only once the ledger holds the tenant and can issue its statement when a plan is
                // set. The ledger down or the id taken fails the create; the operator retries. Off (no link): skipped,
                // and the tenant stays unentitled until the ledger states a plan for it.
                await this.parts.Ledger?.Register(request.ClientId, request.TenantId, request.DisplayName)
                const record = await this.parts.Directory.CreateTenant({ id: request.TenantId, clientId: request.ClientId, displayName: request.DisplayName, createdBy: customer.Key })
                return PlatformCustomerApiService.TenantViewOf(record)
            }
            catch (err)
            {
                throw PlatformCustomerApiService.Refusal(err)
            }
        })
    }

    public async ListTenants(customer: CentralLoginSubject, request: ListTenantsRequest): Promise<readonly TenantView[]>
    {
        await this.RequireAdmin(customer, request.ClientId)
        return this.parts.Directory.ListTenants(request.ClientId).map(tenant => PlatformCustomerApiService.TenantViewOf(tenant))
    }

    public StartDomainVerification(customer: CentralLoginSubject, request: DomainVerificationRequest): Promise<DomainVerification>
    {
        return this.Locked(request.TenantId, async () =>
        {
            // Restarting a domain the tenant already holds adds nothing, so it does not count against the tenant's
            // limit; a suspended tenant or a suspended client is refused either way.
            const held = this.parts.Domains.Holds(request.TenantId, request.Domain) ? 1 : 0
            const usage = await this.parts.Usage.Of(request.TenantId, EntitledOperation.VerifyEmailDomain) - held
            await this.RequireTenantEntitled(customer, request.ClientId, request.TenantId, EntitledOperation.VerifyEmailDomain, usage)
            try
            {
                return await this.parts.Domains.StartForCustomer(request.TenantId, request.Domain)
            }
            catch (err)
            {
                throw PlatformCustomerApiService.Refusal(err)
            }
        })
    }

    public async CheckDomainVerification(customer: CentralLoginSubject, request: DomainVerificationRequest): Promise<DomainVerification>
    {
        await this.RequireAdmin(customer, request.ClientId)
        this.TenantOf(request.ClientId, request.TenantId)
        try
        {
            return await this.parts.Domains.CheckForCustomer(request.TenantId, request.Domain)
        }
        catch (err)
        {
            throw PlatformCustomerApiService.Refusal(err)
        }
    }

    /**
     * Standalone: the install command only (admin of the client; nothing recorded or counted). Enrolled and Delegated:
     * gated `enrol-hive`; the install command plus a one-time enrolment code for an engine hive. Hosted: gated
     * `enrol-hive`; a requested placement. The command names the newest release the tenant admits (none: unavailable).
     */
    public async StartEnrolment(customer: CentralLoginSubject, request: StartEnrolmentRequest): Promise<EnrolmentStart>
    {
        if (request.Level === HiveLevel.Standalone)
        {
            await this.RequireAdmin(customer, request.ClientId)
            this.TenantOf(request.ClientId, request.TenantId)
            PlatformCustomerApiService.RequireOwnDomain(request)
            return EnrolmentStart.Standalone(this.InstallCommandFor(request.TenantId, request.Level))
        }
        return await this.Locked(request.TenantId, async () =>
        {
            await this.RequireTenantEntitled(customer, request.ClientId, request.TenantId, EntitledOperation.EnrolHive, await this.parts.Usage.Of(request.TenantId, EntitledOperation.EnrolHive))
            if (request.Level === HiveLevel.Hosted)
            {
                PlatformCustomerApiService.RequireOwnDomain(request)
                return EnrolmentStart.Hosted((await this.parts.Placements.Request(request.ClientId, request.TenantId, customer.Key)).id)
            }
            if (request.ConsoleAddress === ConsoleAddressChoice.RelayedHiveSubdomain)
            {
                // Labels are global but this lock is per client: the label check and the code that holds it run one at a time across
                // clients. The console is one process, so an in-process lock is the whole guard. The short gap while a code is spent and
                // its hive recorded stays covered by the enrolment-time name check (HiveEnrolmentHandler, code unspent on a collision).
                return await this.labelLock.Run(PlatformCustomerApiService.LabelLockKey, () => this.IssueConnected(customer, request, this.RelayedInstallCommandFor(request.TenantId, request.Level as HiveLevel.Enrolled | HiveLevel.Delegated, request.Label)))
            }
            return await this.IssueConnected(customer, request, this.InstallCommandFor(request.TenantId, request.Level))
        })
    }

    private async IssueConnected(customer: CentralLoginSubject, request: StartEnrolmentRequest, command: string): Promise<EnrolmentStart>
    {
        const code = await this.parts.Codes.Issue({ ClientId: request.ClientId, TenantId: request.TenantId, Level: request.Level, AgentKind: EnrolmentAgentKind.Hive, IssuedBy: customer.Key, ...(request.Label === null ? {} : { Label: request.Label }) })
        return EnrolmentStart.Connected(request.Level as HiveLevel.Enrolled | HiveLevel.Delegated, command, code.Code, code.ExpiresAt)
    }

    /**
     * A free label for a relayed hive of the tenant: `<tenant>-<4 base32>` like a Hosted placement's, checked against the
     * names book (its console and sign-in names). Reads only: nothing is reserved and no code is issued, so the
     * customer may edit it, and StartEnrolment and the enrolment itself still guard the name.
     */
    public async SuggestRelayedLabel(customer: CentralLoginSubject, request: SuggestRelayedLabelRequest): Promise<SuggestedRelayedLabel>
    {
        const S = PlatformCustomerApiService
        await this.RequireAdmin(customer, request.ClientId)
        this.TenantOf(request.ClientId, request.TenantId)
        const prefix = RelayedLabels.IsReserved(request.TenantId) ? S.NeutralPrefix : request.TenantId
        for (let attempt = 0; attempt < S.LabelTries; attempt++)
        {
            const bytes = (this.parts.Random ?? randomBytes)(S.LabelCharacters)
            let suffix = ''
            for (let i = 0; i < S.LabelCharacters; i++)
            {
                suffix += S.LabelAlphabet[(bytes[i] as number) & S.AlphabetMask]
            }
            const label = prefix + S.LabelSeparator + suffix
            if (this.LabelUsable(label) && !this.LabelHeld(label))
            {
                return new SuggestedRelayedLabel(label)
            }
        }
        throw new CustomerApiError(CustomerErrorCode.Unavailable)
    }

    /** The client's hives (of one tenant or all) and its open placements (pending). */
    public async ListHives(customer: CentralLoginSubject, request: ListHivesRequest): Promise<readonly HiveView[]>
    {
        await this.RequireAdmin(customer, request.ClientId)
        const tenants = request.TenantId === null ? this.parts.Directory.ListTenants(request.ClientId) : [this.TenantOf(request.ClientId, request.TenantId)]
        const now = this.Now()
        const hives = tenants.flatMap(tenant => this.parts.Directory.ListHives(tenant.id) as readonly PlatformHiveRecord[])
            .map(hive => HiveViews.Of(hive, this.parts.Reports.LatestRecord(hive.id), now))
        const placements = this.parts.Placements.ShownFor(request.ClientId, request.TenantId ?? undefined).map(placement => HiveViews.OfPlacement(placement))
        return [...hives, ...placements]
    }

    /**
     * The customer uninstalled: the hive is marked gone first (kept, never deleted; from then on the deployment registry
     * refuses to register it again, so an install or registration racing the leave cannot bring its agent back), then its
     * agent registration is revoked and its console advert forgotten (its domain claims released). Leaving a Hosted hive
     * placed by a host (C5.1) publishes its removal (the host deletes the cluster; on removed its credential is deleted);
     * leaving a legacy Hosted hive records an operator activity entry: its cluster is still placed on our machines. A
     * placement no hive enrolled from yet is withdrawn instead: cancelled while requested, otherwise removed from its host. Never gated: a suspended client may leave. Leaving again answers the gone hive.
     */
    public async LeaveHive(customer: CentralLoginSubject, request: LeaveHiveRequest): Promise<HiveView>
    {
        await this.RequireAdmin(customer, request.ClientId)
        const placement = this.parts.Placements.ShownOf(request.ClientId, request.HiveId)
        if (placement !== undefined)
        {
            return HiveViews.OfPlacement(await this.Withdraw(placement))
        }
        const directory = this.parts.Directory
        const hive = directory.GetHive(request.HiveId) as PlatformHiveRecord | undefined
        const tenant = hive === undefined ? undefined : directory.GetTenant(hive.tenantId)
        if (hive === undefined || tenant === undefined || tenant.clientId !== request.ClientId)
        {
            throw new CustomerApiError(CustomerErrorCode.UnknownHive)
        }
        const leaving = !PlatformHiveRecords.HasLeft(hive)
        const left = await directory.MarkHiveLeft(hive.id)
        await this.parts.Registrations.DeregisterHive(hive.id)
        await this.parts.Adverts.ForgetHive(hive.id)
        const placed = this.parts.Placements.OfHive(hive.id)
        if (placed !== undefined)
        {
            // A hive placed on one of our hosts (C5.1): its host removes the cluster, then its credential is deleted.
            if (PlacementRegistry.IsRemovable(placed))
            {
                await this.parts.Placements.BeginRemoval(placed.id)
            }
        }
        else if (leaving && PlatformHiveRecords.LevelOf(left) === HiveLevel.Hosted)
        {
            const S = PlatformCustomerApiService
            await this.parts.Activity?.Record(customer.Email, S.LeaveAction, S.LeaveTarget, S.StatusOk, S.HostedLeftPrefix + hive.id + S.HostedLeftSuffix)
        }
        return HiveViews.Of(left, this.parts.Reports.LatestRecord(hive.id), this.Now())
    }

    /** A placement no hive enrolled from yet: cancelled while requested, otherwise removed from its host. */
    private async Withdraw(placement: PlacementRecord): Promise<PlacementRecord>
    {
        return placement.state === PlacementState.Requested ? await this.parts.Placements.Cancel(placement.id) : await this.parts.Placements.BeginRemoval(placement.id)
    }

    /**
     * An environment on one of the client's Enrolled or Delegated hives (C3.4): recorded as a signed create-environment
     * intent at the hive's level, at the engine's version. A repeated request for an environment still open answers the
     * same intent (one for another purpose is `invalid-request`), and a hive with the most open intents it keeps is
     * refused `rate-limited`. Admin only (no plan limit counts environments); a hive of another client reads as unknown;
     * a hive that takes no intents is refused `hive-takes-no-intents`.
     */
    public async RequestEnvironment(customer: CentralLoginSubject, request: RequestEnvironmentRequest): Promise<EnvironmentRequest>
    {
        const S = PlatformCustomerApiService
        await this.RequireAdmin(customer, request.ClientId)
        const directory = this.parts.Directory
        const hive = directory.GetHive(request.HiveId) as PlatformHiveRecord | undefined
        const tenant = hive === undefined ? undefined : directory.GetTenant(hive.tenantId)
        if (hive === undefined || tenant === undefined || tenant.clientId !== request.ClientId)
        {
            throw new CustomerApiError(CustomerErrorCode.UnknownHive)
        }
        const action = new CreateEnvironment(request.Environment, request.Purpose as string as EnvironmentPurpose, null)
        let record: IntentRecord
        try
        {
            const intents = this.parts.Intents
            record = await intents.ForHive(hive.id, async () => intents.OpenCreateOf(hive.id, request.Environment, request.Purpose) ?? await intents.PublishInTurn(hive.id, action, S.CustomerPrefix + customer.Key))
        }
        catch (err)
        {
            if (err instanceof IntentRefusedError)
            {
                throw new CustomerApiError(S.RefusalCodes.get(err.Code) ?? CustomerErrorCode.InvalidRequest)
            }
            throw err
        }
        return new EnvironmentRequest(record.id, hive.id, PlatformHiveRecords.LevelOf(hive), new Date(record.expiresAt))
    }

    /**
     * Attaches the org's cloud IdP to its parent realm (`org-<clientId>`): configures the matching source over the
     * parent-IdP seam and returns the broker callback the org registers at its provider. Admin of the client only (it is
     * org-wide, not plan-counted); the configure + the secret write run in the client's lock. The seam unconfigured is
     * `unavailable`; a configuration the parent IdP rejects is `invalid-request`.
     */
    public async ConnectIdp(customer: CentralLoginSubject, request: ConnectIdpRequest): Promise<IdpConnection>
    {
        const parentIdp = this.parts.ParentIdp
        if (parentIdp === undefined)
        {
            throw new CustomerApiError(CustomerErrorCode.Unavailable)
        }
        await this.RequireAdmin(customer, request.ClientId)
        return this.Locked(request.ClientId, async () =>
        {
            try
            {
                const connection = await parentIdp.ConnectHyperscaler(request.ClientId, PlatformCustomerApiService.UpstreamOf(request))
                return new IdpConnection(request.ClientId, request.Provider, connection.realmId, connection.callbackUrl)
            }
            catch (err)
            {
                throw PlatformCustomerApiService.IdpRefusal(err)
            }
        })
    }

    /** The source kind and non-secret settings for a provider; the secret is carried separately and referenced by the seam. */
    private static UpstreamOf(request: ConnectIdpRequest): HyperscalerUpstream
    {
        const S = PlatformCustomerApiService
        return { kind: request.Provider, settings: S.SettingsOf(request), secret: request.ProviderClientSecret }
    }

    private static SettingsOf(request: ConnectIdpRequest): Record<string, unknown>
    {
        const S = PlatformCustomerApiService
        const settings: Record<string, unknown> = { [S.ClientIdSetting]: request.ProviderClientId }
        if (request.Provider === IdpProvider.Google && request.HostedDomain !== null)
        {
            settings[S.HostedDomainSetting] = request.HostedDomain
        }
        if (request.Provider === IdpProvider.Entra && request.DirectoryTenantId !== null)
        {
            settings[S.DirectoryTenantIdSetting] = request.DirectoryTenantId
        }
        if (request.Provider === IdpProvider.Oidc)
        {
            settings[S.IssuerSetting] = request.Issuer
            if (request.DiscoveryUrl !== null) settings[S.DiscoveryUrlSetting] = request.DiscoveryUrl
            if (request.Scopes !== null) settings[S.ScopesSetting] = [...request.Scopes]
            if (request.GroupsClaim !== null) settings[S.GroupsClaimSetting] = request.GroupsClaim
        }
        return settings
    }

    /** A parent-IdP admin failure for the customer: a rejected configuration (400) is the org's to fix (`invalid-request`);
     *  anything else — transport, an unexpected status — is `unavailable`. Never leaks the parent's response. */
    private static IdpRefusal(err: unknown): CustomerApiError
    {
        if (err instanceof IdpAdminError && err.Status === 400)
        {
            return new CustomerApiError(CustomerErrorCode.InvalidRequest)
        }
        return new CustomerApiError(CustomerErrorCode.Unavailable)
    }

    /** The statement, when the customer administers the client. */
    protected async RequireAdmin(customer: CentralLoginSubject, clientId: string): Promise<EntitlementStatement>
    {
        return CustomerApiGate.RequireAdmin(clientId, await this.parts.Statements.Current(clientId), customer)
    }

    /** RequireAdmin, then the entitlement's decision at the client's current usage; run inside the client's lock. For a
     *  client-scope operation (`create-tenant`). */
    protected async RequireEntitled(customer: CentralLoginSubject, clientId: string, operation: EntitledOperation): Promise<EntitlementStatement>
    {
        const statement = await this.RequireAdmin(customer, clientId)
        return CustomerApiGate.RequireEntitled(clientId, statement, customer, operation, await this.parts.Usage.Of(clientId, operation))
    }

    /**
     * A tenant-scope operation (`enrol-hive`/`verify-email-domain`): the caller administers the client, the tenant
     * belongs to the client, the client is not suspended (the client-level hold cascades), and the plan allows the
     * operation at `usage` (the tenant's current usage, counted by the caller). The plan is org/client-level: the
     * tenant's own statement refines it once the ledger has issued one, and otherwise the client/org plan governs — so a
     * just-born tenant (no statement of its own yet) is judged against the org plan, not refused `not-in-plan` for a
     * per-tenant statement it does not have. A client plan that carries no such budget still refuses by default. Run
     * inside the tenant's lock.
     */
    protected async RequireTenantEntitled(customer: CentralLoginSubject, clientId: string, tenantId: string, operation: EntitledOperation, usage: number): Promise<EntitlementStatement>
    {
        const client = await this.RequireAdmin(customer, clientId)
        this.TenantOf(clientId, tenantId)
        if (client.State === EntitlementState.Suspended)
        {
            throw new CustomerApiError(CustomerErrorCode.NotEntitled, CustomerErrorCodes.ReasonOf(EntitlementDecision.Suspended))
        }
        const tenant = await this.parts.Statements.CurrentTenant(tenantId)
        const statement = tenant ?? client
        const decision = statement.Entitlement.Decide(operation, usage)
        if (decision !== EntitlementDecision.Allowed)
        {
            throw new CustomerApiError(CustomerErrorCode.NotEntitled, CustomerErrorCodes.ReasonOf(decision))
        }
        return statement
    }

    /** A label is a single DNS label that leaves room for its sign-in name (`<label>-idp`). */
    private LabelUsable(label: string): boolean
    {
        return RelayedLabels.Accepts(label)
    }

    /** Whether a hive or placement holds the label's console or sign-in name, or an outstanding relayed enrolment code was issued for it. */
    private LabelHeld(label: string): boolean
    {
        const names = HiveNames.OfHost(ConsoleAddress.SubdomainOf(label))
        const promised = this.parts.Codes.OutstandingLabels(this.Now()).some(held => HiveNames.OfHost(ConsoleAddress.SubdomainOf(held)).some(name => names.includes(name)))
        return promised || this.parts.Names.Collides(names)
    }

    /** A relayed pick belongs to an Enrolled or Delegated hive only. */
    private static RequireOwnDomain(request: StartEnrolmentRequest): void
    {
        if (request.ConsoleAddress !== ConsoleAddressChoice.OwnDomain)
        {
            throw new CustomerApiError(CustomerErrorCode.InvalidRequest)
        }
    }

    private RelayedInstallCommandFor(tenantId: string, level: HiveLevel.Enrolled | HiveLevel.Delegated, label: string | null): string
    {
        if (label === null || !this.LabelUsable(label))
        {
            throw new CustomerApiError(CustomerErrorCode.InvalidRequest)
        }
        if (this.LabelHeld(label))
        {
            throw new CustomerApiError(CustomerErrorCode.LabelTaken)
        }
        const release = this.parts.Releases.InstallReleaseFor(tenantId)
        if (release === undefined)
        {
            throw new CustomerApiError(CustomerErrorCode.Unavailable)
        }
        try
        {
            return EngineInstallCommand.Relayed(level, release, tenantId, label)
        }
        catch (err)
        {
            throw PlatformCustomerApiService.Refusal(err)
        }
    }

    private InstallCommandFor(tenantId: string, level: HiveLevel): string
    {
        const release = this.parts.Releases.InstallReleaseFor(tenantId)
        if (release === undefined)
        {
            throw new CustomerApiError(CustomerErrorCode.Unavailable)
        }
        try
        {
            return EngineInstallCommand.For(level, release, tenantId)
        }
        catch (err)
        {
            throw PlatformCustomerApiService.Refusal(err)
        }
    }

    /** The client's lock section; a section that could not start in time is `unavailable`. */
    private async Locked<T>(clientId: string, work: () => Promise<T>): Promise<T>
    {
        try
        {
            return await this.parts.Lock.Run(clientId, work)
        }
        catch (err)
        {
            throw PlatformCustomerApiService.Refusal(err)
        }
    }

    private Now(): Date
    {
        return this.parts.Now?.() ?? new Date()
    }

    /** The client's tenant; one that does not exist or belongs to another client is `unknown-tenant` alike. */
    protected TenantOf(clientId: string, tenantId: string): TenantRecord
    {
        const tenant = this.parts.Directory.GetTenant(tenantId)
        if (tenant === undefined || tenant.clientId !== clientId)
        {
            throw new CustomerApiError(CustomerErrorCode.UnknownTenant)
        }
        return tenant
    }

    private static TenantViewOf(tenant: TenantRecord): TenantView
    {
        return new TenantView(tenant.id, tenant.clientId, tenant.displayName, new Date(tenant.createdAt))
    }

    /** The customer API's refusal for a directory or domain error; anything else passes through (a 500). */
    protected static Refusal(err: unknown): unknown
    {
        if (err instanceof CustomerApiError)
        {
            return err
        }
        if (err instanceof RecordExistsError)
        {
            return new CustomerApiError(CustomerErrorCode.TenantTaken)
        }
        if (err instanceof InvalidRecordIdError || err instanceof EmailDomainsNotEditableError || err instanceof DomainNotClaimedError || err instanceof InvalidInstallTenantError || err instanceof InvalidInstallLabelError)
        {
            return new CustomerApiError(CustomerErrorCode.InvalidRequest)
        }
        if (err instanceof InvalidEmailDomainError)
        {
            return new CustomerApiError(CustomerErrorCode.InvalidDomain)
        }
        if (err instanceof DomainTakenError)
        {
            return new CustomerApiError(CustomerErrorCode.DomainTaken)
        }
        if (err instanceof UnknownTenantError)
        {
            return new CustomerApiError(CustomerErrorCode.UnknownTenant)
        }
        if (err instanceof DomainVerifyThrottledError)
        {
            return new CustomerApiError(CustomerErrorCode.RateLimited)
        }
        if (err instanceof UnknownClientError || err instanceof DomainVerificationUnavailableError || err instanceof InvalidInstallReleaseError || err instanceof ClientLockTimeoutError)
        {
            return new CustomerApiError(CustomerErrorCode.Unavailable)
        }
        return err
    }
}
