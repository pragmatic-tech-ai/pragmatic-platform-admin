import type { ISqlSession } from '@pragmatic-tech-ai/todl'
import { PgSession, SqlOidcFlowStateStore, SqlSecretKeyRing, SqlSecretStore } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { PostgresPoolFactory } from '@pragmatic-tech-ai/pragmatic-realm-custom'
import { SqlApprovalRepository, SqlAuditRepository, SqlAutomationPolicyRepository, SqlSessionRepository, SqlThrottleRepository, SqlTicketRepository } from '@pragmatic-tech-ai/pragmatic-app-host'
import { SqlRecordMap } from './tenant-plane/index.js'
import { SqlSignatureStore } from './sql-signature-store.js'
import type { OperatorSessionRepositories } from './operator-sessions.js'

/** The record registries of the platform admin console, each one `records_<name>` table of its database. */
export enum PlatformAdminRegistry
{
    Clients = 'clients',
    Tenants = 'tenants',
    Hives = 'hives',
    Environments = 'environments',
    Idps = 'idps',
    Manifests = 'manifests',
    Gating = 'gating',
    Selections = 'selections',
    HiveObservations = 'hive_observations',
    RolloutRegistrations = 'rollout_registrations',
    ReleasePolicies = 'release_policies',
    AdoptionLedger = 'adoption_ledger',
    DesktopAudit = 'desktop_audit',
    GraphAudit = 'graph_audit',
    TenantAdminClients = 'tenant_admin_clients',
    TenantAccounts = 'tenant_accounts',
    ConsoleAdverts = 'console_adverts',
    ConsoleDomainApprovals = 'console_domain_approvals',
    SealedSecrets = 'sealed_secrets',
    Signatures = 'signatures',
    /** The operators who signed in through the realm (OperatorDirectory): never imported, the JSON data root had none. */
    OperatorDirectory = 'operator_directory',
    EnrolmentCodes = 'enrolment_codes',
    Placements = 'placements',
    /** The enrolled host agents (C5.1). */
    Hosts = 'hosts',
    /** The per-host queues of signed placement requests (C5.1). */
    PlacementQueue = 'placement_queue',
    /** Each hive's signed intents (C3.4: IntentStore). */
    HiveIntents = 'hive_intents',
    /** The frontdoor control-plane's signed self-upgrade/rollback intents (ControlPlaneIntentStore). */
    ControlPlaneIntents = 'control_plane_intents',
    /** Each Hosted hive's newest signed service-account key set, under its label (workload identity). */
    ServiceAccountIssuers = 'service_account_issuers',
    /** The ledger's entitlement statements: SqlEntitlementSink's own rows (an EntitlementRecord per client, written
     *  version-conditionally through SqlRecordStore, not the record-map row form); listed here so the importer refuses a
     *  database that already holds statements. This is the client-scope store (keyed by client id: account state and
     *  the `tenants` cap). */
    Entitlements = 'entitlements',
    /** The ledger's tenant-scope entitlement statements: SqlEntitlementSink's tenant store (an EntitlementRecord per
     *  tenant, keyed by tenant id: the tenant's plan, state and `hives`/`verified-domains` budget), written the same
     *  version-conditional way as the client-scope store. */
    TenantEntitlements = 'tenant_entitlements',
    /** The org's local catalog of authored hive templates (HiveTemplateCatalog). */
    HiveTemplates = 'hive_templates',
    /** The org's admin-configured template sources (TemplateSourceRegistry). */
    TemplateSources = 'template_sources',
}

/** The database URL setting is missing or blank (the console stores everything in its own Postgres). */
export class PlatformAdminDatabaseMissingError extends Error
{
    private static readonly ErrorName = 'PlatformAdminDatabaseMissingError'
    private static readonly Text = 'PRAGMATIC_ADMIN_DATABASE_URL_FILE must name the file holding the platform admin console database URL'

    public constructor()
    {
        super(PlatformAdminDatabaseMissingError.Text)
        this.name = PlatformAdminDatabaseMissingError.ErrorName
    }
}

/**
 * The platform admin console's own Postgres database (A5): one URL, read from the secret file PRAGMATIC_ADMIN_DATABASE_URL_FILE,
 * and every store over it: a record map per registry, the signature store, the operator session repositories (sessions,
 * WebSocket tickets, throttles; shared with the co-hosted tenant plane, whose gate refuses operator sessions and the
 * operator gate tenant ones), the operator audit trail, the operator identity stores, and the co-hosted tenant plane's
 * OIDC flow state and sealed client secrets. Opening a store runs its migrations. The edge never opens it.
 */
export class PlatformAdminDatabase
{
    public static readonly UrlFileEnvVar = 'PRAGMATIC_ADMIN_DATABASE_URL_FILE'
    private static readonly ApplicationName = 'pragmatic-platform-admin'
    /** Bounds any single admin query (server- and client-side): a stalled or silently-dropped Postgres connection fails
     *  fast with a real error instead of hanging until the caller's ~300s timeout (which is what silently burned tenant
     *  creates). Generous — well above any admin query or boot migration at this scale, well under the edge/client
     *  deadline. */
    private static readonly StatementTimeoutMs = 30000
    /** Bounds establishing a new connection to Postgres. */
    private static readonly ConnectionTimeoutMs = 10000
    /** First TCP keepalive probe delay, so a dropped connection is detected rather than reused for a hanging query. */
    private static readonly KeepAliveInitialDelayMs = 10000
    /** The sealed-secret scope of the co-hosted tenant plane (the operator identity seals under `control-plane`). */
    public static readonly TenantPlaneSecretScope = 'tenant-admin'
    private static readonly SecretKeyId = 'master'

    private constructor(public readonly Session: ISqlSession, private readonly owned: PgSession | undefined)
    {
    }

    /** Opens the database the environment names (the URL file is read here; its content is never logged). */
    public static async Open(env: NodeJS.ProcessEnv): Promise<PlatformAdminDatabase>
    {
        const urlFile = env[PlatformAdminDatabase.UrlFileEnvVar]?.trim() ?? ''
        if (urlFile === '')
        {
            throw new PlatformAdminDatabaseMissingError()
        }
        const pool = await new PostgresPoolFactory({
            UrlFile: urlFile,
            ApplicationName: PlatformAdminDatabase.ApplicationName,
            StatementTimeoutMs: PlatformAdminDatabase.StatementTimeoutMs,
            ConnectionTimeoutMs: PlatformAdminDatabase.ConnectionTimeoutMs,
            KeepAlive: true,
            KeepAliveInitialDelayMs: PlatformAdminDatabase.KeepAliveInitialDelayMs,
        }).Create()
        const session = new PgSession(pool)
        return new PlatformAdminDatabase(session, session)
    }

    /** Over a session the caller owns (tests, the importer's target). */
    public static Over(session: ISqlSession): PlatformAdminDatabase
    {
        return new PlatformAdminDatabase(session, undefined)
    }

    public Map<T>(registry: PlatformAdminRegistry): Promise<SqlRecordMap<T>>
    {
        return SqlRecordMap.Open<T>(this.Session, registry)
    }

    public Signatures(): Promise<SqlSignatureStore>
    {
        return SqlSignatureStore.Open(this.Session)
    }

    public async SessionRepositories(): Promise<OperatorSessionRepositories>
    {
        return {
            Sessions: await SqlSessionRepository.Open(this.Session),
            Tickets: await SqlTicketRepository.Open(this.Session),
            Throttles: await SqlThrottleRepository.Open(this.Session),
        }
    }

    /** The pending OIDC sign-ins of the co-hosted tenant plane (state, nonce, PKCE verifier). */
    public FlowStates(): Promise<SqlOidcFlowStateStore>
    {
        return SqlOidcFlowStateStore.Open(this.Session)
    }

    /** The co-hosted tenant plane's sealed secrets (its OIDC client secrets; scope `tenant-admin`, under the master key). */
    public TenantPlaneSecrets(masterKey: Buffer): Promise<SqlSecretStore>
    {
        return SqlSecretStore.Open(this.Session, SqlSecretKeyRing.Single(PlatformAdminDatabase.SecretKeyId, masterKey), PlatformAdminDatabase.TenantPlaneSecretScope)
    }

    /** The operator audit trail (the activity log). */
    public Audit(): Promise<SqlAuditRepository>
    {
        return SqlAuditRepository.Open(this.Session)
    }

    /** The console's runtime automation policy (kill switch + settings ≤ ceiling), one row; opening runs its migration. */
    public AutomationPolicies(): Promise<SqlAutomationPolicyRepository>
    {
        return SqlAutomationPolicyRepository.Open(this.Session)
    }

    /** The console's approval queue (the Supervised 202 → human resolve → agent redeem lifecycle); opening runs its migration. */
    public Approvals(): Promise<SqlApprovalRepository>
    {
        return SqlApprovalRepository.Open(this.Session)
    }

    /** Ends the pool when this database opened it. */
    public async Close(): Promise<void>
    {
        await this.owned?.Dispose()
    }
}
