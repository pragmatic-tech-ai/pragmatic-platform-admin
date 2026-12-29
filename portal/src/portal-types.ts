// Environment kinds; values match the server wire strings in EnvironmentDto.type.
export enum EnvironmentType
{
    Development = 'development',
    Runtime = 'runtime'
}

export type EnvironmentDto =
{
    name: string
    template: string
    type: string
    environmentId: string
    hostPort: number
    status: string
    createdAt: string
    httpUrl: string
    wsUrl: string
}

// Whether a client may act, as its statement says (the entitlements contract's EntitlementState on the wire; the portal
// runs in the browser and takes no server package). Another value (a newer ledger) is shown as it is.
export enum ClientEntitlementState
{
    Active = 'active',
    Suspended = 'suspended',
}

// What the clients ledger's newest statement says of a client (never a price). A client has no plan in the
// two-scope model — it carries the account state and the client-wide `tenants` cap (its plan lives on each tenant).
export type ClientEntitlementDto =
{
    state: ClientEntitlementState | string
    limits: Record<string, number>
    version: number
    issuedAt: string
    admins: Array<{ issuer: string; subject: string; email: string }>
}

// What the ledger's newest tenant-scope statement says of a tenant: its plan, its own state and its
// `hives`/`verified-domains` budget (never a price). state reuses ClientEntitlementState's values (active/suspended).
export type TenantEntitlementDto =
{
    planId: string
    state: ClientEntitlementState | string
    limits: Record<string, number>
    version: number
    issuedAt: string
}

// A client as the console derives it from the ledger's statements: read-only for operators.
export type ClientDto =
{
    id: string
    displayName: string
    kind?: string
    createdAt: string
    entitlementVersion?: number
    entitlement?: ClientEntitlementDto
}

export type TenantDto =
{
    id: string
    clientId: string
    displayName: string
    createdAt?: string
    entitlement?: TenantEntitlementDto
}

// POST /api/tenants provisions the tenant's Owner and reveals its password exactly once in the response. There is no
// password when the tenant signs in through its own hive (the control plane runs no IdP for it).
export type TenantOwnerDto = { email: string; principalId: string; password?: string }
export type CreatedTenantDto = TenantDto & { owner: TenantOwnerDto }

// A reset tenant Owner password (the owner-password route's reply), shown once. sessionsRevoked is false, with a
// warning to show, when the password changed but the Owner's existing sessions could not be ended.
export type OwnerPasswordResetDto = { ownerEmail: string; ownerPassword: string; sessionsRevoked: boolean; warning?: string }

export type HiveClusterBackend = 'aks' | 'eks' | 'gke' | 'private' | 'local'
export type HiveProvisionMode = 'provision' | 'attach'

// Where the certificate of an Ingress the hive serves comes from; values match the server wire strings.
export enum IngressTlsSource
{
    ExistingSecret = 'existing-secret',
    CertManager = 'cert-manager',
    Development = 'development',
}

// Where a hive serves its tenant's console and how it is secured. No host: console-<tenantId>.<baseDomain>.
// ingressNamespace: the ingress controller's namespace, the only one the console's NetworkPolicy admits (absent: ingress-nginx).
export type HiveConsoleSpecDto = { baseDomain: string; host?: string; tls: { source: IngressTlsSource; secretName?: string; clusterIssuer?: string }; ingressNamespace?: string }

export type HiveDto =
{
    id: string
    tenantId: string
    displayName: string
    cluster: { backend: HiveClusterBackend; mode: HiveProvisionMode; configRef?: string }
    registry: { mode: HiveProvisionMode; endpoint?: string; credentialRef?: string }
    trustRootRef?: string
    // Set once the operator chose to run the tenant console in this hive.
    console?: HiveConsoleSpecDto
    // The management level (absent on a record from before levels: Hosted).
    level?: HiveLevelDto
    // Set on a hive that enrolled itself by its key (C3.3): the key's public half and id, never a secret.
    publicKey?: string
    keyId?: string
    engineVersion?: string
    consoleAddress?: { Option: string; Host: string; IngressAddress: string | null }
    enrolledAt?: string
    // Set once the operator stopped the hive's image pulls (C3.5).
    registryRevoked?: boolean
}

export type HiveLevelDto = 'standalone' | 'enrolled' | 'delegated' | 'hosted'

export type GraphDto =
{
    name: string
    description: string
    packageCount: number
    createdAt: string
}

export type PromotionResultDto =
{
    graphName: string
    packageCount: number
    targetEnv: string
}

export type GraphLoadedDto =
{
    name: string
    packages: { id: string; version: string }[]
    promotedAt: string
}

// What a failed provision undid and what it left behind, carried as `rollback` on the error reply.
export type ProvisionRollbackDto = { rolledBack: string[]; residue: string[] }

export type GatingDto = { tenantId: string; version: string; gatedAt: string }
export type SelectionDto = { hiveId: string; targetVersion: string; selectedAt: string }
export type OperatorSummaryDto = { email: string; role: string; disabled?: boolean }
// An operator who signed in through the Pragmatic staff realm (GET /api/operators/staff); never a password or token.
export type StaffOperatorDto = { principal: string; email: string; method: string; role: string; firstSignInAt: string; lastSignInAt: string; disabled: boolean }
export type ManifestDto = { id: string; image: string; notes?: string; publishedAt: string; withdrawn?: boolean; channel?: 'stable' | 'early'; digest?: string; signed?: boolean; withdrawal?: { reason: string; actor: string; at: string }; release?: ManifestReleaseDto }

// The outcome of verifying a registry release on import; values match the server wire strings.
export enum ReleaseVerification
{
    Verified = 'verified',
    Rejected = 'rejected',
}

// The applications a release ships, one image each; values match the server's image names (ReleaseApps.All order).
export enum ReleaseApp
{
    PlatformAdmin = 'pragmatic-platform-admin',
    PlatformEdge = 'pragmatic-platform-edge',
    EnvServer = 'pragmatic-env-server',
    EnvGateway = 'pragmatic-env-gateway',
    HiveAgent = 'pragmatic-hive-agent',
    TenantAdmin = 'pragmatic-tenant-admin',
    TenantIdp = 'pragmatic-tenant-idp',
    UiUnpack = 'pragmatic-ui-unpack',
    Postgres = 'pragmatic-postgres',
    HostAgent = 'pragmatic-host-agent',
}

// Provenance of a version imported from the release registry (mirrors the server's ManifestRelease); absent on
// locally published manifests. A Rejected one carries only its reason.
export type ManifestReleaseDto = {
    state: ReleaseVerification
    serverCommit?: string
    siblingCommits?: Record<string, string>
    builtAt?: string
    signingKeyId?: string
    // Releases published before pragmatic-postgres carry no image for it.
    images?: Partial<Record<ReleaseApp, { repository: string; digest: string }>>
    rejectedReason?: string
}

// POST /api/releases/refresh's reply: the versions imported and rejected, how many were already known, and the
// registry versions hidden by a local manifest with the same id.
export type ReleaseRefreshDto = { imported: string[]; rejected: string[]; unchanged: number; shadowed: string[] }
export type EnvRolloutDto = { environmentName: string; runningImage?: string; obsolete: boolean; ready: boolean }
export type HiveRolloutDto = { hiveId: string; targetVersion?: string; environments: EnvRolloutDto[] }

export type FleetEnvDto = { name: string; ready: boolean; image?: string; detail: string }

export type FleetHiveDto = {
    id: string
    displayName: string
    tenant: { id: string; displayName: string } | null
    client: { id: string; displayName: string } | null
    clusterBackend: string
    clusterMode: string
    lastSeen: string | null
    environments: FleetEnvDto[]
}

// A record that already exists, used as is by the provision.
export type ExistingRecordRefDto = { existing: true; id: string }

// The client is an existing record (the clients ledger owns clients); the tenant is new or existing; the hive is always new.
export type ProvisionInputDto =
{
    client: ExistingRecordRefDto
    tenant: { id: string; displayName: string; ownerEmail: string } | ExistingRecordRefDto
    hive: { id: string; displayName: string; cluster: HiveDto['cluster']; registry: HiveDto['registry']; trustRootRef?: string }
}

// The Owner's email and password come back only when a new tenant was created.
export type ProvisionSecretsDto = { ownerEmail?: string; ownerPassword?: string; agentToken: string }

export type ProvisionResultDto = { client: ClientDto; tenant: TenantDto; hive: HiveDto; secrets: ProvisionSecretsDto }

export type PolicyDto = { tenantId: string; hiveId?: string; channels?: ('stable' | 'early')[]; minVersion?: string; hold?: { reason: string; actor: string; at: string } }

// note: what the operation kept or skipped, when it says (e.g. a hive delete's retained objects).
// A hosting machine's resources, in whole units (the host agent's report).
export type HostResourcesDto = { CpuMillicores: number; MemoryMiB: number; StorageGiB: number }
// One hosted placement on a host, as GET /api/hosts lists it.
export type HostPlacementDto = {
    id: string; tenantId: string; state: string; label: string | null; hiveHostName: string | null; hiveId: string | null
    engineVersion: string | null; placedEngineVersion: string | null; failure: string | null; credentialRotation: number | null
}
// An enrolled host agent (GET /api/hosts): capacity, free slots, its last report and the placements on it.
export type HostDto = {
    id: string; machine: string; clusterKind: string; meshAddress: string; agentVersion: string; keyId: string; enrolledAt: string; enrolledBy: string
    fresh: boolean; health: string | null; lastReportAt: string | null; capacity: HostResourcesDto | null; allocatable: HostResourcesDto | null
    hiveSlots: number | null; freeSlots: number; placements: HostPlacementDto[]
}
// A host enrolment code, answered once by POST /api/hosts/enrolment-code.
export type HostCodeDto = { code: string; expiresAt: string }
export type ActivityDto = { id: string; actor: string; method: string; path: string; status: number; at: string; note?: string }
export type ObservationDto = { id: string; hiveId: string; environments: { environmentName: string; ready: boolean; runningImage?: string; detail: string }[]; reportedAt: string }
export type LedgerDto = { id: string; tenantId?: string; hiveId?: string; version: string; action: string; at: string }

// A hive agent's install bundle: the agent's Kubernetes objects (a v1 List, JSON) and where its token Secret goes. Never the token.
export type HiveBootstrapDto =
{
    hiveId: string
    fileName: string
    manifest: string
    namespace: string
    agentName: string
    // Selects the hive's deployments that read the token Secret (restart them after a reissue).
    hiveSelector: string
    tokenSecretName: string
    tokenSecretKey: string
    channelUrl: string
    // True when the control plane installs the agent itself (a Local hive): the automatic path is offered first.
    autoInstall: boolean
}

// Where an automatic agent install stands; values match the server wire strings.
export enum AgentInstallState
{
    Installing = 'installing',
    Connected = 'connected',
    Failed = 'failed',
}

// The automatic install's steps, in order; values match the server wire strings.
export enum AgentInstallStep
{
    PreparingCluster = 'preparing-cluster',
    ApplyingAgent = 'applying-agent',
    StoringToken = 'storing-token',
    RestartingAgent = 'restarting-agent',
    WaitingForCheckIn = 'waiting-for-check-in',
}

// An automatic agent install's status (the agent-install route's reply). Never carries the agent token.
export type AgentInstallStatusDto =
{
    state: AgentInstallState
    step: AgentInstallStep
    startedAt: string
    finishedAt?: string
    error?: string
}

// Where an in-hive console install stands; values match the server wire strings. Deployed: the console is running,
// its first report is still to come. Reported: the running console has reported to the control plane.
export enum ConsoleInstallState
{
    Installing = 'installing',
    Deployed = 'deployed',
    Failed = 'failed',
    Reported = 'reported',
}

// The console install's steps, in order; values match the server wire strings.
export enum ConsoleInstallStep
{
    CheckingAgent = 'checking-agent',
    RotatingIdpCa = 'rotating-idp-ca',
    PreparingCertificates = 'preparing-certificates',
    ReadingReleaseDescriptors = 'reading-release-descriptors',
    ApplyingConsole = 'applying-console',
    StoringSecrets = 'storing-secrets',
    WaitingForRollout = 'waiting-for-rollout',
    PreparingConfiguration = 'preparing-configuration',
    RollingOutAgent = 'rolling-out-agent',
    RollingOutIdp = 'rolling-out-idp',
    SeedingOwner = 'seeding-owner',
}

// A console install's status (the console-install route's reply). Never carries a secret; devCaFile is the
// development CA certificate's path on the control plane's machine (development TLS only). reportedAt and stale
// (Reported only): when the console last reported, and whether that was more than a day ago.
export type ConsoleInstallStatusDto =
{
    state: ConsoleInstallState
    step: ConsoleInstallStep
    startedAt: string
    finishedAt?: string
    error?: string
    consoleUrl?: string
    devCaFile?: string
    reportedAt?: string
    stale?: boolean
}

// Where a tenant's email domains come from: its platform record (control-plane tenant) or its in-hive console's
// report; values match the server wire strings.
export enum EmailDomainSource
{
    Tenant = 'tenant',
    Console = 'console',
}

// Where a claimed email domain stands with the platform; values match the server wire strings.
export enum DomainApprovalState
{
    Approved = 'approved',
    Verified = 'verified',
    VerifiedContested = 'verified-contested',
    Revoked = 'revoked',
    Pending = 'pending',
}

// One domain of a tenant as the operator reviews it: whether an operator approved it, whether the tenant still claims it
// (false: an approved domain its console or record no longer lists, kept so it can be revoked), which other tenants
// claim it too, and where it stands (state). verified: its DNS TXT record was last seen; lastCheckedAt: when it was last
// looked up. recordName / recordValue: the TXT record the tenant publishes to prove it controls the domain (the token in
// it is public by design).
export type EmailDomainApprovalDto =
{
    domain: string
    approved: boolean
    claimed: boolean
    sharedWith: string[]
    state: DomainApprovalState
    verified: boolean
    lastCheckedAt?: string
    recordName?: string
    recordValue?: string
}

// A tenant's email domains as the operator sees them (the email-domains route's reply). editable: false for an
// in-hive tenant, whose Owner sets them in its console. sharedWith: sorted ids of the other tenants claiming any of
// these domains. approvals: every tenant, one entry per claimed domain in domains order, then each approved domain no
// longer claimed; a domain takes effect in sign-in discovery while it is claimed and either operator-approved or
// verified by its DNS TXT record with no other tenant claiming it (an operator's revoke beats a verification).
export type TenantEmailDomainsDto =
{
    tenantId: string
    domains: string[]
    source: EmailDomainSource
    editable: boolean
    reportedAt?: string
    sharedWith: string[]
    approvals: EmailDomainApprovalDto[]
}

// A fresh Owner password in the hive's in-hive identity provider, shown once.
export type InHiveOwnerPasswordDto = { ownerEmail: string; ownerPassword: string }

// A hive delete's reply: what was deliberately kept in the cluster (the tenant-admin data volume and its seed
// Secret), and what a delete anyway may have left behind.
export type HiveDeleteOutcomeDto = { ok: boolean; retained: string[]; notice?: string }

// A console removal's reply: the updated hive and what stays in the cluster (the console's and its identity provider's
// data and Secrets, and the environment namespaces the console created, which keep running). notice: the removal
// succeeded but what it kept could not be listed (retained is then empty).
export type ConsoleRemovalDto = { hive: HiveDto; retained: string[]; notice?: string }

// A freshly minted one-time agent token (the rollout-registration route's reply).
export type RolloutRegistrationDto = { token: string }

// One intent of a hive managed by pulls (C3.4), as GET /api/hives/ID/intents lists it: never its envelope.
export type IntentDto = {
    id: string
    sequence: number
    level: string
    action: Record<string, unknown>
    issuedAt: string
    expiresAt: string
    expired: boolean
    progress: string | null
    failure: string | null
    decision: { decision: string; realm: string; subject: string; decidedAt: string } | null
    supersededBy: string | null
    reissues: string | null
    publishedBy: string
}

// --- Automation (Lane C2): the AutomationEndpoint surface --------------------------------------------------------------

// One catalogued action with the caller's effective level, from GET /api/automation/actions. `ceiling` is the code-level
// wall; `level` is what the caller gets now (the policy's setting for the service principal, or `*` for a human).
export type AutomationActionDto = {
    action: string
    method: string
    pattern: string
    ceiling: string
    level: string
}

// GET /api/automation/actions: the catalogue, wrapped.
export type AutomationActionsDto = {
    actions: AutomationActionDto[]
}

// One per-action, per-principal automation setting (always <= the action's ceiling). `principal` is `*` or a client id.
export type AutomationSettingDto = {
    action: string
    principal: string
    level: string
}

// The runtime automation policy document, as GET /api/automation/policy returns it and PUT accepts it (C1's schema 1).
// An empty settings list means every action runs at its ceiling; `enabled: false` is the kill switch. The audit fields
// are always present: null until the policy is first changed. The console's parser is strict, so a PUT must carry them
// too (null is fine: the console stamps who and when itself).
export type AutomationPolicyDto = {
    schema: number
    enabled: boolean
    settings: AutomationSettingDto[]
    ticketLifetimeMs: number
    pendingLifetimeMs: number
    updatedBy: string | null
    updatedAt: string | null
}

// GET /api/automation/approvals[?status=]: the queue, wrapped.
export type ApprovalsDto = {
    approvals: ApprovalDto[]
}

// One approval of the Supervised queue, as GET /api/automation/approvals[/:id] returns it (preview already redacted
// server-side). `status` is the derived status (pending | approved | refused | used | expired).
export type ApprovalDto = {
    id: string
    status: string
    action: string
    method: string
    path: string
    preview: string
    submittedAt: string
    expiresAt: string
    resolvedBy?: string
    resolvedAt?: string
    reason?: string
    ticketExpiresAt?: string
    // The approval's console link (<publicUrl>/?approval=<id>), when the console names its public URL.
    link?: string
}

// The derived statuses a group approval shows (the single-approval statuses; Pending is the only one that awaits a decision).
export enum GroupApprovalStatus {
    Pending = 'pending',
}

// GET /api/automation/groups[?status=]: the group approvals, wrapped.
export type GroupApprovalsDto = {
    groups: GroupApprovalDto[]
}

// One action of a group approval, in its frozen order (the server's GroupApproval.ToView item: no query, body or digest).
export type GroupApprovalItemDto = {
    console: string
    action: string
    method: string
    path: string
    // Secret-free preview of the request.
    preview: string
}

// One group approval, as GET /api/automation/groups[/:id] and the approve / refuse routes return it. `status` is the
// derived status (pending | approved | refused | used | expired); `count` is items.length.
export type GroupApprovalDto = {
    id: string
    status: string
    count: number
    items: GroupApprovalItemDto[]
    submittedAt: string
    expiresAt: string
    resolvedBy?: string
    resolvedAt?: string
    reason?: string
    ticketExpiresAt?: string
    link?: string
}

// --- Hive template library (templatized hives) ---

/** Where a template or source sits: the shipped global source, the org's local catalog, an admin-configured source, or a shipped predefined source (e.g. the Docker Hub image catalog). */
export type TemplateSourceScope = 'global' | 'org-catalog' | 'configured' | 'predefined'

/** The kind of a template source: an OCI registry carrying template charts, or an image catalog (Docker Hub). */
export type TemplateSourceKind = 'oci' | 'docker-hub'

/** A template's default governance tier (folded with the target's object tags when an instance is deployed). */
export type GovernanceTier = 'autonomous' | 'supervised'

/** The type of a template parameter an instance fills. */
export type TemplateParameterKind = 'string' | 'number' | 'boolean' | 'enum'

/** One component of a template's payload (a chart, pinned by digest). A multi-component template has several. */
export interface TemplateComponentDto
{
    name: string
    chart: string
    digest?: string
}

/** One typed parameter an instance fills at deploy time. */
export interface TemplateParameterDto
{
    name: string
    type: TemplateParameterKind
    required: boolean
    default?: string
    values?: string[]
    help?: string
}

/** A template's placement needs. */
export interface TemplatePlacementDto
{
    slots: number
    cpu?: string
    memory?: string
    singleton: boolean
}

/** A template as the catalog answers it: its manifest plus which source it came from and whether it is editable. */
export interface TemplateDto
{
    id: string
    version: string
    displayName: string
    description?: string
    payload: { kind: 'helm'; components: TemplateComponentDto[] }
    parameters: TemplateParameterDto[]
    placement: TemplatePlacementDto
    capabilities: TemplateCapability[]
    governance: { defaultTier: GovernanceTier }
    updatedAt: string
    sourceId: string
    scope: TemplateSourceScope
    readOnly: boolean
}

/** A platform capability a template opts into. */
export type TemplateCapability = 'identity' | 'ingress' | 'graph' | 'persistence' | 'egress'

/** A template source as the catalog answers it. */
export interface TemplateSourceDto
{
    id: string
    displayName: string
    kind: TemplateSourceKind
    endpoint: string
    credentialRef?: string
    enabled: boolean
    scope: TemplateSourceScope
    builtIn: boolean
    templateCount: number
}

/** The body of a publish-template request (POST /api/templates). */
export interface PublishTemplateInput
{
    id: string
    version: string
    displayName: string
    description?: string
    payload: { kind: 'helm'; components: TemplateComponentDto[] }
    parameters: TemplateParameterDto[]
    placement: TemplatePlacementDto
    capabilities: TemplateCapability[]
    governance: { defaultTier: GovernanceTier }
}

/** The body of an add-source request (POST /api/template-sources). */
export interface AddTemplateSourceInput
{
    id: string
    displayName: string
    endpoint: string
    credentialRef?: string
    enabled?: boolean
}
