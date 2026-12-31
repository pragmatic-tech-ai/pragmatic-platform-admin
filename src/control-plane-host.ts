import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { WebSocket } from 'ws'
import {
    AppHost,
    AppHostConfig,
    AuditTrail,
    AutomationCeiling,
    AutomationEndpoint,
    type AutomationGate,
    type ActionProbe,
    type ActionVariant,
    CacheControl,
    CatalogueConsole,
    ClaimsAuthorizer,
    HttpMethod,
    JsonApi,
    ObjectImpact,
    ObjectKind,
    ObjectTag,
    ObjectTags,
    type ObjectTagGovernance,
    MuralBundle,
    PasswordLoginEndpoint,
    RateLimiter,
    RouteAuth,
    RouteTable,
    SessionStore,
    WsTicketEndpoint,
    type IAuditRepository,
    type RequestContext,
    type SocketContext,
} from '@pragmatic-tech-ai/pragmatic-app-host'
import { EnvironmentDtoMapper, type EnvironmentDto, type IIdpService, TenantEmailDomainsLimits, HiveBackend, InfraMode, type ClusterSpec, type HiveRecord, type RegistrySpec, type TenantRecord, type HiveRolloutStatus, type ManifestRecord, type IEnvironmentService, type IEnvironmentTagStore, type IGraphService, type ISealedSecrets, IdpAdminError, IdpAdminTransportError, type IdpRoleMapping, IdpRoleMemberKind } from './tenant-plane/index.js'
import type { HiveObservationRegistry } from './hive-observation-record.js'
import type { OwnerPasswordReset, TenantProvisioningService } from './tenant-provisioning-service.js'
import { OperatorRole, OperatorSelfLockoutError, type IOperatorIdentity, type OperatorPrincipal } from './operator-identity.js'
import { OperatorPasswordAuthenticator, OperatorRoleClaims, OperatorSessions, StaffSessionPolicy, type OperatorSessionGate } from './operator-sessions.js'
import type { OperatorServiceBearer } from './operator-service-bearer.js'
import type { OperatorOidcSignIn } from './operator-sign-in/operator-oidc-sign-in.js'
import type { OperatorDirectory } from './operator-sign-in/operator-directory.js'
import { type DesktopDiscoveryEndpoint, ReleaseRegistryUnavailableError } from '@pragmatic-tech-ai/pragmatic-platform-link'
import { Channel } from '@pragmatic-tech-ai/pragmatic-release-toolkit'
import { OperatorSocketRegistry } from './operator-socket-registry.js'
import type { HostRoutes } from './hosts/host-routes.js'
import type { OperatorIntentRoutes } from './intents/operator-intent-routes.js'
import { IntentRefusedError } from './intents/intent-publisher.js'
import type { RegistryOperatorRoutes } from './registry/registry-operator-routes.js'
import type { PlatformDirectory } from './platform-directory.js'
import { PlacementRegistry } from './placement/placement-registry.js'
import { PlacementState, type PlacementRecord } from './placement/placement-record.js'
import type { ConsoleAdvertRegistry } from './console-advert-registry.js'
import type { ConsoleDomainApprovals } from './console-domain-approvals.js'
import type { PlatformEmailDomains } from './platform-email-domains.js'
import { HiveConsoleSpecs } from './hive-console-spec.js'
import { ProvisioningOrchestrator, ProvisionFailedError } from './provisioning-orchestrator.js'
import { ReservedOperatorGroupError, type IParentIdpProvisioner, type ParentOperatorSeed } from './parent-idp-provisioner.js'
import { ParentTarget, ParentTargetPolicy, type ParentIdpTargets } from './parent-idp-target.js'
import { TenantIdpTargetReader, TenantIdpUnreachableError, TenantIdpCredentialUnreadableError } from './tenant-plane/tenant-idp-target-reader.js'
import { HiveNames } from './hive-names/hive-names.js'
import type { TenantRealmTargets, ITenantRealmClient } from './tenant-realm-target.js'
import type { PlatformDeploymentRegistry } from './platform-deployment-registry.js'
import { ReleaseRefresher } from './release/release-refresher.js'
import type { ReleaseRefreshResult } from './release/release-catalog.js'
import { ControlPlaneProblems } from './control-plane-problems.js'
import type { ILedgerTenants } from './customer/ledger-tenant-client.js'
import { ClientRecords, type ClientRecord } from './platform-records.js'
import { EntitledOperation } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { OperatorEntitlementGate, type ClientEntitlementSummary, type TenantEntitlementSummary } from './entitlements/operator-entitlement-gate.js'
import { GroupApprovalGate } from './automation/group-approval-gate.js'
import { GroupApprovalEndpoint } from './automation/group-approval-endpoint.js'
import { RouteGroupDispatcher } from './automation/route-group-dispatcher.js'
import { InMemoryGroupApprovalRepository, type IGroupApprovalRepository } from './automation/group-approval-repository.js'
import { ControlPlaneUpgrades } from './control-plane/control-plane-upgrades.js'
import type { IEdgeRelayDiagnosticsReader } from './edge-relay-diagnostics-client.js'
import { TemplateLibraryConflictError, TemplateCapability, GovernanceTier, TemplatePayloadKind, TemplateParameterType, TemplateSourceKind, type HiveTemplateLibrary, type HiveTemplateRecord, type TemplateComponent, type TemplateParameter, type TemplatePlacement, type TemplateSourceRecord } from './hive-template-library.js'
import { type ICapabilityReconcileStatusSource } from './capabilities/capability-reconcile-loop.js'
import { ControlPlaneUpgradeRefusedError, type ControlPlaneUpgradeIntent } from './control-plane/control-plane-upgrade-intent.js'

export type { EnvironmentDto }

/** Platform record DTOs mirror the stored records 1:1. */
/** A client as operators read it: the derived record and its statement's summary (absent until a statement arrives). */
export type ClientDto = ClientRecord & { entitlement?: ClientEntitlementSummary }
/** The tenant shape exposed over HTTP: public coordinates only. The record's internal IdP refs
 *  (idpBaseUrl, idpCaRef — a host filesystem path — and idpAdminTokenRef) are deliberately omitted. */
export type TenantDto =
{
    id: string
    clientId: string
    displayName: string
    createdAt: string
    ownerEmail?: string
    ownerPrincipalId?: string
    /** The tenant's automation tags (object-tag ceilings, B-tag-2); absent (or empty) when untagged (production). */
    tags?: ObjectTag[]
    /** The tenant's statement summary (its plan, state and budget); absent until a tenant-scope statement arrives. */
    entitlement?: TenantEntitlementSummary
}
export type HiveDto = HiveRecord

export type { HiveHealthDto } from './tenant-plane/index.js'

/** A published manifest as shown to the operator: version id, image reference, notes; no secrets. */
export type ManifestDto = ManifestRecord

/** A hive's rollout state: target version plus per-environment reported state; no secrets. */
export type HiveRolloutDto = HiveRolloutStatus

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

/** One activity-log entry as the portal reads it (an audit entry of the host's trail). */
export type ActivityDto = { id: string; actor: string; method: string; path: string; status: number; at: string; note?: string }

export type ChangedEvent = { type: string }

/**
 * A hive delete's outcome for the operator: what was deliberately kept, what could not be removed (environment namespaces whose
 * delete failed), and what a delete anyway may have left behind.
 */
type HiveDeleteOutcome = { retained: string[]; failed: string[]; notice?: string }

/** A platform record collection the generic record routes serve. */
enum PlatformResource
{
    Clients = 'clients',
    Tenants = 'tenants',
    Hives = 'hives',
}

/** A release-policy setting under /api/(tenants|hives)/:id/policy/. */
enum PolicySetting
{
    Channels = 'channels',
    MinVersion = 'min-version',
    Hold = 'hold',
}

/** An operator mutation under /api/operators/. */
enum OperatorMutation
{
    Role = 'role',
    PasswordReset = 'password-reset',
    Disabled = 'disabled',
    RevokeSessions = 'revoke-sessions',
}

/** A one-domain action under /api/tenants/:id/email-domains/. */
enum EmailDomainAction
{
    Approve = 'approve',
    Revoke = 'revoke',
    Verify = 'verify',
}

/**
 * What the platform admin console's host is composed of. Service, Graphs, Operator, Sessions, Directory, Deployments,
 * Provisioning and Observations are required; everything else is optional (an absent installer, catalogue or domain
 * service leaves its routes refusing or unmounted, as each route says).
 */
export interface ControlPlaneHostOptions
{
    Service: IEnvironmentService
    Graphs: IGraphService
    /** The operator portal bundle (MuralBundle); a folder without an index.html serves no UI (non-API paths are 404). */
    PortalRoot?: string
    Operator: IOperatorIdentity
    /** Sessions, the cookie, event-socket tickets and the sign-in throttle (Postgres in production). */
    Sessions: OperatorSessions
    Directory: PlatformDirectory
    Deployments: PlatformDeploymentRegistry
    Provisioning: TenantProvisioningService
    Observations: HiveObservationRegistry
    /** Behind a trusted reverse proxy: the last x-forwarded-for / x-forwarded-proto hop is honoured. */
    TrustedProxy?: boolean
    /** Host names besides the loopback names. */
    AllowedHosts?: readonly string[]
    /** The operator activity log; without it nothing is audited and /api/activity is empty. */
    Audit?: IAuditRepository
    /** Limits refused unauthenticated mutations per client address (default: the session layer's, 30 a minute). */
    DenialLimiter?: RateLimiter
    Sockets?: OperatorSocketRegistry<WebSocket>
    /** How often live event sockets are re-checked against their sessions. */
    RevalidateIntervalMs?: number
    Idp?: IIdpService
    /** Reads back a disposable tenant's IdP admin target + credential from its serving hive (platform.tenant-realm.read-target);
     *  undefined leaves that route returning 409 (no hosted orchestrator / parent-IdP zone configured). */
    TenantRealmTargets?: TenantIdpTargetReader
    /** Public desktop email discovery (POST /api/desktop/discover); undefined leaves the route unmounted. */
    Discovery?: DesktopDiscoveryEndpoint
    /** The console adverts in-hive consoles reported; forgotten with the console, the hive or the tenant. */
    Adverts?: ConsoleAdvertRegistry
    /** Email-domain standing per tenant; forgotten with the tenant only (it belongs to the tenant, not a hive). */
    Approvals?: ConsoleDomainApprovals
    /** Tenant email domains (/api/tenants/ID/email-domains); undefined leaves those routes unmounted. */
    EmailDomains?: PlatformEmailDomains
    /** Refreshes the release catalogue (POST /api/releases/refresh); undefined when no registry is configured (409). */
    Releases?: ReleaseRefresher
    /** Operator sign-in through the operators' realm (OIDC, /auth/oidc/*); undefined: those routes are 404 and only the
     *  break-glass password signs operators in. */
    OperatorSignIn?: OperatorOidcSignIn
    /** The operators who signed in through the realm (the operators view; disabling one ends their sessions). Required
     *  with OperatorSignIn; without it staff sessions never authenticate and the staff roster is empty. */
    StaffOperators?: OperatorDirectory
    /** The clients' entitlement statements and the decision an operator's tenant or hive create passes (shared with the
     *  customer API); without it every such create is refused `not-entitled` (deny by default) and clients show none. */
    Entitlements?: OperatorEntitlementGate
    /** The hosted-hive placements registry (shared with the customer API and the host exchange). With it, an operator or
     *  governed automation can request a hosted hive for a tenant (POST /api/tenants/ID/placement), the counterpart of the
     *  customer enrolment flow's StartEnrolment(Hosted). Without it that route is unmounted and only the customer flow
     *  requests placements. */
    Placements?: PlacementRegistry
    /** The hosts' operator routes (C5.1: issue a host code, list hosts); absent, the routes are absent. */
    Hosts?: HostRoutes
    /** The intents of hives managed by pulls (C3.4: list, publish, reissue, release selection); undefined leaves them unmounted. */
    Intents?: OperatorIntentRoutes
    /** The operator's revoke and restore of a hive's image pulls (C3.5). */
    Registry?: RegistryOperatorRoutes
    /** Accepts a realm-issued service access token on the `authorization: Bearer` header as an audited automation
     *  session (`agent:<id>`). Undefined: the console takes no service bearer and behaves exactly as before (only the
     *  cookie signs principals in); the automation-ceiling wall governs service principals only, so it is inert then. */
    ServiceBearer?: OperatorServiceBearer
    /** The Lane C1 automation gate (built from the console's policy + approval stores). When set, the gate governs every
     *  service-principal request on a catalogued route (run / refuse-and-point / queue / redeem) and the AutomationEndpoint
     *  (the catalogue, the runtime policy + kill switch, the approval queue) mounts under /api/automation. In production the
     *  server always wires it; it is optional here only so existing unit tests construct the host unchanged. It never touches
     *  a human session. */
    Automation?: AutomationGate
    /** Storage for group approvals (one human approval over a frozen, ordered set of catalogued actions). Used only when
     *  Automation is set; defaults to an in-memory store so a single-process host and the tests work unchanged. Production
     *  supplies a persistent (SQL) store so a queued group survives a restart, exactly as the single-approval queue does. */
    GroupApprovals?: IGroupApprovalRepository
    /** The clients ledger's register-tenant link (shared with the customer API). When set, the operator reconcile route
     *  POST /api/tenants/:id/ledger-register is mounted, opening an existing tenant's commercial record in the ledger;
     *  undefined (no link configured), the route is absent, exactly as a created tenant is then left unregistered. */
    Ledger?: ILedgerTenants
    /** The parent-IdP provisioning seam (federated-parent IdP). When set, provisioning a new tenant ensures the org's parent
     *  realm and registers a broker client at the parent (the broker client rolled back on failure); undefined (the default,
     *  until the seam's infra is deployed), provisioning touches the parent IdP not at all and behaves exactly as before. */
    ParentIdp?: IParentIdpProvisioner
    /** The per-call parent-target seam: resolves an explicit parent target (admin URL, issuer base, CA, admin token) supplied
     *  with a governed request — `platform.provision.run`, `platform.org-operators.seed` and `.teardown` — to a provisioner
     *  used in place of ParentIdp for that one call. Accepted only for a temporary+teardown-tagged tenant and never for the
     *  production parent (ParentTargetPolicy). Undefined, a request carrying a target answers 409. */
    ParentTargets?: ParentIdpTargets
    /** The per-call tenant-realm admin seam (federated-login e2e, test login clients): resolves a per-call tenant IdP
     *  target (the tenant hive IdP's `/_admin` URL, realm admin token and CA, supplied by the on-hive harness) to a
     *  CA-pinned admin client, used to register / deregister a confidential OIDC login client in a tenant realm. With it,
     *  the tenant-realm login-client routes act; without it they answer 409 (the routes are always mounted, so the action
     *  catalogue is stable). The frontdoor holds no tenant realm admin token, so these actions always carry their target. */
    TenantRealms?: TenantRealmTargets
    /** The sealed secret store the parent-IdP seam keeps broker secrets in (T-B5); required alongside ParentIdp for a parent
     *  link to be persisted and delivered. Undefined with ParentIdp set means no link is persisted (the broker client is still
     *  registered and rolled back). */
    Credentials?: ISealedSecrets
    /** Reads and writes an environment's automation tags (object-tag ceilings, B-tag-2). With it, PUT
     *  /api/environments/:env/tags (platform.environment.set-tags) is mounted; without it that route is absent (tenant and
     *  hive tags are still served through the directory). The gate reads environment tags through its own object-tag
     *  source, independent of this. */
    EnvironmentTags?: IEnvironmentTagStore
    /** The frontdoor control-plane self-upgrade action (Option A, in-process half): validates and records a signed
     *  upgrade/rollback intent a host executor pulls. With it, POST /api/control-plane/components/:component/upgrade and
     *  .../rollback are mounted (both Supervised); without it those routes are absent. Gated off: with no executor
     *  enrolled the intent simply sits pending and nothing acts on it. */
    ControlPlane?: ControlPlaneUpgrades
    /** Reads the co-located edge's relay flight recorder (route-table snapshot + the kept record ring). With it,
     *  GET /api/control-plane/edge-relay-diagnostics (operator read) and the governed, agent-callable
     *  platform.control-plane.edge-relay-diagnostics (Autonomous) are mounted; without it both are absent. Read-only. */
    EdgeRelayDiagnostics?: IEdgeRelayDiagnosticsReader
    /** The hive template library: the catalog of deployable templates and their sources. With it, GET/POST/DELETE
     *  /api/templates and /api/template-sources are mounted (reads open to any operator, every mutation operator.full —
     *  the platform-admins-only rule); without it those routes are absent. Needs no external config (its stores are the
     *  console's own database), so it is always provided in production. */
    Templates?: HiveTemplateLibrary
    /** The capability reconcile loop's status, read at GET /api/capabilities/status (any operator). Absent → no route. */
    Capabilities?: ICapabilityReconcileStatusSource
}

/**
 * The platform admin console's HTTP server: a pragmatic-app-host AppHost (one ordered pipeline: health, allowed Host, body
 * type, Origin, authentication, authorization, route, UI bundle) with the console's declared routes. Operators sign in
 * with their password (PasswordLoginEndpoint over the operator accounts) into the console's session store; each route
 * names, as its AppRole, the operator role (operator.full, operator.read-only, as session claims) it admits; every authorized mutation is
 * audited once with its final status. Domain errors answer through ControlPlaneProblems. Live updates go out on the
 * `/api/events` socket, opened with a single-use ticket.
 */
export class ControlPlaneHost
{
    private static readonly NotListeningMessage = 'ControlPlaneHost is not listening'
    private static readonly IndexFile = 'index.html'
    private static readonly ErrorEvent = 'error'
    private static readonly CloseEvent = 'close'
    private static readonly SetCookieHeader = 'Set-Cookie'
    private static readonly RetryAfterHeader = 'Retry-After'
    /** Request bodies are small JSON objects: 4 KiB unless a route declares more. */
    private static readonly MaxBodyBytes = 4096
    public static readonly MaxAuditTargetLength = 256
    private static readonly EmailClaim = 'email'
    private static readonly OperatorKeyPrefix = 'operator:'
    private static readonly RevalidateIntervalMs = 30_000
    private static readonly ActivityLimitMax = 200
    private static readonly ActivityLimitParam = 'limit'
    private static readonly ChangedType = 'environments-changed'
    // Routes.
    private static readonly PingPath = '/api/ping'
    /** What the retired co-hosted tenant plane served: a stale desktop session of that plane is answered here, never with a 500. */
    private static readonly RetiredPlanePaths: readonly string[] = ['/tenant-api/*', '/desktop/*']
    private static readonly RetiredPlaneMethods: readonly HttpMethod[] = Object.values(HttpMethod)
    private static readonly LoginPath = '/api/login'
    private static readonly SessionPath = '/api/session'
    private static readonly LogoutPath = '/api/logout'
    private static readonly SessionPasswordPath = '/api/session/password'
    private static readonly SessionMethodsPath = '/api/session/methods'
    private static readonly StaffOperatorsPath = '/api/operators/staff'
    private static readonly StaffOperatorDisabledPath = '/api/operators/staff/disabled'
    private static readonly StaffField = 'staff'
    private static readonly StaffPrincipalMessage = 'principal (non-empty string) and disabled (boolean) are required'
    private static readonly BreakGlassOnlyMessage = 'Break-glass operator accounts are managed from a break-glass (password) session.'
    private static readonly StaffPasswordMessage = 'Staff operators change their password at the Pragmatic staff realm, not here.'
    private static readonly StaffUnknownMessage = 'No staff operator with that principal was recorded'
    private static readonly DiscoverPath = '/api/desktop/discover'
    private static readonly EventsPath = '/api/events'
    private static readonly TicketPath = '/api/ws-ticket'
    private static readonly ActivityPath = '/api/activity'
    private static readonly OperatorsPath = '/api/operators'
    private static readonly OperatorMutationPath = '/api/operators/:mutation'
    private static readonly ProvisionPath = '/api/provision'
    private static readonly ManifestsPath = '/api/manifests'
    private static readonly ReleasesRefreshPath = '/api/releases/refresh'
    private static readonly ManifestWithdrawnPath = '/api/manifests/:version/withdrawn'
    private static readonly ControlPlaneComponentsPath = '/api/control-plane/components'
    private static readonly ControlPlaneUpgradePath = '/api/control-plane/components/:component/upgrade'
    private static readonly ControlPlaneRollbackPath = '/api/control-plane/components/:component/rollback'
    private static readonly ControlPlaneOrderStatusPath = '/api/control-plane/order-status'
    private static readonly EdgeRelayDiagnosticsPath = '/api/control-plane/edge-relay-diagnostics'
    private static readonly PoliciesPath = '/api/policies'
    private static readonly GatingAllPath = '/api/gating'
    private static readonly SelectionsPath = '/api/selections'
    private static readonly RolloutsPath = '/api/rollouts'
    private static readonly FleetPath = '/api/fleet'
    private static readonly EnvironmentsPath = '/api/environments'
    private static readonly TenantManifestsPath = '/api/tenants/:id/manifests'
    private static readonly TenantGatingPath = '/api/tenants/:id/gating'
    private static readonly TenantGatingVersionPath = '/api/tenants/:id/gating/:version'
    private static readonly HiveRolloutPath = '/api/hives/:id/rollout'
    private static readonly TenantTeardownPath = '/api/tenants/:id/teardown'
    private static readonly TenantOwnerPasswordPath = '/api/tenants/:id/owner-password'
    private static readonly OrgOperatorsPath = '/api/orgs/:clientId/operators'
    private static readonly OrgOperatorsTeardownPath = '/api/orgs/:clientId/operators/teardown'
    // Orphan-broker cleanup: remove a broker client left in an org parent realm after its disposable test tenant was
    // already deleted (so there is no tenant record left to tag-check). Org-keyed (the broker lives in `org-<clientId>`)
    // and names the deleted tenant whose `broker-<tenantId>` is to be removed.
    private static readonly OrgBrokerClientPath = '/api/orgs/:clientId/broker-clients/:tenantId'
    // Federated-login e2e test-setup routes (all tenant-keyed so object-tag ceilings govern them). Register / deregister a
    // confidential OIDC login client in a tenant realm; seed / tear down a group-less federated principal in the org parent
    // realm (for the "no implicit admin" assertion); deregister a tenant's broker client at the org parent (teardown hygiene).
    private static readonly TenantLoginClientsPath = '/api/tenants/:id/realm/login-clients'
    private static readonly TenantLoginClientPath = '/api/tenants/:id/realm/login-clients/:clientId'
    private static readonly TenantRealmServiceAccountsPath = '/api/tenants/:id/realm/service-accounts'
    private static readonly TenantRealmOwnerPasswordPath = '/api/tenants/:id/realm/owner-password'
    private static readonly TenantOrgPrincipalPath = '/api/tenants/:id/org-principal'
    private static readonly TenantOrgPrincipalItemPath = '/api/tenants/:id/org-principal/:principalId'
    private static readonly TenantBrokerClientPath = '/api/tenants/:id/broker-client'
    // Read-back of a disposable tenant's own IdP admin target + credential from its serving hive (the inverse of the
    // setup routes above, which take the target from the caller) — closes the last host-side step for hands-free fed-login.
    private static readonly TenantRealmTargetPath = '/api/tenants/:id/realm/target'
    private static readonly TenantFederatePath = '/api/tenants/:id/federate'
    private static readonly TenantEnvironmentPath = '/api/tenants/:id/environment'
    private static readonly TenantGraphsPath = '/api/tenants/:id/graphs'
    private static readonly TenantPlacementPath = '/api/tenants/:id/placement'
    private static readonly TenantLedgerRegisterPath = '/api/tenants/:id/ledger-register'
    private static readonly TenantEmailDomainsPath = '/api/tenants/:id/email-domains'
    private static readonly TenantTagsPath = '/api/tenants/:id/tags'
    private static readonly HiveTagsPath = '/api/hives/:id/tags'
    private static readonly EnvironmentTagsPath = '/api/environments/:env/tags'
    private static readonly TenantPolicyPrefix = '/api/tenants/:id/policy/'
    private static readonly HivePolicyPrefix = '/api/hives/:id/policy/'
    private static readonly ResourcePrefix = '/api/'
    private static readonly ItemSuffix = '/:id'
    private static readonly PathSeparator = '/'
    // Hive template library (templatized hives): the catalog and its sources.
    private static readonly CapabilitiesStatusPath = '/api/capabilities/status'
    private static readonly TemplatesPath = '/api/templates'
    private static readonly TemplatesCataloguePath = '/api/templates/catalogue'
    private static readonly TemplateSourcesPath = '/api/template-sources'
    private static readonly TemplateSourceEnabledSuffix = '/enabled'
    private static readonly EnabledField = 'enabled'
    // Deploy a template instance onto a hive (the hive id is the governance target).
    private static readonly HiveDeployTemplatePath = '/api/hives/:id/deploy-template'
    // Undeploy a template instance from a hive (delete the workload; the hive id is the governance target).
    private static readonly HiveUndeployTemplatePath = '/api/hives/:id/undeploy-template'
    private static readonly HiveHealthPath = '/api/hives/:id/health'
    private static readonly HiveObservationsPath = '/api/hives/:id/observations'
    private static readonly HiveLedgerPath = '/api/hives/:id/ledger'
    private static readonly HiveConsolePath = '/api/hives/:id/console'
    private static readonly GraphsPath = '/api/environments/:env/graphs'
    private static readonly GraphPath = '/api/environments/:env/graphs/:graph'
    private static readonly PromotePath = '/api/environments/:env/graphs/:graph/promote'
    private static readonly LoadedGraphPath = '/api/environments/:env/loaded-graph'
    // Automation-catalogue action ids (<console>.<area>.<verb>) and their ceilings — the reviewed security artifact.
    // None = the non-delegable wall (credentials / controls-over-operators); Supervised = the default for a mutation;
    // Autonomous = own-session plumbing. See the agentic-identities permission-model design §5.1/§5.2.
    private static readonly ActionLogout = 'platform.session.logout'
    private static readonly ActionWsTicket = 'platform.session.ws-ticket'
    private static readonly ActionChangePassword = 'platform.session.change-password'
    private static readonly ActionOperatorsCreate = 'platform.operators.create'
    private static readonly ActionOperatorsMutate = 'platform.operators.mutate'
    // The per-mutation variants of POST /api/operators/:mutation (Lane C2). Every one is None: this route manages only the
    // console's break-glass recovery accounts (RefusesStaff refuses every non-break-glass session), so each mutation is
    // Bucket 1 (credentials) or Bucket 2 (controls). The split only makes the catalogue/policy/audit vocabulary exact.
    private static readonly ActionOperatorsPasswordReset = 'platform.operators.password-reset'
    private static readonly ActionOperatorsSetRole = 'platform.operators.set-role'
    private static readonly ActionOperatorsSetDisabled = 'platform.operators.set-disabled'
    private static readonly ActionOperatorsRevokeSessions = 'platform.operators.revoke-sessions'
    private static readonly ActionOperatorsSetStaffDisabled = 'platform.operators.set-staff-disabled'
    private static readonly ActionReleasesRefresh = 'platform.releases.refresh'
    private static readonly ActionReleasesWithdraw = 'platform.releases.withdraw'
    private static readonly ActionReleasesRestore = 'platform.releases.restore'
    private static readonly ActionProvisionRun = 'platform.provision.run'
    // Federated-parent IdP operators: a per-tenant operator seeded into / torn down from the org parent realm. Supervised —
    // an agent triggers, a human taps — and both refuse the org-admin group (ReservedOperatorGroupError), so an approved
    // call can grant only the reach of a per-tenant group a tenant realm maps, never org-wide admin.
    private static readonly ActionOrgOperatorsSeed = 'platform.org-operators.seed'
    private static readonly ActionOrgOperatorsTeardown = 'platform.org-operators.teardown'
    // Federated-login e2e test-setup actions. Every one is tenant-keyed and TagGovernance'd (Mutate / Delete on the tenant),
    // code ceiling Autonomous: Autonomous on a temporary/teardown test tenant, folded to Supervised on a production
    // (untagged) tenant by the Min clamp. The handlers additionally refuse outright (403) a tenant that is not both
    // temporary and teardown, so an autonomous call can only ever touch a provably-disposable test tenant — never staff.
    private static readonly ActionRealmRegisterLoginClient = 'platform.tenant-realm.register-login-client'
    private static readonly ActionRealmRegisterServiceAccount = 'platform.tenant-realm.register-service-account'
    private static readonly ActionRealmDeregisterLoginClient = 'platform.tenant-realm.deregister-login-client'
    private static readonly ActionRealmResetOwnerPassword = 'platform.tenant-realm.reset-owner-password'
    private static readonly ActionOrgPrincipalSeed = 'platform.org-operators.seed-principal'
    private static readonly ActionOrgPrincipalTeardown = 'platform.org-operators.teardown-principal'
    private static readonly ActionTenantDeregisterBroker = 'platform.tenant.deregister-broker'
    // Read-back is a MUTATING-method (POST) action so the catalogue governs it; it reveals the sealed admin credential once
    // (NoStore) for a provably-disposable tenant only. Code ceiling Autonomous, folded by tenantMutate; DisposableTenant guards it.
    private static readonly ActionRealmReadTarget = 'platform.tenant-realm.read-target'
    private static readonly ActionTenantFederate = 'platform.tenant.federate'
    // Orphan-broker cleanup (Tz29k). Autonomous and NOT tag-governed: the tenant is already gone, so there is no object
    // whose tags could fold the ceiling. Two independent handler-side guards make it provably unable to touch a live
    // (staff included) or production broker — the reserved disposable-test id prefix and the "no live tenant" check.
    private static readonly ActionOrgBrokerDeregisterOrphan = 'platform.org-brokers.deregister-orphan'
    private static readonly ActionTenantCreate = 'platform.tenant.create'
    private static readonly ActionTenantDelete = 'platform.tenant.delete'
    private static readonly ActionTenantTeardown = 'platform.tenant.teardown'
    private static readonly ActionTenantResetOwnerPassword = 'platform.tenant.reset-owner-password'
    private static readonly ActionPlacementRequest = 'platform.placement.request'
    private static readonly ActionTenantRegisterLedger = 'platform.tenant.register-ledger'
    private static readonly ActionHiveCreate = 'platform.hive.create'
    private static readonly ActionHiveDelete = 'platform.hive.delete'
    private static readonly ActionHiveInstallConsole = 'platform.hive.install-console'
    private static readonly ActionHiveRemoveConsole = 'platform.hive.remove-console'
    private static readonly ActionGatingSet = 'platform.gating.set'
    private static readonly ActionGatingUnset = 'platform.gating.unset'
    private static readonly ActionEmailDomainsSet = 'platform.email-domains.set'
    private static readonly ActionGraphsCreate = 'platform.graphs.create'
    private static readonly ActionGraphsDelete = 'platform.graphs.delete'
    private static readonly ActionGraphsPromote = 'platform.graphs.promote'
    // Object-tag ceilings (B-tag-2). Each set-tags action has a high code ceiling (Autonomous) and is TagGovernance(Mutate):
    // re-tagging an already test-tagged object runs autonomously, but set-tags on a production (untagged) object folds to
    // Supervised, and the handler additionally requires a justification to lower a production object's protection.
    private static readonly ActionTenantSetTags = 'platform.tenant.set-tags'
    private static readonly ActionHiveSetTags = 'platform.hive.set-tags'
    private static readonly ActionEnvironmentSetTags = 'platform.environment.set-tags'
    private static readonly ActionEnvironmentCreate = 'platform.environment.create'
    // The ephemeral (disposable-only) create variants: Autonomous, and the handler hard-wires the new object's tags to the
    // requested disposable set (temporary/teardown, never production), so an autonomous create can only ever make a
    // throwaway object, never a production one.
    private static readonly ActionTenantCreateEphemeral = 'platform.tenant.create-ephemeral'
    private static readonly ActionProvisionEphemeral = 'platform.provision.ephemeral'
    // Frontdoor control-plane self-upgrade (Option A). Supervised: an agent invokes, the gate queues, a human approves,
    // the agent redeems; the handler then records a signed intent a frontdoor host executor pulls. The target digest is
    // the reviewable artifact in the approval preview, so no field is Sensitive. Gated off until an executor is enrolled.
    private static readonly ActionControlPlaneUpgrade = 'platform.control-plane.self-upgrade'
    // Manual rollback: an upgrade order to a digest the component is recorded to have run (it bypasses the not-newer
    // guard — rollback is the downgrade lever). Supervised, like the forward roll; the previous digest is the reviewable
    // artifact in the approval preview. The host executor applies it exactly as any ControlPlaneUpgrade order.
    private static readonly ActionControlPlaneRollback = 'platform.control-plane.rollback'
    // Governed, agent-callable status read. Autonomous: read-only, no mutation, so a least-privilege agent reads a roll's
    // outcome (terminal status, running digest, intent history) without the executor's bearer or the admin database —
    // closing the diagnostic gap where a failed or rolled-back roll was confirmable only from container state.
    private static readonly ActionControlPlaneOrderStatus = 'platform.control-plane.order-status'
    // Governed, agent-callable read of the co-located edge's relay flight recorder (route-table snapshot + the kept
    // record ring). Autonomous: read-only, payload-free (hive subdomain names, counts, short reason codes, never a
    // secret), so a least-privilege agent diagnoses a relay wedge without a SIGUSR2 on the box or any raw internal bearer.
    private static readonly ActionControlPlaneEdgeRelayDiagnostics = 'platform.control-plane.edge-relay-diagnostics'
    // Hive template library (templatized hives). Authoring and source configuration are platform-admin-only (operator.full)
    // and non-delegable (None): templates are created by platform admins, not by agents, in v1. Listing/reading a template
    // or source is an ordinary operator read (any role), so those carry no action id. Deploying an INSTANCE of a template
    // onto a hive is a separate, object-tag-governed action and is not part of this library.
    private static readonly ActionTemplatesPublish = 'platform.templates.publish'
    private static readonly ActionTemplatesDelete = 'platform.templates.delete'
    private static readonly ActionTemplatesList = 'platform.templates.list'
    private static readonly ActionTemplateSourcesAdd = 'platform.template-sources.add'
    private static readonly ActionTemplateSourcesRemove = 'platform.template-sources.remove'
    private static readonly ActionTemplateSourcesSetEnabled = 'platform.template-sources.set-enabled'
    // Deploy an INSTANCE of a template onto a hive (templatized hives). The generalised form of
    // platform.environment.create: it supersedes it as the one deploy action, with env-create becoming a thin wrapper that
    // deploys the `pragmatic-env` template. Code ceiling Autonomous, folded (Min) with the target hive's object tags via
    // hiveMutate — Autonomous onto a disposable hive, Supervised onto an untagged/production one — exactly as env-create
    // is. The ceiling follows the TARGET's disposability, not the template's declared tier, so every template deploys
    // autonomously onto disposable infrastructure (an agent runs it unattended) and supervised onto production. The
    // engine template carves its environment via the env-create parity path; every other template publishes a
    // deploy-template intent whose components the hive's agent installs.
    private static readonly ActionHiveDeployTemplate = 'platform.hive.deploy-template'
    // Delete a deployed template instance from a hive: the hive's agent uninstalls the template's components from the
    // environment (the mirror of deploy-template). TagGovernance(Delete) on the hive — autonomous on disposable
    // infrastructure, supervised on production. The engine template's environment is not a set of installed charts, so
    // its teardown stays the tenant/hive teardown cascade, not this action.
    private static readonly ActionInstanceDelete = 'platform.instance.delete'
    private static readonly TenantPolicyArea = 'platform.tenant-policy.'
    private static readonly HivePolicyArea = 'platform.hive-policy.'
    private static readonly PolicyVerbSetChannels = 'set-channels'
    private static readonly PolicyVerbSetMinVersion = 'set-min-version'
    private static readonly PolicyVerbClearMinVersion = 'clear-min-version'
    private static readonly PolicyVerbSetHold = 'set-hold'
    private static readonly PolicyVerbClearHold = 'clear-hold'
    private static readonly EmailDomainActionPrefix = 'platform.email-domains.'
    // Route parameters.
    private static readonly SubjectField = 'subject'
    private static readonly ClaimsField = 'claims'
    private static readonly IdParam = 'id'
    private static readonly ClientIdParam = 'clientId'
    private static readonly TenantIdParam = 'tenantId'
    private static readonly PrincipalIdParam = 'principalId'
    /** The reserved id prefix a disposable test tenant carries. A production (untagged) tenant can never be created with
     *  it through the governed create surface (ReservedTestTenantIdMessage), so a broker named `broker-<prefix>…` can only
     *  ever belong to a disposable test tenant — the load-bearing half of the orphan-broker guard. `e2e-` is the prefix the
     *  e2e harness already names its throwaway tenants with (e.g. `e2e-fedlogin-<stamp>`). */
    private static readonly ReservedTestTenantPrefix = 'e2e-'
    private static readonly VersionParam = 'version'
    private static readonly MutationParam = 'mutation'
    private static readonly ComponentParam = 'component'
    // Supervised route body fields that can carry credential material (a sealed registry-credential reference, registry.credentialRef):
    // redacted in the approval preview so no secret reference is ever stored. Hive create carries it at `registry`; provision nests
    // the hive (with its registry) under `hive`, and redaction is top-level, so the whole `hive` sub-object is masked.
    private static readonly BodyFieldRegistry = 'registry'
    private static readonly BodyFieldHive = 'hive'
    private static readonly BodyFieldTenant = 'tenant'
    private static readonly ExistingKey = 'existing'
    private static readonly BodyFieldPassword = 'password'
    private static readonly BodyFieldOperator = 'operator'
    private static readonly OrgOperatorSecretBytes = 24
    private static readonly GroupPathPattern = /^\/[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/
    private static readonly MaxGroupPathLength = 256
    private static readonly EnvParam = 'env'
    private static readonly GraphParam = 'graph'
    // Set-tags body fields (object-tag ceilings, B-tag-2).
    private static readonly TagsKey = 'tags'
    private static readonly ReasonKey = 'reason'
    // Per-call parent target body fields. `parentTarget` ({ adminUrl, publicIssuerBase }) is shown to the approver;
    // `parentTargetCredential` ({ adminToken, ca }) is masked in the approval preview.
    private static readonly ParentTargetKey = 'parentTarget'
    private static readonly ParentTargetCredentialKey = 'parentTargetCredential'
    private static readonly TenantIdKey = 'tenantId'
    // Tenant-realm login-client body fields. `idpTarget` ({ adminUrl, publicIssuerBase }) is shown to the approver;
    // `idpTargetCredential` ({ adminToken, ca }) is masked in the approval preview. `clientId` and `redirectUris` are the
    // login client to register; the secret is minted by the control plane, never supplied.
    private static readonly IdpTargetKey = 'idpTarget'
    private static readonly IdpTargetCredentialKey = 'idpTargetCredential'
    private static readonly RedirectUrisKey = 'redirectUris'
    // Runner service-account mint: the harness supplies its own public JWK and the realm roles to grant; the control plane
    // mints no secret (the runner holds its own private key).
    private static readonly JwkKey = 'jwk'
    private static readonly RoleMappingsKey = 'roleMappings'
    private static readonly RoleKey = 'role'
    private static readonly MemberKey = 'member'
    private static readonly MemberKindKey = 'kind'
    private static readonly MemberSourceKey = 'source'
    private static readonly MemberValueKey = 'value'
    private static readonly MaxRoleMappings = 16
    private static readonly MaxRoleFieldLength = 128
    private static readonly ServiceAccountClientIdPattern = /^[a-z][a-z0-9-]{2,62}$/
    private static readonly LoginClientSecretBytes = 32
    private static readonly OwnerPasswordBytes = 24
    // A hosted engine seeds its Owner at `owner@<console host>`; the realm reset returns that address (recovered from the
    // resolved sign-in host), never the tenant record's pre-placement placeholder, so an autonomous driver can sign in.
    private static readonly OwnerEmailLocalPart = 'owner@'
    private static readonly MaxLoginClientIdLength = 128
    private static readonly LoginClientIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
    private static readonly BrokerClientPrefix = 'broker-'
    private static readonly MaxRedirectUris = 8
    private static readonly MaxRedirectUriLength = 2048
    private static readonly HttpsProtocol = 'https:'
    private static readonly HttpProtocol = 'http:'
    private static readonly LoopbackHosts: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
    // A group-less org-parent test principal's id is MINTED by the control plane: `<tenantId>-e2e-<random>`. The random
    // suffix guarantees it never collides with a pre-existing staff account, and the id is recorded on the tenant's ledger
    // so teardown can only ever disable an id the control plane itself minted for this disposable tenant.
    private static readonly TestPrincipalInfix = '-e2e-'
    private static readonly TestPrincipalIdBytes = 9
    /** A per-call parent target carries a PEM CA, so those routes take more than the default 4 KiB body. */
    private static readonly ParentTargetBodyBytes = 32768
    // Messages.
    private static readonly UnauthenticatedMessage = 'Authentication required'
    private static readonly OperatorEmailMessage = 'email (non-empty string) is required'
    private static readonly OperatorRoleMessage = 'role (full|readonly) is required'
    private static readonly OperatorDisabledMessage = 'disabled (boolean) is required'
    private static readonly SubObjectRequiredMessage = 'client, tenant and hive (objects) are required'
    private static readonly MinOperatorPasswordLength = 12
    private static readonly EmailAt = '@'
    private static readonly OperatorFieldsMessage = 'a valid email, a password of at least ' + ControlPlaneHost.MinOperatorPasswordLength + ' characters and a role (full|readonly) are required'
    private static readonly CurrentPasswordField = 'currentPassword'
    private static readonly NewPasswordField = 'newPassword'
    private static readonly ConfirmPasswordField = 'confirmPassword'
    private static readonly PasswordFieldsMessage = 'currentPassword and newPassword (strings) are required'
    private static readonly WeakPasswordMessage = 'The new password must be at least ' + ControlPlaneHost.MinOperatorPasswordLength + ' characters.'
    private static readonly PasswordMismatchMessage = 'The new password and its confirmation do not match.'
    private static readonly SamePasswordMessage = 'The new password must differ from the current one.'
    private static readonly WrongCurrentPasswordMessage = 'The current password is not correct.'
    private static readonly TooManyPasswordAttemptsMessage = 'Too many attempts; try again later'
    private static readonly PasswordChangeBusyMessage = 'A password change for this account is already running.'
    private static readonly OthersNotEndedWarning = 'Your password is changed, but your other sessions could not be signed out. Revoke them from Settings, or ask another operator.'
    private static readonly SignInAgainWarning = 'Your password is changed. Sign in again with the new password.'
    private static readonly RoleFullWire = 'full'
    private static readonly RoleReadOnlyWire = 'readonly'
    private static readonly OperatorRoles: ReadonlyMap<string, OperatorRole> = new Map([[ControlPlaneHost.RoleFullWire, OperatorRole.Full], [ControlPlaneHost.RoleReadOnlyWire, OperatorRole.ReadOnly]])
    /** Each operator mutation and the catalogue variant id it carries (all None). */
    private static readonly OperatorMutationActions: ReadonlyMap<OperatorMutation, string> = new Map([
        [OperatorMutation.PasswordReset, ControlPlaneHost.ActionOperatorsPasswordReset],
        [OperatorMutation.Role, ControlPlaneHost.ActionOperatorsSetRole],
        [OperatorMutation.Disabled, ControlPlaneHost.ActionOperatorsSetDisabled],
        [OperatorMutation.RevokeSessions, ControlPlaneHost.ActionOperatorsRevokeSessions],
    ])
    /** `DELETE /api/hives/ID?force=true`: delete anyway, skipping the agent's removal from an unreachable cluster. */
    private static readonly ForceParam = 'force'
    private static readonly ForceValue = 'true'
    /** The audit note of a delete anyway (the query itself is never audited). */
    private static readonly ForcedNote = 'deleted anyway (force=true)'
    /** `DELETE /api/(tenants|hives)/ID?cascade=true`: tear down the object's children first (a tenant's hives, a hive's
     *  environments) so the delete does not 409 on a non-empty object. Governed by the object's own TagGovernance(Delete),
     *  so the single gate decision covers the whole cascade: autonomous on a teardown-tagged (disposable) object,
     *  supervised on production. Opt-in: a bare delete still fails closed on a non-empty object. */
    private static readonly CascadeParam = 'cascade'
    private static readonly CascadeValue = 'true'
    /** The audit note of a cascading teardown (the query itself is never audited). */
    private static readonly CascadedNote = 'cascaded teardown (cascade=true)'
    private static readonly ForgetFailedLogPrefix = '[hive-delete] hive '
    private static readonly TenantDeleteLogPrefix = '[tenant-delete] tenant '
    private static readonly ForgetAdvertLogInfix = ': forgetting its console advert failed: '
    private static readonly ForgetApprovalsLogInfix = ': forgetting its email domain standing failed: '
    private static readonly ConsoleRemoveLogPrefix = '[console-remove] hive '
    private static readonly UnknownErrorName = 'Error'
    private static readonly NoticeSeparator = ' '
    private static readonly SentenceEnd = '.'
    private static readonly FailedNotePrefix = 'failed: '
    private static readonly AuditNoteSeparator = '; '
    private static readonly RetainedNotePrefix = 'retained: '
    private static readonly NoteSeparator = ', '
    private static readonly HiveBusyMessage = "Another operation on this hive's agent token or lifecycle (a token reissue or a delete) is in progress. Wait for it to finish, then try again."
    private static readonly ReleasesNotConfiguredMessage = 'The release registry is not configured.'
    private static readonly ParentIdpNotConfiguredMessage = 'The federated-parent IdP seam is not configured.'
    private static readonly ReservedOperatorGroupMessage = 'The org-admin operator group cannot be managed through this action.'
    private static readonly ParentTargetUnavailableMessage = 'A per-call parent target is not available on this control plane.'
    private static readonly ParentTargetInvalidMessage = 'parentTarget (adminUrl and publicIssuerBase, https URLs without credentials, query or fragment) and parentTargetCredential (adminToken, and ca as a PEM certificate) must be given together'
    private static readonly ParentTargetNewTenantMessage = 'a per-call parent target applies only to a new tenant (tenant.existing must not be true)'
    private static readonly ParentTargetTenantIdMessage = 'tenantId (non-empty string) is required with a per-call parent target'
    private static readonly ParentTargetProductionMessage = 'a per-call parent target cannot name the production parent IdP'
    private static readonly ParentIdpFailedMessage = 'The federated-parent IdP rejected or could not complete the request.'
    private static readonly OrgOperatorSeedFieldsMessage = 'email (valid), principalId (non-empty), displayName (non-empty) and group (a /-rooted path) are required; password, when given, must be at least ' + ControlPlaneHost.MinOperatorPasswordLength + ' characters'
    private static readonly OrgOperatorTeardownFieldsMessage = 'at least one of group (a /-rooted path) or principals (a non-empty array of principal ids) is required'
    private static readonly OrgOperatorGroupMessage = 'group must be a /-rooted path (e.g. /tenant-admins/acme)'
    private static readonly ServiceAccountFieldsMessage = 'clientId (lowercase, 3-63 chars of [a-z0-9-] starting with a letter, not broker-* and not _*), jwk (a public JWK object: ES256 on P-256, or RS256) and roleMappings (0-' + ControlPlaneHost.MaxRoleMappings + ' { role, member: { kind: account | source-user | source-group, source?, value } }) are required'
    private static readonly TenantRealmUnavailableMessage = 'Tenant-realm admin is not available on this control plane.'
    private static readonly LoginClientFieldsMessage = 'clientId (a safe id, not broker-* and not _*) and redirectUris (1-' + ControlPlaneHost.MaxRedirectUris + ' https or loopback URLs, no fragment) are required'
    private static readonly IdpTargetInvalidMessage = 'idpTarget (adminUrl and publicIssuerBase, https URLs without credentials, query or fragment) and idpTargetCredential (adminToken, and ca as a PEM certificate) must be given together'
    private static readonly IdpTargetProductionMessage = 'a tenant-realm target cannot name the production parent IdP'
    private static readonly ChurnNotDisposableMessage = 'this action is accepted only for a disposable tenant tagged temporary (and not production)'
    private static readonly DeleteNotDisposableMessage = 'this action is accepted only for a disposable tenant tagged teardown (and not production)'
    private static readonly OrphanBrokerNotDisposableMessage = 'this action removes only an orphaned disposable test-tenant broker: the tenant id must start with the reserved test prefix (' + ControlPlaneHost.ReservedTestTenantPrefix + ')'
    private static readonly OrphanBrokerTenantLiveMessage = 'this tenant still exists; deregister its broker with platform.tenant.deregister-broker (which tag-checks the live tenant), not the orphan-cleanup action'
    private static readonly TenantRealmOwnerNotRecordedMessage = 'this tenant records no Owner principal, so its Owner password cannot be reset'
    private static readonly OrgPrincipalFieldsMessage = 'email (valid) and displayName (non-empty) are required; password, when given, must be at least ' + ControlPlaneHost.MinOperatorPasswordLength + ' characters. The principal id is minted by the control plane.'
    private static readonly ReleaseRefreshFailedLog = 'release refresh failed: '
    private static readonly ReleaseRefreshFailedMessage = 'The release refresh failed.'
    private static readonly ReleaseLogPrefix = '[control-plane] request failed:'
    private static readonly DomainNotePrefix = 'domain: '
    private static readonly ApprovedOnSaveNotePrefix = 'approved on save: '
    private static readonly TagsNotePrefix = 'tags: '
    private static readonly NoneLabel = '(none)'
    private static readonly DomainsKey = 'domains'
    private static readonly DomainKey = 'domain'
    private static readonly VersionRequiredMessage = 'version (non-empty string) is required'
    private static readonly ChannelsInvalidMessage = 'channels must be an array of: stable, early'
    private static readonly ChannelValues: readonly string[] = Object.values(Channel)
    private static readonly ReasonRequiredMessage = 'reason (non-empty string) is required'
    private static readonly IdRequiredMessage = 'id (non-empty string) is required'
    private static readonly TagsInvalidMessage = 'tags must be an array of known object tags (' + ObjectTags.All.join(', ') + '); production cannot be combined with temporary or teardown'
    private static readonly JustificationRequiredMessage = 'a justification (reason) is required to lower a production object\'s protection'
    private static readonly TagsNoteInfix = ' reason: '
    private static readonly DisplayNameRequiredMessage = 'displayName (string) is required'
    private static readonly OwnerEmailRequiredMessage = 'ownerEmail (non-empty string) is required'
    private static readonly ReservedIdMessage = "id must not start with '_' (reserved for the IdP namespace)"
    private static readonly ReservedIdPrefix = '_'
    private static readonly ReservedTestTenantIdMessage = "a production tenant's id must not start with '" + ControlPlaneHost.ReservedTestTenantPrefix + "' (reserved for disposable test tenants); create it with temporary+teardown tags, or choose another id"
    private static readonly ClientIdRequiredMessage = 'clientId (non-empty string) is required'
    private static readonly TenantIdRequiredMessage = 'tenantId (non-empty string) is required'
    private static readonly OptionalStringMessage = 'optional reference fields must be strings'
    private static readonly ExistingClientMessage = 'client must reference an existing client ({ existing: true, id }); the clients ledger owns clients'
    private static readonly ExistingFlagMessage = 'existing must be a boolean when given'
    private static readonly ClusterInvalidMessage = 'cluster must be { backend, mode } with valid values; backend one of: '
    private static readonly RegistryInvalidMessage = 'registry must be { mode, endpoint?, credentialRef? } with a valid mode; mode one of: '
    private static readonly ValueListSeparator = ', '
    private static readonly TargetEnvRequiredMessage = 'targetEnv (non-empty string) is required'
    private static readonly DescriptionRequiredMessage = 'description (string) is required'
    private static readonly NameRequiredMessage = 'name (string) is required'
    private static readonly EnvironmentRequiredMessage = 'environment (string) is required'
    private static readonly NoHiveForTenantMessage = 'tenant has no enrolled hive to create an environment on'
    private static readonly TemplateRequiredMessage = 'templateId (string) is required'
    private static readonly UnknownTemplateMessage = 'no such template in the catalog'
    private static readonly DeployHiveNotFoundMessage = 'no such hive'
    private static readonly EngineUndeployMessage = 'the engine template is torn down through tenant/hive teardown, not undeploy-template'
    private static readonly ParametersObjectMessage = 'parameters must be a JSON object of parameter values'
    private static readonly UnknownParameterMessage = 'no such parameter in the template schema: '
    private static readonly MissingParameterMessage = 'a required parameter has no value: '
    private static readonly InvalidParameterMessage = 'parameter value does not match its declared type: '
    private static readonly BodyFieldEnvironment = 'environment'
    private static readonly BodyFieldPurpose = 'purpose'
    private static readonly BodyFieldTemplate = 'templateId'
    private static readonly BodyFieldParameters = 'parameters'
    private static readonly BodyFieldName = 'name'
    private static readonly BodyFieldDescription = 'description'
    private static readonly GraphAuditSeparator = '/'
    private static readonly PublishedByPrefix = 'operator:'
    private static readonly BodyObjectMessage = 'Request body must be a JSON object'
    private static readonly BadJsonMessage = 'Request body must be valid JSON'
    // Hive template library validation messages.
    private static readonly TemplateVersionRequiredMessage = 'version (non-empty string) is required'
    private static readonly TemplatePayloadRequiredMessage = 'payload.components must be a non-empty array of { name, chart }'
    private static readonly TemplateParametersInvalidMessage = 'parameters must be an array of { name, type, required }'
    private static readonly TemplateCapabilitiesInvalidMessage = 'capabilities must be an array of known capabilities'
    private static readonly TemplateTierInvalidMessage = 'governance.defaultTier must be a known tier'
    private static readonly TemplatePlacementInvalidMessage = 'placement.slots must be a non-negative number'
    private static readonly SourceEndpointRequiredMessage = 'endpoint (non-empty string) is required'
    private static readonly SourceEnabledRequiredMessage = 'enabled (boolean) is required'
    private static readonly Utf8: BufferEncoding = 'utf8'
    // Statuses.
    private static readonly StatusOk = 200
    private static readonly StatusCreated = 201
    private static readonly StatusAccepted = 202
    private static readonly StatusNoContent = 204
    private static readonly StatusBadRequest = 400
    private static readonly StatusUnauthorized = 401
    private static readonly StatusForbidden = 403
    private static readonly StatusNotFound = 404
    private static readonly StatusConflict = 409
    private static readonly StatusTooManyRequests = 429
    private static readonly StatusInternal = 500
    private static readonly StatusBadGateway = 502
    private static readonly StatusGatewayTimeout = 504
    private static readonly TransportTimeoutCode = 'ETIMEDOUT'
    private static readonly NotFoundMessage = 'Not found'

    private appHost: AppHost | undefined
    /** One authorizer shared by the HTTP pipeline and the group-redeem dispatcher, so a redeemed group item is checked
     *  against its route's claims guard by exactly the same policy a direct call would apply. */
    private readonly authorizer = new ClaimsAuthorizer()
    private readonly sessions: OperatorSessions
    private readonly gate: OperatorSessionGate
    private readonly audit: AuditTrail | undefined
    private readonly registry: OperatorSocketRegistry<WebSocket>
    private readonly revalidateIntervalMs: number
    private readonly orchestrator: ProvisioningOrchestrator
    private readonly entitlements: OperatorEntitlementGate
    private changeSubscription: (() => void) | undefined
    private revalidating = false
    private revalidateTimer: ReturnType<typeof setInterval> | undefined
    /** Operators (principal ids) with an own-password change in flight: a second one is refused (409). */
    private readonly passwordChanges = new Set<string>()
    /** Session ids the socket sweep must not close: their own-password change is moving their sockets to a fresh session. */
    private readonly protectedSessions = new Set<string>()
    /**
     * Hives with a token reissue or a delete in flight. One token- or lifecycle-writing operation per hive at a time: an
     * install, a reissue and a delete each refuse (409) while another runs (a running install counts too), so e.g. an
     * install cannot recreate the cluster a delete is tearing down.
     */
    private readonly hiveWrites = new Set<string>()

    public constructor(private readonly options: ControlPlaneHostOptions)
    {
        this.sessions = options.Sessions
        const signIn = options.OperatorSignIn
        const staff = signIn === undefined || options.StaffOperators === undefined ? undefined : new StaffSessionPolicy(signIn.Issuer, options.StaffOperators)
        this.gate = options.Sessions.GateOver(options.Operator, staff, options.ServiceBearer)
        if (signIn !== undefined)
        {
            // The staff callback arrives as a cross-site redirect from the realm: a Strict cookie would not travel on the
            // navigation that follows it, so the session cookie is Lax while staff sign-in is on (D5 ruling 15).
            this.sessions.Cookie.AdmitCrossSiteSignIn()
        }
        this.audit = options.Audit === undefined ? undefined : new AuditTrail(options.Audit, { MaxTargetLength: ControlPlaneHost.MaxAuditTargetLength })
        this.registry = options.Sockets ?? new OperatorSocketRegistry<WebSocket>()
        this.revalidateIntervalMs = options.RevalidateIntervalMs ?? ControlPlaneHost.RevalidateIntervalMs
        this.entitlements = options.Entitlements ?? OperatorEntitlementGate.DenyAll()
        this.orchestrator = new ProvisioningOrchestrator(options.Directory, options.Provisioning, this.entitlements, options.ParentIdp, options.Credentials)
    }

    public async Listen(port: number, host: string): Promise<void>
    {
        const appHost = new AppHost(new AppHostConfig({
            AllowedHosts: this.options.AllowedHosts ?? [],
            TrustedProxy: this.options.TrustedProxy ?? false,
            DefaultBodyLimit: ControlPlaneHost.MaxBodyBytes,
            AuditActorClaim: OperatorRoleClaims.ActorClaim,
        }), {
            Routes: this.Routes(),
            Sessions: this.gate,
            Authorizer: this.authorizer,
            Audit: this.audit,
            Bundle: this.Bundle(),
            Problems: new ControlPlaneProblems(),
            DenialLimiter: this.options.DenialLimiter ?? this.sessions.Denials,
            Tickets: this.sessions.Tickets,
            // The automation gate governs service-principal requests on catalogued routes; absent, the B2 ceiling wall
            // stands alone (only Autonomous runs). AppHost asserts catalogue completeness in its constructor when it is set.
            ...(this.options.Automation === undefined ? {} : { Automation: this.options.Automation }),
        })
        await appHost.Listen(port, host)
        this.appHost = appHost
        this.StartRevalidation()
    }

    public async Close(): Promise<void>
    {
        if (this.revalidateTimer !== undefined)
        {
            clearInterval(this.revalidateTimer)
            this.revalidateTimer = undefined
        }
        for (const c of [...this.registry.All()])
        {
            c.terminate()
        }
        this.registry.Clear()
        this.ReleaseChangeSubscription()
        const appHost = this.appHost
        this.appHost = undefined
        // AppHost.Close resolves only once no audit write is still running (each one starts after its response).
        await appHost?.Close()
    }

    public Address(): { address: string; port: number }
    {
        if (this.appHost === undefined)
        {
            throw new Error(ControlPlaneHost.NotListeningMessage)
        }
        return this.appHost.Address()
    }

    /** The portal bundle, when its folder holds a built index.html. */
    private Bundle(): MuralBundle | undefined
    {
        const root = this.options.PortalRoot
        return root !== undefined && existsSync(join(root, ControlPlaneHost.IndexFile)) ? MuralBundle.Load(root) : undefined
    }

    /**
     * The console's routes. Public: ping, sign-in, the session probe, sign-out and desktop discovery. Every other route needs
     * an operator session: a read admits both operator roles (the operator roster only operator.full), every mutation
     * operator.full, except signing out and changing one's own password, which every operator may. Mutations are audited
     * (sign-in, sign-out and discovery are not).
     */
    public Routes(): RouteTable
    {
        const C = ControlPlaneHost
        const any = OperatorRoleClaims.Any
        const full = OperatorRoleClaims.Full
        const table = new RouteTable()
        const read = (pattern: string, handler: (ctx: RequestContext) => Promise<void> | void, role: string | readonly string[] = any): void =>
        {
            table.Add({ Method: HttpMethod.Get, Pattern: pattern, Auth: RouteAuth.Session, AppRole: role, Handler: async ctx => { await handler(ctx) } })
        }
        const write = (method: HttpMethod, pattern: string, actionId: string, ceiling: AutomationCeiling, handler: (ctx: RequestContext) => Promise<void> | void, bodyLimit?: number, sensitive?: readonly string[], tagGovernance?: ObjectTagGovernance, variants?: readonly ActionVariant[]): void =>
        {
            table.Add({ Method: method, Pattern: pattern, Auth: RouteAuth.Session, AppRole: full, ActionId: actionId, Ceiling: ceiling, Handler: async ctx => { await handler(ctx) }, ...(bodyLimit === undefined ? {} : { BodyLimit: bodyLimit }), ...(sensitive === undefined ? {} : { Sensitive: sensitive }), ...(tagGovernance === undefined ? {} : { TagGovernance: tagGovernance }), ...(variants === undefined ? {} : { Variants: variants }) })
        }
        // The tag-governance descriptors (object-tag ceilings, B-tag-2): a route so marked has its effective level folded
        // with its target object's tags (clamped by the code ceiling). Mutate frees a temporary object's churn; Delete frees
        // a teardown object's removal; a production (untagged) object is never freed.
        const tenantMutate: ObjectTagGovernance = { Kind: ObjectKind.Tenant, Param: C.IdParam, Impact: ObjectImpact.Mutate }
        const tenantDelete: ObjectTagGovernance = { Kind: ObjectKind.Tenant, Param: C.IdParam, Impact: ObjectImpact.Delete }
        const hiveMutate: ObjectTagGovernance = { Kind: ObjectKind.Hive, Param: C.IdParam, Impact: ObjectImpact.Mutate }
        const hiveDelete: ObjectTagGovernance = { Kind: ObjectKind.Hive, Param: C.IdParam, Impact: ObjectImpact.Delete }
        const envMutate: ObjectTagGovernance = { Kind: ObjectKind.Environment, Param: C.EnvParam, Impact: ObjectImpact.Mutate }
        const envDelete: ObjectTagGovernance = { Kind: ObjectKind.Environment, Param: C.EnvParam, Impact: ObjectImpact.Delete }
        // Public.
        table.Add({ Method: HttpMethod.Get, Pattern: C.PingPath, Auth: RouteAuth.Public, Handler: async ctx => ctx.WriteJson(C.StatusOk, { ok: true }) })
        // The retired tenant plane's API and desktop surface: no session of that plane is an operator session, so the gate answers 401 (an operator
        // session reaching it gets 404, the route is gone).
        for (const pattern of C.RetiredPlanePaths)
        {
            for (const method of C.RetiredPlaneMethods)
            {
                // Gone-route stubs: an unconditional 404, no state change — exempt from the action catalogue.
                table.Add({ Method: method, Pattern: pattern, Auth: RouteAuth.Session, AppRole: any, Reads: true, Handler: async ctx => ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage }) })
            }
        }
        // Break-glass: the operator password sign-in stays whatever else is configured.
        // Sign-in is authentication plumbing, not a governed console action (the agent uses its own KMS credential): exempt.
        new PasswordLoginEndpoint(new OperatorPasswordAuthenticator(this.options.Operator, this.audit, C.LoginPath), this.gate, this.sessions.LoginThrottle).Register(table, C.LoginPath, { Reads: true })
        this.options.OperatorSignIn?.Register(table)
        table.Add({ Method: HttpMethod.Get, Pattern: C.SessionMethodsPath, Auth: RouteAuth.Public, Handler: async ctx => this.HandleSessionMethods(ctx) })
        table.Add({ Method: HttpMethod.Get, Pattern: C.SessionPath, Auth: RouteAuth.Public, Handler: async ctx => this.HandleSession(ctx) })
        table.Add({ Method: HttpMethod.Post, Pattern: C.LogoutPath, Auth: RouteAuth.Public, Audited: false, ActionId: C.ActionLogout, Ceiling: AutomationCeiling.Autonomous, Handler: ctx => this.HandleLogout(ctx) })
        const discovery = this.options.Discovery
        if (discovery !== undefined)
        {
            // Desktop sign-in method discovery: a public lookup, no state change — exempt.
            table.Add({ Method: HttpMethod.Post, Pattern: C.DiscoverPath, Auth: RouteAuth.Public, Audited: false, Reads: true, Handler: ctx => discovery.Handle(ctx.Request, ctx.Response, ctx.ClientAddress) })
        }
        // The operator's own session.
        new WsTicketEndpoint(this.sessions.Tickets).Register(table, C.TicketPath, { ActionId: C.ActionWsTicket, Ceiling: AutomationCeiling.Autonomous })
        table.Add({ Method: HttpMethod.Post, Pattern: C.SessionPasswordPath, Auth: RouteAuth.Session, AppRole: any, ActionId: C.ActionChangePassword, Ceiling: AutomationCeiling.None, Handler: ctx => this.HandleChangeOwnPassword(ctx) })
        table.AddSocket({ Pattern: C.EventsPath, Auth: RouteAuth.Session, AppRole: any, Handler: (ws, ctx) => this.AdmitClient(ws, ctx) })
        // Operators.
        read(C.OperatorsPath, ctx => this.HandleListOperators(ctx), full)
        read(C.StaffOperatorsPath, ctx => this.HandleListStaffOperators(ctx), full)
        write(HttpMethod.Post, C.StaffOperatorDisabledPath, C.ActionOperatorsSetStaffDisabled, AutomationCeiling.None, ctx => this.HandleStaffOperatorDisabled(ctx))
        write(HttpMethod.Post, C.OperatorsPath, C.ActionOperatorsCreate, AutomationCeiling.None, ctx => this.HandleCreateOperator(ctx))
        // One route, one action per :mutation value: the fallback (an unknown value) stays platform.operators.mutate None.
        table.Add({ Method: HttpMethod.Post, Pattern: C.OperatorMutationPath, Auth: RouteAuth.Session, AppRole: full, ActionId: C.ActionOperatorsMutate, Ceiling: AutomationCeiling.None, Variants: C.OperatorMutationVariants(), Handler: async ctx => { await this.HandleOperatorMutation(ctx) } })
        // Activity, releases, fleet-wide reads.
        read(C.ActivityPath, ctx => this.HandleActivity(ctx))
        read(C.ManifestsPath, ctx => ctx.WriteJson(C.StatusOk, [...this.options.Deployments.AllManifests()]))
        write(HttpMethod.Post, C.ReleasesRefreshPath, C.ActionReleasesRefresh, AutomationCeiling.Supervised, ctx => this.HandleReleasesRefresh(ctx))
        write(HttpMethod.Post, C.ManifestWithdrawnPath, C.ActionReleasesWithdraw, AutomationCeiling.Supervised, ctx => this.HandleWithdraw(ctx))
        write(HttpMethod.Delete, C.ManifestWithdrawnPath, C.ActionReleasesRestore, AutomationCeiling.Supervised, ctx => this.HandleRestore(ctx))
        // Frontdoor control-plane self-upgrade (Option A): mounted only when the action is configured. Supervised;
        // the handler records a signed intent a host executor pulls (nothing acts on it until one is enrolled).
        const controlPlane = this.options.ControlPlane
        if (controlPlane !== undefined)
        {
            // Ungoverned status read: the per-component intent history, the latest intent and its status, and the
            // running-image digest / health placeholders a host executor fills once enrolled (both roles may read it).
            read(C.ControlPlaneComponentsPath, ctx => ctx.WriteJson(C.StatusOk, controlPlane.ComponentStatuses()))
            write(HttpMethod.Post, C.ControlPlaneUpgradePath, C.ActionControlPlaneUpgrade, AutomationCeiling.Supervised, ctx => this.HandleControlPlaneUpgrade(controlPlane, ctx))
            write(HttpMethod.Post, C.ControlPlaneRollbackPath, C.ActionControlPlaneRollback, AutomationCeiling.Supervised, ctx => this.HandleControlPlaneRollback(controlPlane, ctx))
            // Governed, agent-callable status read (Autonomous): the same per-component status the console read serves, over
            // the automation catalogue so a least-privilege agent can diagnose a roll without any raw secret or internal API.
            write(HttpMethod.Post, C.ControlPlaneOrderStatusPath, C.ActionControlPlaneOrderStatus, AutomationCeiling.Autonomous, ctx => ctx.WriteJson(C.StatusOk, controlPlane.ComponentStatuses()))
        }
        // The capability reconcile loop's operations surface: the last reconcile pass per registered reconciler (kind,
        // when, its counts, and whether the pass itself errored). Ungoverned read, open to any operator; mounted only
        // when the loop is wired. Read-only — reconcilers run on the loop's own cadence, not on this request.
        const capabilities = this.options.Capabilities
        if (capabilities !== undefined)
        {
            read(C.CapabilitiesStatusPath, ctx => ctx.WriteJson(C.StatusOk, capabilities.Status()))
        }
        // The governed read of the edge's relay flight recorder: mounted only when the edge-diagnostics reader is
        // configured (PRAGMATIC_ADMIN_EDGE_URL set). An operator GET for the console, and the agent-callable Autonomous
        // action, both relay the edge's own payload-free reading; an unreachable edge is a bad gateway (502).
        const edgeRelayDiagnostics = this.options.EdgeRelayDiagnostics
        if (edgeRelayDiagnostics !== undefined)
        {
            read(C.EdgeRelayDiagnosticsPath, async ctx => ctx.WriteJson(C.StatusOk, await edgeRelayDiagnostics.Read()))
            write(HttpMethod.Post, C.EdgeRelayDiagnosticsPath, C.ActionControlPlaneEdgeRelayDiagnostics, AutomationCeiling.Autonomous, async ctx => ctx.WriteJson(C.StatusOk, await edgeRelayDiagnostics.Read()))
        }
        // Hive template library (templatized hives): the catalog of deployable templates and their sources. Reads are open
        // to any operator; every mutation is operator.full (write) and non-delegable (None) — platform admins author
        // templates and configure sources, agents do not (v1). Mounted only when the library is wired.
        const templates = this.options.Templates
        if (templates !== undefined)
        {
            read(C.TemplatesPath, ctx => ctx.WriteJson(C.StatusOk, templates.ListTemplates()))
            read(C.TemplatesPath + C.ItemSuffix, ctx => this.HandleGetTemplate(templates, ctx))
            // Governed, agent-callable catalogue read (Autonomous): the same template list the console read serves, over the
            // automation catalogue so a least-privilege agent can discover a deployable template (e.g. the proof-app) before
            // it calls platform.hive.deploy-template — read-only, no mutation, authoring stays operator.full + None.
            write(HttpMethod.Post, C.TemplatesCataloguePath, C.ActionTemplatesList, AutomationCeiling.Autonomous, ctx => ctx.WriteJson(C.StatusOk, templates.ListTemplates()))
            write(HttpMethod.Post, C.TemplatesPath, C.ActionTemplatesPublish, AutomationCeiling.None, ctx => this.HandlePublishTemplate(templates, ctx))
            write(HttpMethod.Delete, C.TemplatesPath + C.ItemSuffix, C.ActionTemplatesDelete, AutomationCeiling.None, ctx => this.HandleDeleteTemplate(templates, ctx))
            read(C.TemplateSourcesPath, ctx => ctx.WriteJson(C.StatusOk, templates.ListSources()))
            write(HttpMethod.Post, C.TemplateSourcesPath, C.ActionTemplateSourcesAdd, AutomationCeiling.None, ctx => this.HandleAddTemplateSource(templates, ctx))
            write(HttpMethod.Delete, C.TemplateSourcesPath + C.ItemSuffix, C.ActionTemplateSourcesRemove, AutomationCeiling.None, ctx => this.HandleRemoveTemplateSource(templates, ctx))
            write(HttpMethod.Post, C.TemplateSourcesPath + C.ItemSuffix + C.TemplateSourceEnabledSuffix, C.ActionTemplateSourcesSetEnabled, AutomationCeiling.None, ctx => this.HandleSetTemplateSourceEnabled(templates, ctx))
        }
        read(C.PoliciesPath, ctx => ctx.WriteJson(C.StatusOk, [...this.options.Deployments.AllPolicies()]))
        read(C.GatingAllPath, ctx => ctx.WriteJson(C.StatusOk, [...this.options.Deployments.AllGating()]))
        read(C.SelectionsPath, ctx => ctx.WriteJson(C.StatusOk, [...this.options.Deployments.AllSelections()]))
        read(C.RolloutsPath, ctx => this.HandleRollouts(ctx))
        read(C.FleetPath, ctx => ctx.WriteJson(C.StatusOk, this.BuildFleet()))
        // Sensitive: the `hive` sub-object carries registry.credentialRef (a sealed registry-credential reference); masked in the preview.
        // An ephemeral provision (body `tags` a disposable-only set AND a NEW tenant) runs Autonomous and borns the tenant
        // and hive with exactly those tags; the normal provision, and any provision onto an EXISTING tenant, stays
        // Supervised — an autonomous caller must not attach a hive to an existing (possibly production) tenant.
        write(HttpMethod.Post, C.ProvisionPath, C.ActionProvisionRun, AutomationCeiling.Supervised, ctx => this.HandleProvision(ctx), C.ParentTargetBodyBytes, [C.BodyFieldHive, C.ParentTargetCredentialKey], undefined, C.EphemeralProvisionVariants(C.ActionProvisionEphemeral))
        // Federated-parent IdP operators (always mounted so the catalogue is stable; the handler answers 409 when the seam is
        // off). Seed's `password` is masked in the audit preview. Both refuse the org-admin group in ParentIdpProvisioner.
        // All three accept an explicit per-call parent target (`parentTarget` + `parentTargetCredential`, the credential
        // masked in the preview) for a temporary+teardown tenant only; a request carrying one never takes the ephemeral
        // Autonomous variant, so it is always Supervised.
        write(HttpMethod.Post, C.OrgOperatorsPath, C.ActionOrgOperatorsSeed, AutomationCeiling.Supervised, ctx => this.HandleSeedOrgOperator(ctx), C.ParentTargetBodyBytes, [C.BodyFieldPassword, C.ParentTargetCredentialKey])
        write(HttpMethod.Post, C.OrgOperatorsTeardownPath, C.ActionOrgOperatorsTeardown, AutomationCeiling.Supervised, ctx => this.HandleTeardownOrgOperator(ctx), C.ParentTargetBodyBytes, [C.ParentTargetCredentialKey])
        // Federated-login e2e test setup (always mounted so the catalogue is stable; the handler answers 409 when its seam
        // is off). Every route is tenant-keyed and TagGovernance'd, code ceiling Autonomous: Autonomous on a
        // temporary/teardown test tenant, folded to Supervised on a production tenant. Register / deregister a confidential
        // OIDC login client in a tenant realm — the per-call tenant IdP target the on-hive harness supplies is masked in the
        // preview and the minted client secret is revealed once (NoStore), never stored. Seed / tear down a group-less
        // federated principal in the org parent realm (its minted password masked / revealed once). Deregister a tenant's
        // broker client at the org parent (teardown hygiene). The handlers also refuse (403) any tenant not both
        // temporary and teardown, so an autonomous call can only ever act for a disposable test tenant, never staff.
        write(HttpMethod.Post, C.TenantLoginClientsPath, C.ActionRealmRegisterLoginClient, AutomationCeiling.Autonomous, ctx => this.HandleRegisterLoginClient(ctx), C.ParentTargetBodyBytes, [C.IdpTargetCredentialKey], tenantMutate)
        // Mint the e2e RUNNER's service account in the tenant's own hive realm: register a private_key_jwt/JWKS machine
        // client (the harness supplies its own public key — no secret is minted) and grant it the realm roles it needs, so
        // a hands-free nightly run re-provisions the runner identity on each freshly-provisioned disposable hive. Carries
        // the per-call tenant IdP target exactly like register-login-client (the frontdoor holds no tenant realm admin
        // token); only for a disposable tenant tagged `temporary` (minting a client is churn).
        write(HttpMethod.Post, C.TenantRealmServiceAccountsPath, C.ActionRealmRegisterServiceAccount, AutomationCeiling.Autonomous, ctx => this.HandleRegisterServiceAccount(ctx), C.ParentTargetBodyBytes, [C.IdpTargetCredentialKey], tenantMutate)
        write(HttpMethod.Delete, C.TenantLoginClientPath, C.ActionRealmDeregisterLoginClient, AutomationCeiling.Autonomous, ctx => this.HandleDeregisterLoginClient(ctx), C.ParentTargetBodyBytes, [C.IdpTargetCredentialKey], tenantDelete)
        // Reset the tenant realm's Owner (break-glass) password against the tenant's own hive IdP (the per-call target the
        // on-hive harness supplies, masked in the preview), revealing the fresh password once (NoStore), never stored. The
        // frontdoor holds no tenant realm admin token, so this carries the target exactly like register-login-client — and
        // so it is the hosted-realm counterpart of platform.tenant.reset-owner-password (which resets a control-plane-managed
        // IdP). TagGovernance(Mutate) + the DisposableTenant handler check confine it to a temporary+teardown test tenant.
        write(HttpMethod.Post, C.TenantRealmOwnerPasswordPath, C.ActionRealmResetOwnerPassword, AutomationCeiling.Autonomous, ctx => this.HandleResetTenantRealmOwnerPassword(ctx), C.ParentTargetBodyBytes, [C.IdpTargetCredentialKey], tenantMutate)
        // Read back the tenant's own IdP admin target + credential from its serving hive (sealed Secrets over ApiKubectl),
        // so the hands-free fed-login runner can assemble the FederationPlan it otherwise reconstructs host-side. Reveals the
        // credential once (NoStore), audit note masked. TagGovernance(Mutate) + DisposableTenant(Temporary) confine it to a
        // disposable test tenant, so an autonomous call can never read a production tenant's IdP admin credential.
        write(HttpMethod.Post, C.TenantRealmTargetPath, C.ActionRealmReadTarget, AutomationCeiling.Autonomous, ctx => this.HandleReadTenantRealmTarget(ctx), undefined, undefined, tenantMutate)
        // Federate a hosted tenant against the control plane's CONFIGURED org parent — the governed path for a tenant created
        // hosted (create + placement), whose realm the new-tenant provision federation never reached. It registers a broker
        // client at the REAL org parent (the configured seam, not a per-call target that policy blocks from production), so it
        // carries more weight than the login-client / seed / reset actions above; but like them its code ceiling is
        // Autonomous, folded by TagGovernance
        // (tenantMutate): Autonomous on a disposable (temporary) test tenant — a low ceiling for disposable infrastructure —
        // and folded to Supervised on a production tenant. DisposableTenant(Temporary) still confines it to a temporary test
        // tenant, and the broker secret is sealed, never returned. Takes no body: the seam is the control plane's own.
        write(HttpMethod.Post, C.TenantFederatePath, C.ActionTenantFederate, AutomationCeiling.Autonomous, ctx => this.HandleFederateTenant(ctx), undefined, undefined, tenantMutate)
        write(HttpMethod.Post, C.TenantOrgPrincipalPath, C.ActionOrgPrincipalSeed, AutomationCeiling.Autonomous, ctx => this.HandleSeedOrgPrincipal(ctx), undefined, [C.BodyFieldPassword], tenantMutate)
        write(HttpMethod.Delete, C.TenantOrgPrincipalItemPath, C.ActionOrgPrincipalTeardown, AutomationCeiling.Autonomous, ctx => this.HandleTeardownOrgPrincipal(ctx), undefined, undefined, tenantDelete)
        write(HttpMethod.Delete, C.TenantBrokerClientPath, C.ActionTenantDeregisterBroker, AutomationCeiling.Autonomous, ctx => this.HandleDeregisterBroker(ctx), undefined, undefined, tenantDelete)
        // Orphan-broker cleanup (Tz29k): remove a broker client an org parent realm still holds after its disposable test
        // tenant was deleted. There is no tenant record left to tag-govern, so this is NOT TagGovernance'd; Autonomous is
        // made safe instead by two independent handler guards (reserved disposable-test id prefix + no live tenant), so an
        // autonomous call can only ever remove a `broker-<e2e-…>` whose tenant is already gone — never a live or production
        // broker, staff's included. Always mounted (stable catalogue); the handler answers 409 when the seam is off.
        write(HttpMethod.Delete, C.OrgBrokerClientPath, C.ActionOrgBrokerDeregisterOrphan, AutomationCeiling.Autonomous, ctx => this.HandleDeregisterOrphanBroker(ctx))
        // Platform records.
        // Clients are read-only: the clients ledger owns them (operators never type commercial facts into the console).
        for (const resource of Object.values(PlatformResource))
        {
            const collection = C.ResourcePrefix + resource
            read(collection, async ctx => ctx.WriteJson(C.StatusOk, await this.ListPlatform(resource)))
            read(collection + C.ItemSuffix, ctx => this.HandleGetPlatform(resource, ctx))
            if (resource !== PlatformResource.Clients)
            {
                const isTenant = resource === PlatformResource.Tenants
                const createId = isTenant ? C.ActionTenantCreate : C.ActionHiveCreate
                const deleteId = isTenant ? C.ActionTenantDelete : C.ActionHiveDelete
                // Hive create carries registry.credentialRef at top-level `registry`; a tenant create carries no secret.
                const createSensitive = isTenant ? undefined : [C.BodyFieldRegistry]
                // Tenant create: Supervised by default (a production tenant); the ephemeral variant (disposable-only `tags`)
                // is Autonomous and borns a NEW throwaway tenant. Hive create stays Supervised for a service principal: an
                // autonomous caller must not attach a hive to an arbitrary (possibly production) tenant — the autonomous
                // create path is an ephemeral provision of a new tenant, or the owner-ruled placement request. A hive is
                // still born tagged when a request carries disposable `tags` (object-tag ceilings, B-tag-2).
                const createVariants = isTenant ? C.EphemeralCreateVariants(C.ActionTenantCreateEphemeral) : undefined
                write(HttpMethod.Post, collection, createId, AutomationCeiling.Supervised, ctx => this.HandleCreatePlatform(resource, ctx), undefined, createSensitive, undefined, createVariants)
                // Delete is TagGovernance(Delete): Autonomous only on a teardown-tagged object, Supervised on production.
                write(HttpMethod.Delete, collection + C.ItemSuffix, deleteId, AutomationCeiling.Autonomous, ctx => this.HandleDeletePlatform(resource, ctx), undefined, undefined, isTenant ? tenantDelete : hiveDelete)
            }
        }
        // One-call cascading teardown of a tenant: a first-class catalogued action so an automation client (pragmatic-act)
        // can drive it — the delete route's ?cascade=true is a query flag the catalogue can't carry, so agents could not
        // reach it (agentic-actions gap). POST /api/tenants/:id/teardown runs the same cascade (environments → hive →
        // tenant). Code ceiling Autonomous, TagGovernance(Delete) on the tenant: Autonomous on a teardown-tagged
        // (disposable) tenant, Supervised on production, exactly like platform.tenant.delete.
        write(HttpMethod.Post, C.TenantTeardownPath, C.ActionTenantTeardown, AutomationCeiling.Autonomous, ctx => this.HandleTeardownTenant(ctx), undefined, undefined, tenantDelete)
        // Tenant rollout, policy, owner and email domains.
        read(C.TenantManifestsPath, ctx => ctx.WriteJson(C.StatusOk, [...this.options.Deployments.AdoptableForTenant(ctx.Param(C.IdParam))]))
        // Tenant churn (gating) is TagGovernance(Mutate): Autonomous on a temporary tenant, Supervised on production.
        write(HttpMethod.Post, C.TenantGatingPath, C.ActionGatingSet, AutomationCeiling.Autonomous, ctx => this.HandleGate(ctx), undefined, undefined, tenantMutate)
        write(HttpMethod.Delete, C.TenantGatingVersionPath, C.ActionGatingUnset, AutomationCeiling.Autonomous, ctx => this.HandleUngate(ctx), undefined, undefined, tenantMutate)
        write(HttpMethod.Post, C.TenantOwnerPasswordPath, C.ActionTenantResetOwnerPassword, AutomationCeiling.None, ctx => this.HandleOwnerPasswordReset(ctx))
        const placements = this.options.Placements
        if (placements !== undefined)
        {
            // An operator or governed automation requests a hosted hive for the tenant (the capability the customer
            // enrolment flow has always had). Autonomous, by the owner's ruling (2026-12-17): the e2e program places and
            // enrols its hive unattended in nightly builds. The call is still audited and entitlement-bounded (enrol-hive
            // against the tenant's own plan, the client hold cascading), and a runtime policy can lower it (globally or
            // per client) if a tighter default is ever wanted.
            write(HttpMethod.Post, C.TenantPlacementPath, C.ActionPlacementRequest, AutomationCeiling.Autonomous, ctx => this.HandleRequestPlacement(placements, ctx))
        }
        // D1 reconcile: open an existing tenant's commercial record in the clients ledger. Mounted only when the ledger
        // link is configured; off, the route is absent, exactly as a created tenant is then left unregistered.
        const ledger = this.options.Ledger
        if (ledger !== undefined)
        {
            write(HttpMethod.Post, C.TenantLedgerRegisterPath, C.ActionTenantRegisterLedger, AutomationCeiling.Autonomous, ctx => this.HandleRegisterTenantInLedger(ledger, ctx), undefined, undefined, tenantMutate)
        }
        this.AddPolicyRoutes(write, C.TenantPolicyPrefix, C.TenantPolicyArea, false)
        this.AddPolicyRoutes(write, C.HivePolicyPrefix, C.HivePolicyArea, true)
        const domains = this.options.EmailDomains
        if (domains !== undefined)
        {
            read(C.TenantEmailDomainsPath, ctx => this.HandleEmailDomainsReport(ctx, domains))
            // Email-domain churn is TagGovernance(Mutate) on the tenant: Autonomous on a temporary tenant, Supervised on production.
            write(HttpMethod.Put, C.TenantEmailDomainsPath, C.ActionEmailDomainsSet, AutomationCeiling.Autonomous, ctx => this.HandleSetEmailDomains(ctx, domains), TenantEmailDomainsLimits.MaxBodyBytes, undefined, tenantMutate)
            for (const action of Object.values(EmailDomainAction))
            {
                write(HttpMethod.Post, C.TenantEmailDomainsPath + C.PathSeparator + action, C.EmailDomainActionPrefix + action, AutomationCeiling.Autonomous, ctx => this.HandleEmailDomainAction(ctx, domains, action), TenantEmailDomainsLimits.MaxBodyBytes, undefined, tenantMutate)
            }
        }
        // Hives.
        read(C.HiveRolloutPath, ctx => this.HandleHiveRollout(ctx))
        read(C.HiveHealthPath, ctx => this.HandleHiveHealth(ctx))
        read(C.HiveObservationsPath, ctx => this.HandleHiveObservations(ctx))
        read(C.HiveLedgerPath, ctx => this.HandleHiveLedger(ctx))
        // Hive console churn is TagGovernance(Mutate): Autonomous on a temporary hive, Supervised on production.
        write(HttpMethod.Put, C.HiveConsolePath, C.ActionHiveInstallConsole, AutomationCeiling.Autonomous, ctx => this.HandleSetHiveConsole(ctx), undefined, undefined, hiveMutate)
        write(HttpMethod.Delete, C.HiveConsolePath, C.ActionHiveRemoveConsole, AutomationCeiling.Autonomous, ctx => this.HandleRemoveHiveConsole(ctx), undefined, undefined, hiveMutate)
        // Object tags (object-tag ceilings, B-tag-2): set a tenant's / hive's / environment's automation tags. The code
        // ceiling is Autonomous (the tag-max) and the route is TagGovernance(Mutate), so re-tagging an object already
        // tagged test runs autonomously, but set-tags on a production (untagged) object folds to Supervised; the handler
        // additionally requires a justification (reason) to lower a production object's protection.
        write(HttpMethod.Put, C.TenantTagsPath, C.ActionTenantSetTags, AutomationCeiling.Autonomous, ctx => this.HandleSetTenantTags(ctx), undefined, undefined, tenantMutate)
        write(HttpMethod.Put, C.HiveTagsPath, C.ActionHiveSetTags, AutomationCeiling.Autonomous, ctx => this.HandleSetHiveTags(ctx), undefined, undefined, hiveMutate)
        const environmentTags = this.options.EnvironmentTags
        if (environmentTags !== undefined)
        {
            write(HttpMethod.Put, C.EnvironmentTagsPath, C.ActionEnvironmentSetTags, AutomationCeiling.Autonomous, ctx => this.HandleSetEnvironmentTags(environmentTags, ctx), undefined, undefined, envMutate)
        }
        // Hosts (C5.1).
        this.options.Hosts?.Register((pattern, handler) => read(pattern, handler), (method, pattern, actionId, ceiling, handler) => write(method, pattern, actionId, ceiling, handler))
        this.options.Intents?.Register(table)
        this.options.Registry?.Register(table)
        // Environments and graphs.
        read(C.EnvironmentsPath, async ctx => ctx.WriteJson(C.StatusOk, (await this.options.Service.ListReconciled()).map(r => EnvironmentDtoMapper.ToDto(r))))
        // Create a RUNTIME environment on a disposable test tenant's hive, by issuing a signed create-environment intent
        // the hive applies (environment-intent-applier → runtime-postgres): the platform plane's governed counterpart of
        // the customer API's RequestEnvironment, for autonomous disposable-tenant e2e. Code ceiling Autonomous, folded by
        // tenantMutate — Autonomous on a temporary tenant, Supervised on production — and the DisposableTenant handler
        // check confines it to a temporary test tenant, so an autonomous caller can only ever create one on throwaway
        // infrastructure, never staff's. Mounted only when the intent routes are configured (a pulls-managed fleet).
        const envIntents = this.options.Intents
        if (envIntents !== undefined)
        {
            write(HttpMethod.Post, C.TenantEnvironmentPath, C.ActionEnvironmentCreate, AutomationCeiling.Autonomous, ctx => this.HandleCreateEnvironment(envIntents, ctx), undefined, undefined, tenantMutate)
            // Deploy a template instance onto a hive (templatized hives): the generalised deploy. Code ceiling Autonomous,
            // folded by hiveMutate with the target hive's tags — Autonomous onto a disposable hive, Supervised onto an
            // untagged/production one — exactly like platform.environment.create above. The ceiling follows the TARGET's
            // disposability, NOT the template's declared tier, so EVERY template (the engine or a plain app) deploys
            // autonomously onto disposable infrastructure and supervised onto production. The handler validates the body
            // (unknown template 404, bad parameter 400), so no fail-closed floor is needed. Mounted only when BOTH the
            // template library and the intent routes are wired.
            if (templates !== undefined)
            {
                write(HttpMethod.Post, C.HiveDeployTemplatePath, C.ActionHiveDeployTemplate, AutomationCeiling.Autonomous, ctx => this.HandleDeployTemplate(templates, envIntents, ctx), undefined, undefined, hiveMutate)
                // Delete a deployed template instance (undeploy its components). TagGovernance(Delete) on the hive: an
                // agent tears a workload off a disposable hive autonomously, a production one is supervised. The engine
                // template is refused 409 (torn down through the tenant/hive teardown cascade, not this action).
                write(HttpMethod.Post, C.HiveUndeployTemplatePath, C.ActionInstanceDelete, AutomationCeiling.Autonomous, ctx => this.HandleDeleteInstance(templates, envIntents, ctx), undefined, undefined, hiveDelete)
            }
            // Create a graph in one of the tenant's environments, the same governed way: a hosted hive's environments and
            // their graphs live on its own in-cluster console (the platform plane is never their Owner — a graph-create
            // against the platform plane's own environment registry 404s), so a signed create-graph intent the hive
            // forwards to its console creates it there (environment-intent-applier → the environment's graph store).
            // Tenant-keyed and TagGovernance(Mutate): Autonomous on a temporary tenant, Supervised on production, so the
            // graph's disposability follows its tenant's. Mounted only when the intent routes are configured.
            write(HttpMethod.Post, C.TenantGraphsPath, C.ActionGraphsCreate, AutomationCeiling.Autonomous, ctx => this.HandleRequestGraph(envIntents, ctx), undefined, undefined, tenantMutate)
        }
        read(C.LoadedGraphPath, async ctx => ctx.WriteJson(C.StatusOk, await this.options.Graphs.GetLoaded(ctx.Param(C.EnvParam))))
        read(C.GraphsPath, async ctx => ctx.WriteJson(C.StatusOk, await this.options.Graphs.List(ctx.Param(C.EnvParam))))
        // Graph create is a tenant-keyed create-graph intent (above), so the hosted hive's own console creates it; the
        // platform plane is never an environment's Owner. Delete/promote on the environment stay TagGovernance on the
        // environment (Mutate/Delete) — Autonomous on a temporary/teardown environment, Supervised on production.
        read(C.GraphPath, async ctx => ctx.WriteJson(C.StatusOk, await this.options.Graphs.Get(ctx.Param(C.EnvParam), ctx.Param(C.GraphParam))))
        write(HttpMethod.Delete, C.GraphPath, C.ActionGraphsDelete, AutomationCeiling.Autonomous, ctx => this.HandleDeleteGraph(ctx), undefined, undefined, envDelete)
        write(HttpMethod.Post, C.PromotePath, C.ActionGraphsPromote, AutomationCeiling.Autonomous, ctx => this.HandlePromote(ctx), undefined, undefined, envMutate)
        // Automation surface (Lane C2): the action catalogue, the runtime policy + kill switch and the approval queue, over
        // this console's gate. Its policy-set / approve / refuse mutations are catalogued None (Bucket 2), so the gate keeps
        // every service principal out of them; the owner manages them from an operator.full human session.
        if (this.options.Automation !== undefined)
        {
            new AutomationEndpoint(this.options.Automation, { Console: CatalogueConsole.Platform, Resolver: { AppRole: full } }).Register(table)
            // Group approvals (Lane C2): one human approval over a frozen, ordered set of this console's catalogued
            // actions, redeemed once to run each in order. The dispatcher runs each item through this same table, as the
            // service principal, auditing it as agent:<id> with the group id. Approve/refuse are None (human-only); queue
            // and redeem are the service principal's own, Autonomous — the governance is the group's single approval.
            const dispatcher = new RouteGroupDispatcher(table, this.audit, this.authorizer)
            const groups = new GroupApprovalGate(
                this.options.GroupApprovals ?? new InMemoryGroupApprovalRepository(),
                dispatcher,
                dispatcher,
                this.options.Automation,
                { Console: CatalogueConsole.Platform })
            new GroupApprovalEndpoint(groups, this.options.Automation, { Console: CatalogueConsole.Platform, Resolver: { AppRole: full } }).Register(table)
        }
        return table
    }

    /** The per-mutation variants of the operators-mutate route: one per OperatorMutation value, keyed on the `:mutation`
     *  path param, each the None-ceilinged variant id. The route's own id/ceiling is the fallback for an unknown value. */
    private static OperatorMutationVariants(): readonly ActionVariant[]
    {
        return [...ControlPlaneHost.OperatorMutationActions].map(([mutation, actionId]) => ({
            ActionId: actionId,
            Ceiling: AutomationCeiling.None,
            Applies: (probe: ActionProbe) => probe.Params.get(ControlPlaneHost.MutationParam) === mutation,
        }))
    }

    /** The ephemeral-create variant of a create/provision route (object-tag ceilings, B-tag-2): when the body's `tags`
     *  field is a disposable-only set (temporary and/or teardown, never production), the create is Autonomous under
     *  `actionId`. The handler births the object with exactly those tags, so an autonomous create can only ever make a
     *  throwaway object; any other body (no tags, a production tag, an unknown tag) falls through to the route's own
     *  Supervised create of a production object. */
    private static EphemeralCreateVariants(actionId: string): readonly ActionVariant[]
    {
        return [{
            ActionId: actionId,
            Ceiling: AutomationCeiling.Autonomous,
            Applies: (probe: ActionProbe) => probe.Body !== undefined && ControlPlaneHost.DisposableOnly(ControlPlaneHost.ParseObjectTags(probe.Body[ControlPlaneHost.TagsKey])),
        }]
    }

    /** The ephemeral-provision variant: like EphemeralCreateVariants, but Autonomous only when the provision also borns a
     *  NEW tenant (`tenant.existing` not true). A provision onto an existing tenant stays Supervised, so an autonomous
     *  caller can never attach a disposable hive to an existing (possibly production) tenant — the autonomous create path
     *  only ever makes a brand-new throwaway tenant and its hive (object-tag ceilings, B-tag-2). */
    private static EphemeralProvisionVariants(actionId: string): readonly ActionVariant[]
    {
        return [{
            ActionId: actionId,
            Ceiling: AutomationCeiling.Autonomous,
            Applies: (probe: ActionProbe) =>
            {
                if (probe.Body === undefined || !ControlPlaneHost.DisposableOnly(ControlPlaneHost.ParseObjectTags(probe.Body[ControlPlaneHost.TagsKey])))
                {
                    return false
                }
                // A supplied parent target is Supervised for now: the autonomous path always uses the control plane's own parent.
                if (ControlPlaneHost.ParentTargetRequested(probe.Body))
                {
                    return false
                }
                const tenant = probe.Body[ControlPlaneHost.BodyFieldTenant]
                return ControlPlaneHost.IsObject(tenant) && tenant[ControlPlaneHost.ExistingKey] !== true
            },
        }]
    }

    /** The Autonomous variant of the deploy-template route (templatized hives, phase 3a): it applies when the body names a
     *  template whose defaultTier is Autonomous, lifting the deploy from the route's Supervised base to Autonomous — which
     *  the route's hiveMutate TagGovernance then folds (Min) with the target hive's tags. So an autonomous-tier template
     *  lets the target decide (disposable → autonomous, untagged/production → supervised); a supervised-tier or unknown
     *  template matches no variant and stays at the Supervised base (the fail-closed floor). The tier is the deploy's
     *  code-ceiling equivalent, not "always autonomous". */
    /** The object tags named by a request's `tags` field: an array in which every entry is a known ObjectTag, with no
     *  contradictory production + temporary/teardown combination, deduplicated. undefined when the field is absent, not an
     *  array, holds an unknown value, or combines production with a test tag. An empty array is a valid (untag) request. */
    private static ParseObjectTags(value: unknown): readonly ObjectTag[] | undefined
    {
        if (!Array.isArray(value))
        {
            return undefined
        }
        const tags: ObjectTag[] = []
        for (const entry of value)
        {
            const tag = ObjectTags.Parse(entry)
            if (tag === undefined)
            {
                return undefined
            }
            if (!tags.includes(tag))
            {
                tags.push(tag)
            }
        }
        if (tags.includes(ObjectTag.Production) && tags.length > 1)
        {
            return undefined
        }
        return tags
    }

    /** Whether a parsed tag set is a non-empty disposable-only set: at least one tag, no production, nothing but temporary
     *  and/or teardown. undefined (an invalid `tags` field) is not disposable. */
    private static DisposableOnly(tags: readonly ObjectTag[] | undefined): boolean
    {
        return tags !== undefined && tags.length > 0 && !tags.includes(ObjectTag.Production)
            && tags.every(tag => tag === ObjectTag.Temporary || tag === ObjectTag.Teardown)
    }

    /** Whether a tag change lowers a production object's protection: the object is production now (untagged, or tagged
     *  production) and the requested set makes it disposable. This is the change the set-tags handler refuses without a
     *  justification — you can freely tag a test object, but never silently convert a production object into a throwaway. */
    private static LowersProduction(current: readonly ObjectTag[], next: readonly ObjectTag[]): boolean
    {
        const currentIsProduction = current.length === 0 || current.includes(ObjectTag.Production)
        return currentIsProduction && ControlPlaneHost.DisposableOnly(next)
    }

    /** The release-policy routes under `prefix` (a tenant's or, resolved to its tenant, a hive's); `area` is the policy
     *  action-id prefix (platform.tenant-policy. or platform.hive-policy.). Each is release-policy churn, so its code
     *  ceiling is Autonomous and it is TagGovernance(Mutate) on the tenant (or the hive): Autonomous on a temporary object,
     *  Supervised on production (object-tag ceilings, B-tag-2). */
    private AddPolicyRoutes(write: (method: HttpMethod, pattern: string, actionId: string, ceiling: AutomationCeiling, handler: (ctx: RequestContext) => Promise<void>, bodyLimit?: number, sensitive?: readonly string[], tagGovernance?: ObjectTagGovernance) => void, prefix: string, area: string, forHive: boolean): void
    {
        const C = ControlPlaneHost
        const mutate: ObjectTagGovernance = { Kind: forHive ? ObjectKind.Hive : ObjectKind.Tenant, Param: C.IdParam, Impact: ObjectImpact.Mutate }
        write(HttpMethod.Put, prefix + PolicySetting.Channels, area + C.PolicyVerbSetChannels, AutomationCeiling.Autonomous, ctx => this.HandlePolicy(ctx, forHive, PolicySetting.Channels, true), undefined, undefined, mutate)
        write(HttpMethod.Put, prefix + PolicySetting.MinVersion, area + C.PolicyVerbSetMinVersion, AutomationCeiling.Autonomous, ctx => this.HandlePolicy(ctx, forHive, PolicySetting.MinVersion, true), undefined, undefined, mutate)
        write(HttpMethod.Delete, prefix + PolicySetting.MinVersion, area + C.PolicyVerbClearMinVersion, AutomationCeiling.Autonomous, ctx => this.HandlePolicy(ctx, forHive, PolicySetting.MinVersion, false), undefined, undefined, mutate)
        write(HttpMethod.Post, prefix + PolicySetting.Hold, area + C.PolicyVerbSetHold, AutomationCeiling.Autonomous, ctx => this.HandlePolicy(ctx, forHive, PolicySetting.Hold, true), undefined, undefined, mutate)
        write(HttpMethod.Delete, prefix + PolicySetting.Hold, area + C.PolicyVerbClearHold, AutomationCeiling.Autonomous, ctx => this.HandlePolicy(ctx, forHive, PolicySetting.Hold, false), undefined, undefined, mutate)
    }

    // ---- The operator's session -------------------------------------------------------------------------------------

    private static RoleWire(role: OperatorRole): string
    {
        return role === OperatorRole.Full ? ControlPlaneHost.RoleFullWire : ControlPlaneHost.RoleReadOnlyWire
    }

    /** The signed-in operator of a Session route. */
    private static Who(ctx: RequestContext): OperatorPrincipal
    {
        return OperatorRoleClaims.PrincipalOf(ctx.RequireSession())
    }

    /**
     * GET /api/session: the signed-in operator as the app-host session answer `{ subject, claims }` (claims `email`,
     * `app_roles`, `amr`, refreshed from the operator's account by the gate), or 401. Public, so it never refuses earlier.
     */
    private HandleSession(ctx: RequestContext): void
    {
        CacheControl.NoStore(ctx.Response)
        if (ctx.Session === null)
        {
            ctx.WriteJson(ControlPlaneHost.StatusUnauthorized, { error: ControlPlaneHost.UnauthenticatedMessage })
            return
        }
        ctx.WriteJson(ControlPlaneHost.StatusOk, { [ControlPlaneHost.SubjectField]: ctx.Session.Subject, [ControlPlaneHost.ClaimsField]: ctx.Session.Claims.ToJson() })
    }

    /** GET /api/session/methods: how operators may sign in, `{ staff }` (the realm's OIDC sign-in is on); the break-glass
     *  password is always offered. Public: the sign-in page asks before anyone is signed in. */
    private HandleSessionMethods(ctx: RequestContext): void
    {
        CacheControl.NoStore(ctx.Response)
        ctx.WriteJson(ControlPlaneHost.StatusOk, { [ControlPlaneHost.StaffField]: this.options.OperatorSignIn !== undefined })
    }

    /** POST /api/logout: ends the cookie's session (if any) and its event sockets, clears the cookie. Public, so a stale cookie can still sign out. */
    private async HandleLogout(ctx: RequestContext): Promise<void>
    {
        JsonApi.Drain(ctx.Request)
        const token = this.gate.Token(ctx.Request)
        if (token !== null)
        {
            try
            {
                await this.sessions.Store.Revoke(token)
            }
            catch
            {
                // Refused in this process anyway (the store fails closed); the token is never logged.
            }
            this.registry.CloseToken(SessionStore.DigestOf(token))
        }
        ctx.Response.setHeader(ControlPlaneHost.SetCookieHeader, this.sessions.Cookie.BuildClearing())
        ctx.WriteJson(ControlPlaneHost.StatusOk, { ok: true })
    }

    /**
     * POST /api/session/password: the signed-in operator changes their own password. The identity is the session's, never
     * the body's. Throttled per (email, client address) through the sign-in throttle (a wrong current password is a password
     * guess); the attempt is counted at the gate, as sign-in counts it. On success the session store's Rotate ends every
     * session of the operator, the caller's own included, and hands the caller a fresh one, so the request making the change
     * stays signed in while every other session (and its live sockets) is cut. A wrong current password is 403, not 401: 401
     * means "your session is gone" to the portal. Every reply is no-store; no password is ever echoed, logged or audited
     * (the audit records the path and status only).
     */
    private async HandleChangeOwnPassword(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        CacheControl.NoStore(ctx.Response)
        const token = this.gate.Token(ctx.Request)
        const session = ctx.RequireSession()
        if (token === null)
        {
            JsonApi.Drain(ctx.Request)
            ctx.WriteJson(C.StatusUnauthorized, { error: C.UnauthenticatedMessage })
            return
        }
        if (OperatorRoleClaims.IsStaffSession(session))
        {
            // A staff operator has no password here: their realm owns it.
            JsonApi.Drain(ctx.Request)
            ctx.WriteJson(C.StatusConflict, { error: C.StaffPasswordMessage })
            return
        }
        const who = OperatorRoleClaims.PrincipalOf(session)
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const current = body[C.CurrentPasswordField]
        const next = body[C.NewPasswordField]
        const confirm = body[C.ConfirmPasswordField]
        if (typeof current !== 'string' || current.length === 0 || typeof next !== 'string')
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.PasswordFieldsMessage })
            return
        }
        if (next.length < C.MinOperatorPasswordLength)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.WeakPasswordMessage })
            return
        }
        if (confirm !== undefined && confirm !== next)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.PasswordMismatchMessage })
            return
        }
        if (next === current)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.SamePasswordMessage })
            return
        }
        // One change per operator at a time: a second one's rotate would end the first's fresh session.
        if (this.passwordChanges.has(who.principalId))
        {
            ctx.WriteJson(C.StatusConflict, { error: C.PasswordChangeBusyMessage })
            return
        }
        this.passwordChanges.add(who.principalId)
        try
        {
            await this.ChangeOwnPasswordFor(ctx, who, token, session.Id, current, next)
        }
        finally
        {
            this.passwordChanges.delete(who.principalId)
        }
    }

    /** The throttled verify + change + session rotate of HandleChangeOwnPassword, run while the operator's in-flight guard is held. */
    private async ChangeOwnPasswordFor(ctx: RequestContext, who: OperatorPrincipal, token: string, sessionId: string, current: string, next: string): Promise<void>
    {
        const C = ControlPlaneHost
        const gate = await this.sessions.LoginThrottle.Attempt(who.email, ctx.ClientAddress)
        if (!gate.Allowed)
        {
            ctx.Response.setHeader(C.RetryAfterHeader, String(gate.RetryAfterSeconds()))
            ctx.WriteJson(C.StatusTooManyRequests, { error: C.TooManyPasswordAttemptsMessage })
            return
        }
        // The caller's session is shielded from the socket sweep until its sockets have moved to the fresh session: a sweep
        // running between the rotate and the Rekey would otherwise find it ended and close the caller's socket.
        this.protectedSessions.add(sessionId)
        let changed = false
        let fresh: { Token: string; Session: { Id: string; ExpiresAt: Date } } | null = null
        let otherSessionsEnded = true
        try
        {
            changed = await this.options.Operator.ChangeOwnPassword(who.principalId, current, next)
            if (changed)
            {
                const outcome = await this.RotateAfterPasswordChange(token, who.principalId)
                fresh = outcome.fresh
                otherSessionsEnded = outcome.otherSessionsEnded
                if (fresh !== null)
                {
                    this.registry.Rekey(sessionId, fresh.Session.Id)
                }
            }
        }
        finally
        {
            this.protectedSessions.delete(sessionId)
        }
        if (!changed)
        {
            ctx.WriteJson(C.StatusForbidden, { error: C.WrongCurrentPasswordMessage })
            return
        }
        await this.sessions.LoginThrottle.Succeeded(who.email, ctx.ClientAddress)
        // Every other socket of the operator held an ended session and closes now.
        await this.CloseRevokedSockets()
        if (fresh !== null)
        {
            ctx.Response.setHeader(C.SetCookieHeader, this.sessions.Cookie.Build(fresh.Token, fresh.Session.ExpiresAt))
        }
        // Sessions left un-ended are the warning that matters most (the caller's own is refused in this process anyway).
        const warning = !otherSessionsEnded ? C.OthersNotEndedWarning : (fresh === null ? C.SignInAgainWarning : undefined)
        ctx.WriteJson(C.StatusOk, { ok: true, otherSessionsEnded, ...(warning === undefined ? {} : { warning }) })
    }

    /**
     * After a completed password change: the session store's Rotate (every session of the operator ends, the caller gets one
     * fresh session, atomically). When the rotate cannot be written, every session of the operator is ended instead (the
     * caller signs in again); when even that cannot be written, the store refuses them in this process anyway and the
     * answer says the other sessions could not be signed out.
     */
    private async RotateAfterPasswordChange(token: string, principalId: string): Promise<{ fresh: { Token: string; Session: { Id: string; ExpiresAt: Date } } | null; otherSessionsEnded: boolean }>
    {
        try
        {
            const fresh = await this.sessions.Store.Rotate(token)
            if (fresh !== null)
            {
                return { fresh, otherSessionsEnded: true }
            }
        }
        catch
        {
            // The rotate was not written: fall back to ending every session of the operator.
        }
        try
        {
            await this.sessions.Store.RevokeSubject(principalId)
            return { fresh: null, otherSessionsEnded: true }
        }
        catch
        {
            return { fresh: null, otherSessionsEnded: false }
        }
    }

    // ---- Operators ----------------------------------------------------------------------------------------------------

    private async HandleListOperators(ctx: RequestContext): Promise<void>
    {
        const roster = await this.options.Operator.ListOperators()
        ctx.WriteJson(ControlPlaneHost.StatusOk, roster.map(o => ({ email: o.email, role: ControlPlaneHost.RoleWire(o.role), disabled: o.disabled })))
    }

    /** GET /api/operators/staff: the operators who signed in through the realm (principal, email, role, sign-ins, disabled). */
    private async HandleListStaffOperators(ctx: RequestContext): Promise<void>
    {
        const roster = this.options.StaffOperators === undefined ? [] : await this.options.StaffOperators.List()
        ctx.WriteJson(ControlPlaneHost.StatusOk, roster)
    }

    /**
     * POST /api/operators/staff/disabled `{ principal, disabled }`: disables (or enables) a staff operator here, whatever
     * the realm says; disabling ends their sessions and live sockets at once. An operator cannot disable themselves (409).
     */
    private async HandleStaffOperatorDisabled(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const principal = body.principal
        if (typeof principal !== 'string' || principal.trim().length === 0 || typeof body.disabled !== 'boolean')
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.StaffPrincipalMessage })
            return
        }
        if (body.disabled && C.Who(ctx).principalId === principal)
        {
            throw new OperatorSelfLockoutError()
        }
        const directory = this.options.StaffOperators
        if (directory === undefined || !(await directory.SetDisabled(principal, body.disabled)))
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.StaffUnknownMessage })
            return
        }
        if (body.disabled)
        {
            await this.sessions.Store.RevokeSubject(principal)
            await this.CloseRevokedSockets()
        }
        ctx.WriteJson(C.StatusOk, {})
    }

    /** The password is never echoed. */
    private async HandleCreateOperator(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        if (this.RefusesStaff(ctx))
        {
            return
        }
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const role = typeof body.role === 'string' ? C.OperatorRoles.get(body.role) : undefined
        if (typeof body.email !== 'string' || !C.PlausibleEmail(body.email) || typeof body.password !== 'string'
            || body.password.length < C.MinOperatorPasswordLength || role === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.OperatorFieldsMessage })
            return
        }
        await this.options.Operator.CreateOperator(body.email, body.password, role)
        ctx.WriteJson(C.StatusCreated, { email: body.email })
    }

    /** POST /api/operators/(role|password-reset|disabled|revoke-sessions): one operator mutation as the session actor. */
    private async HandleOperatorMutation(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        if (this.RefusesStaff(ctx))
        {
            return
        }
        const mutation = ctx.Param(C.MutationParam)
        if (!(Object.values(OperatorMutation) as string[]).includes(mutation))
        {
            JsonApi.Drain(ctx.Request)
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return
        }
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (typeof body.email !== 'string' || body.email.trim().length === 0)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.OperatorEmailMessage })
            return
        }
        const email = body.email
        const who = C.Who(ctx)
        const operator = this.options.Operator
        switch (mutation as OperatorMutation)
        {
            case OperatorMutation.PasswordReset:
            {
                // The reset ends every session of the target (the caller's own too when they reset themselves); their live
                // event sockets close with them.
                const password = await operator.ResetOperatorPassword(email)
                await this.CloseRevokedSockets()
                CacheControl.NoStore(ctx.Response)
                ctx.WriteJson(C.StatusOk, { password })
                return
            }
            case OperatorMutation.RevokeSessions:
                await operator.RevokeOperatorSessions(email)
                await this.CloseRevokedSockets()
                ctx.WriteJson(C.StatusOk, {})
                return
            case OperatorMutation.Role:
            {
                const role = typeof body.role === 'string' ? C.OperatorRoles.get(body.role) : undefined
                if (role === undefined)
                {
                    ctx.WriteJson(C.StatusBadRequest, { error: C.OperatorRoleMessage })
                    return
                }
                await operator.SetOperatorRole(email, role, who.principalId)
                ctx.WriteJson(C.StatusOk, {})
                return
            }
            case OperatorMutation.Disabled:
                if (typeof body.disabled !== 'boolean')
                {
                    ctx.WriteJson(C.StatusBadRequest, { error: C.OperatorDisabledMessage })
                    return
                }
                await operator.SetOperatorDisabled(email, body.disabled, who.principalId)
                await this.CloseRevokedSockets()
                ctx.WriteJson(C.StatusOk, {})
                return
        }
    }

    /**
     * Break-glass accounts are managed from a break-glass session only (403 for a staff session): a staff account taken
     * over at the realm can then never create, demote, disable or reset the accounts that recover the console.
     */
    private RefusesStaff(ctx: RequestContext): boolean
    {
        if (!OperatorRoleClaims.IsStaffSession(ctx.RequireSession()))
        {
            return false
        }
        JsonApi.Drain(ctx.Request)
        ctx.WriteJson(ControlPlaneHost.StatusForbidden, { error: ControlPlaneHost.BreakGlassOnlyMessage })
        return true
    }

    /** Minimal shape check: exactly one '@' with a non-empty local part and domain. */
    private static PlausibleEmail(email: string): boolean
    {
        const parts = email.split(ControlPlaneHost.EmailAt)
        return parts.length === 2 && (parts[0] as string).length > 0 && (parts[1] as string).length > 0
    }

    // ---- Activity and fleet ---------------------------------------------------------------------------------------------

    /** GET /api/activity[?limit=N]: the newest operator audit entries (at most 200), newest first. */
    private async HandleActivity(ctx: RequestContext): Promise<void>
    {
        const entries = this.audit === undefined ? [] : await this.audit.Repository.Recent(this.ActivityLimit(ctx))
        const activity: ActivityDto[] = entries.map(e => ({ id: e.Id, actor: e.Actor, method: e.Action, path: e.Target, status: e.Status, at: e.At.toISOString(), ...(e.Note === undefined ? {} : { note: e.Note }) }))
        ctx.WriteJson(ControlPlaneHost.StatusOk, activity)
    }

    private ActivityLimit(ctx: RequestContext): number
    {
        const raw = ctx.Query.get(ControlPlaneHost.ActivityLimitParam)
        const n = raw === null ? NaN : Number.parseInt(raw, 10)
        return Number.isFinite(n) ? Math.min(Math.max(n, 1), ControlPlaneHost.ActivityLimitMax) : ControlPlaneHost.ActivityLimitMax
    }

    private HandleRollouts(ctx: RequestContext): void
    {
        const rollouts = this.options.Directory.ListHives().map(h =>
        {
            const s = this.options.Deployments.StatusFor(h.id)
            return { hiveId: h.id, targetVersion: s.targetVersion, environments: s.environments }
        })
        ctx.WriteJson(ControlPlaneHost.StatusOk, rollouts)
    }

    /** Joins every hive with its tenant, client and latest observation; carries no internal refs. */
    private BuildFleet(): FleetHiveDto[]
    {
        const directory = this.options.Directory
        return directory.ListHives().map(hive =>
        {
            const tenant = directory.GetTenant(hive.tenantId)
            const client = tenant === undefined ? undefined : directory.GetClient(tenant.clientId)
            const obs = this.options.Observations.LatestRecord(hive.id)
            return {
                id: hive.id,
                displayName: hive.displayName,
                tenant: tenant === undefined ? null : { id: tenant.id, displayName: tenant.displayName },
                client: client === undefined ? null : { id: client.id, displayName: client.displayName },
                clusterBackend: String(hive.cluster.backend),
                clusterMode: String(hive.cluster.mode),
                lastSeen: obs?.reportedAt ?? null,
                environments: (obs?.environments ?? []).map(h => ({ name: h.environmentName, ready: h.ready, image: h.runningImage, detail: h.detail }))
            }
        })
    }

    // ---- Hives ----------------------------------------------------------------------------------------------------------

    /** The route's hive id when that hive exists; writes 404 and answers undefined otherwise. */
    private KnownHiveId(ctx: RequestContext): string | undefined
    {
        const id = ctx.Param(ControlPlaneHost.IdParam)
        if (this.options.Directory.GetHive(id) === undefined)
        {
            JsonApi.Drain(ctx.Request)
            ctx.WriteJson(ControlPlaneHost.StatusNotFound, { error: ControlPlaneHost.NotFoundMessage })
            return undefined
        }
        return id
    }

    /** GET /api/hives/ID/health: live workload health for each environment bound to the hive. */
    private HandleHiveHealth(ctx: RequestContext): void
    {
        const id = this.KnownHiveId(ctx)
        if (id !== undefined)
        {
            ctx.WriteJson(ControlPlaneHost.StatusOk, this.options.Observations.LatestFor(id))
        }
    }

    /** GET /api/hives/ID/observations: the hive's bounded health time-series, newest first. */
    private HandleHiveObservations(ctx: RequestContext): void
    {
        const id = this.KnownHiveId(ctx)
        if (id !== undefined)
        {
            ctx.WriteJson(ControlPlaneHost.StatusOk, [...this.options.Observations.HistoryFor(id, this.ActivityLimit(ctx))])
        }
    }

    /** GET /api/hives/ID/ledger: the hive's version-change timeline, newest first. */
    private HandleHiveLedger(ctx: RequestContext): void
    {
        const id = this.KnownHiveId(ctx)
        if (id !== undefined)
        {
            ctx.WriteJson(ControlPlaneHost.StatusOk, [...this.options.Deployments.LedgerFor(id, this.ActivityLimit(ctx))])
        }
    }

    /** PUT /api/hives/ID/console: stores where the hive serves its tenant's console and returns the updated hive (409 while any hive operation runs). */
    private async HandleSetHiveConsole(ctx: RequestContext): Promise<void>
    {
        const id = this.KnownHiveId(ctx)
        if (id === undefined)
        {
            return
        }
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        // Checked after the body is read, right before the write: a removal or delete that began meanwhile still wins.
        if (this.RefuseIfHiveBusy(ctx, id))
        {
            return
        }
        const hive: HiveDto = await this.options.Directory.SetHiveConsole(id, HiveConsoleSpecs.Parse(body))
        ctx.WriteJson(ControlPlaneHost.StatusOk, hive)
    }

    /**
     * DELETE /api/hives/ID/console: clears the hive's console setting (the platform reaches into no cluster) and the console's
     * advert, and returns { hive }. Runs under the per-hive operation lock.
     */
    private async HandleRemoveHiveConsole(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const id = this.KnownHiveId(ctx)
        if (id === undefined)
        {
            return
        }
        JsonApi.Drain(ctx.Request)
        if (this.RefuseIfHiveBusy(ctx, id))
        {
            return
        }
        this.hiveWrites.add(id)
        try
        {
            // The sealed IdP credentials are not the platform's to keep or drop: the console's own data volume holds them.
            const updated: HiveDto = await this.options.Directory.SetHiveConsole(id, undefined)
            await this.ForgetHiveAdvert(C.ConsoleRemoveLogPrefix, id)
            ctx.WriteJson(C.StatusOk, { hive: updated, retained: [] })
        }
        finally
        {
            this.hiveWrites.delete(id)
        }
    }

    /** GET /api/hives/ID/rollout: the hive's target version and per-environment reported state. */
    private HandleHiveRollout(ctx: RequestContext): void
    {
        const status: HiveRolloutDto = this.options.Deployments.StatusFor(ctx.Param(ControlPlaneHost.IdParam))
        ctx.WriteJson(ControlPlaneHost.StatusOk, status)
    }

    /** Writes 409 and returns true when a lifecycle-writing operation (a delete or a console removal) is already in flight for the hive. */
    private RefuseIfHiveBusy(ctx: RequestContext, id: string): boolean
    {
        if (this.hiveWrites.has(id))
        {
            ctx.WriteJson(ControlPlaneHost.StatusConflict, { error: ControlPlaneHost.HiveBusyMessage })
            return true
        }
        return false
    }

    // ---- Tenants: owner, email domains, gating, policy ---------------------------------------------------------------------

    /**
     * POST /api/tenants/ID/owner-password: sets a fresh Owner password in the tenant's IdP and returns { ownerEmail,
     * ownerPassword } once (no-store). The password is never logged or audited.
     */
    private async HandleOwnerPasswordReset(ctx: RequestContext): Promise<void>
    {
        JsonApi.Drain(ctx.Request)
        const reset: OwnerPasswordReset = await this.options.Provisioning.ResetOwnerPassword(ctx.Param(ControlPlaneHost.IdParam))
        CacheControl.NoStore(ctx.Response)
        ctx.WriteJson(ControlPlaneHost.StatusOk, reset)
    }

    /** GET /api/tenants/ID/email-domains: the report (404 for an unknown tenant). */
    private async HandleEmailDomainsReport(ctx: RequestContext, domains: PlatformEmailDomains): Promise<void>
    {
        await this.WriteDomainsReport(ctx, domains, ctx.Param(ControlPlaneHost.IdParam))
    }

    /**
     * PUT /api/tenants/ID/email-domains `{ domains }`: a control-plane tenant's record domains; each domain the save adds is
     * approved and named in the audit note (409 for an in-hive tenant). Answers the fresh report.
     */
    private async HandleSetEmailDomains(ctx: RequestContext, domains: PlatformEmailDomains): Promise<void>
    {
        const C = ControlPlaneHost
        const id = ctx.Param(C.IdParam)
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (!(C.DomainsKey in body))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: TenantEmailDomainsLimits.DomainsRequiredMessage })
            return
        }
        // The save approves only the domains it adds (policy-checked by the parse); the audit names them.
        const approved = await domains.SetAsOperator(id, body[C.DomainsKey])
        if (approved.length > 0)
        {
            ctx.NoteAudit(C.ApprovedOnSaveNotePrefix + approved.join(C.NoteSeparator))
        }
        await this.WriteDomainsReport(ctx, domains, id)
    }

    /**
     * POST /api/tenants/ID/email-domains/(approve|revoke|verify) `{ domain }`: one domain of any tenant (approving or verifying one
     * the tenant does not claim is 409, revoking or verifying a malformed name 400, verifying past the tenant's lookup limit 429, a
     * lookup that does not complete 503). The audit note names the domain. Answers the fresh report.
     */
    private async HandleEmailDomainAction(ctx: RequestContext, domains: PlatformEmailDomains, action: EmailDomainAction): Promise<void>
    {
        const C = ControlPlaneHost
        const id = ctx.Param(C.IdParam)
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const domain = body[C.DomainKey]
        if (!C.NonEmpty(domain))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: TenantEmailDomainsLimits.DomainRequiredMessage })
            return
        }
        // Both answer the domain normalised and only once it passed the policy (approve) or the shape check (revoke), so the
        // audit note carries a well-formed name of at most 253 characters. Verify ignores any other key of the body (a token
        // included): the lookup uses the stored token. Its note comes from the answer's normalised domain.
        const noted = action === EmailDomainAction.Approve ? await domains.Approve(id, domain as string)
            : action === EmailDomainAction.Verify ? (await domains.VerifyDomainAsOperator(id, domain as string)).domain
            : await domains.Revoke(id, domain as string)
        ctx.NoteAudit(C.DomainNotePrefix + noted)
        await this.WriteDomainsReport(ctx, domains, id)
    }

    private async WriteDomainsReport(ctx: RequestContext, domains: PlatformEmailDomains, id: string): Promise<void>
    {
        const report = await domains.Report(id)
        if (report === undefined)
        {
            ctx.WriteJson(ControlPlaneHost.StatusNotFound, { error: ControlPlaneHost.NotFoundMessage })
            return
        }
        ctx.WriteJson(ControlPlaneHost.StatusOk, report)
    }

    /**
     * PUT /api/tenants/ID/tags `{ tags, reason? }`: sets the tenant's automation tags (204→200 with the tenant). An empty
     * list untags it. Lowering a production tenant's protection (tagging an untagged/production tenant disposable) needs a
     * non-empty `reason` (403 without one); the gate has already made that case Supervised, so it reaches here only once an
     * operator has approved it. 404 for an unknown tenant, 400 for an invalid `tags` field.
     */
    private async HandleSetTenantTags(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const id = ctx.Param(C.IdParam)
        const parsed = await this.ParseTagsBody(ctx)
        if (parsed === undefined)
        {
            return
        }
        const tenant = this.options.Directory.GetTenant(id)
        if (tenant === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return
        }
        if (!this.AllowTagChange(ctx, tenant.tags ?? [], parsed))
        {
            return
        }
        const updated = await this.options.Directory.SetTenantTags(id, parsed.tags)
        ctx.WriteJson(C.StatusOk, C.ToTenantDto(updated))
    }

    /** PUT /api/hives/ID/tags `{ tags, reason? }`: sets the hive's automation tags. Same rules as the tenant set-tags. */
    private async HandleSetHiveTags(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const id = ctx.Param(C.IdParam)
        const parsed = await this.ParseTagsBody(ctx)
        if (parsed === undefined)
        {
            return
        }
        const hive = this.options.Directory.GetHive(id)
        if (hive === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return
        }
        if (!this.AllowTagChange(ctx, hive.tags ?? [], parsed))
        {
            return
        }
        const updated: HiveDto = await this.options.Directory.SetHiveTags(id, parsed.tags)
        ctx.WriteJson(C.StatusOk, updated)
    }

    /** PUT /api/environments/ENV/tags `{ tags, reason? }`: sets the environment's automation tags. Mounted only when the
     *  environment tag store is configured. Same rules as the tenant set-tags. */
    private async HandleSetEnvironmentTags(environmentTags: IEnvironmentTagStore, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const name = ctx.Param(C.EnvParam)
        const parsed = await this.ParseTagsBody(ctx)
        if (parsed === undefined)
        {
            return
        }
        const environment = environmentTags.Get(name)
        if (environment === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return
        }
        if (!this.AllowTagChange(ctx, environment.tags ?? [], parsed))
        {
            return
        }
        const updated = await environmentTags.SetTags(name, parsed.tags)
        ctx.WriteJson(C.StatusOk, EnvironmentDtoMapper.ToDto(updated))
    }

    /** Reads and shape-validates a set-tags body `{ tags, reason? }`: the tags parsed and deduplicated (400 on an invalid
     *  `tags` field), the trimmed reason (empty when absent). undefined when the body is absent or the tags are invalid
     *  (the error response is already written); the production-protection rule is checked separately, once the current
     *  tags are known. */
    private async ParseTagsBody(ctx: RequestContext): Promise<{ tags: readonly ObjectTag[]; reason: string } | undefined>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return undefined
        }
        const tags = C.ParseObjectTags(body[C.TagsKey])
        if (tags === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TagsInvalidMessage })
            return undefined
        }
        const rawReason = body[C.ReasonKey]
        return { tags, reason: typeof rawReason === 'string' ? rawReason.trim() : '' }
    }

    /** The tags a create/provision request's new object is born with (object-tag ceilings, B-tag-2): only a disposable-only
     *  `tags` set (the ephemeral path) is honoured, so a create births a disposable object or an untagged (production) one,
     *  never an explicitly-production-tagged one — and never a mixed set. No `tags` field yields none. A present but invalid
     *  `tags` field writes a 400 and returns undefined (the caller returns). */
    private BornTags(ctx: RequestContext, body: Record<string, unknown>): readonly ObjectTag[] | undefined
    {
        const C = ControlPlaneHost
        if (!(C.TagsKey in body))
        {
            return []
        }
        const parsed = C.ParseObjectTags(body[C.TagsKey])
        if (parsed === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TagsInvalidMessage })
            return undefined
        }
        return C.DisposableOnly(parsed) ? parsed : []
    }

    /** Enforces the production-protection rule and notes the change. A change that lowers a production object's protection
     *  needs a non-empty reason (403 and false without one). Otherwise the audit note records the tags set (and the reason
     *  when one was given) and it returns true for the caller to apply the write. */
    private AllowTagChange(ctx: RequestContext, current: readonly ObjectTag[], parsed: { tags: readonly ObjectTag[]; reason: string }): boolean
    {
        const C = ControlPlaneHost
        if (C.LowersProduction(current, parsed.tags) && parsed.reason.length === 0)
        {
            ctx.WriteJson(C.StatusForbidden, { error: C.JustificationRequiredMessage })
            return false
        }
        const listed = parsed.tags.length === 0 ? C.NoneLabel : parsed.tags.join(C.ValueListSeparator)
        ctx.NoteAudit(C.TagsNotePrefix + listed + (parsed.reason.length === 0 ? '' : C.TagsNoteInfix + parsed.reason))
        return true
    }

    /** POST /api/tenants/ID/gating `{ version }`: gates the tenant to the version (204). */
    private async HandleGate(ctx: RequestContext): Promise<void>
    {
        const requested = await this.ReadVersion(ctx)
        if (requested === undefined)
        {
            return
        }
        await this.options.Deployments.Gate(ctx.Param(ControlPlaneHost.IdParam), requested)
        ctx.Response.writeHead(ControlPlaneHost.StatusNoContent)
        ctx.Response.end()
    }

    /** DELETE /api/tenants/ID/gating/VERSION: withdraws the tenant's gate to the version (204). */
    private async HandleUngate(ctx: RequestContext): Promise<void>
    {
        JsonApi.Drain(ctx.Request)
        await this.options.Deployments.Ungate(ctx.Param(ControlPlaneHost.IdParam), ctx.Param(ControlPlaneHost.VersionParam))
        ctx.Response.writeHead(ControlPlaneHost.StatusNoContent)
        ctx.Response.end()
    }

    /**
     * /api/(tenants|hives)/ID/policy/(channels PUT | min-version PUT,DELETE | hold POST,DELETE): one release-policy change of a
     * tenant, or of a hive's own policy within its tenant (the owning tenant resolved from the directory; 404 for an unknown hive).
     */
    private async HandlePolicy(ctx: RequestContext, forHive: boolean, setting: PolicySetting, set: boolean): Promise<void>
    {
        const C = ControlPlaneHost
        const deployments = this.options.Deployments
        const id = ctx.Param(C.IdParam)
        let tenantId = id
        if (forHive)
        {
            const hive = this.options.Directory.GetHive(id)
            if (hive === undefined)
            {
                JsonApi.Drain(ctx.Request)
                ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
                return
            }
            tenantId = hive.tenantId
        }
        if (!set)
        {
            JsonApi.Drain(ctx.Request)
            const cleared = setting === PolicySetting.MinVersion
                ? (forHive ? await deployments.ClearMinVersionForHive(tenantId, id) : await deployments.ClearMinVersion(id))
                : (forHive ? await deployments.ClearHoldForHive(tenantId, id) : await deployments.ClearHold(id))
            ctx.WriteJson(C.StatusOk, cleared)
            return
        }
        if (setting === PolicySetting.MinVersion)
        {
            const v = await this.ReadVersion(ctx)
            if (v === undefined)
            {
                return
            }
            ctx.WriteJson(C.StatusOk, forHive ? await deployments.SetMinVersionForHive(tenantId, id, v) : await deployments.SetMinVersion(id, v))
            return
        }
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (setting === PolicySetting.Channels)
        {
            if (!Array.isArray(body.channels) || !body.channels.every(c => C.ChannelValues.includes(c as string)))
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.ChannelsInvalidMessage })
                return
            }
            const channels = body.channels as Channel[]
            ctx.WriteJson(C.StatusOk, forHive ? await deployments.SetChannelsForHive(tenantId, id, channels) : await deployments.SetChannels(id, channels))
            return
        }
        if (typeof body.reason !== 'string' || body.reason.trim().length === 0)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.ReasonRequiredMessage })
            return
        }
        const who = C.Who(ctx)
        const actor = who.email
        const reason = body.reason.trim()
        ctx.WriteJson(C.StatusOk, forHive ? await deployments.SetHoldForHive(tenantId, id, reason, actor) : await deployments.SetHold(id, reason, actor))
    }

    /** Reads the { version } body; writes the 400 and returns undefined when it is missing or invalid. */
    private async ReadVersion(ctx: RequestContext): Promise<string | undefined>
    {
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return undefined
        }
        if (!ControlPlaneHost.NonEmpty(body.version))
        {
            ctx.WriteJson(ControlPlaneHost.StatusBadRequest, { error: ControlPlaneHost.VersionRequiredMessage })
            return undefined
        }
        return body.version as string
    }

    // ---- Releases -------------------------------------------------------------------------------------------------------

    /**
     * POST /api/releases/refresh: imports every new registry release and answers the refresh counts. 409 when no registry is
     * configured; a registry that is down or refuses the credential answers 502 with its fixed sentence. Any other failure is
     * logged like the poll logs it (the error's name only, never the error object) and answered as a plain 500. Concurrent
     * calls and the poll share one refresh.
     */
    private async HandleReleasesRefresh(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        JsonApi.Drain(ctx.Request)
        const releases = this.options.Releases
        if (releases === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.ReleasesNotConfiguredMessage })
            return
        }
        let result: ReleaseRefreshResult
        try
        {
            result = await releases.Refresh()
        }
        catch (err)
        {
            if (err instanceof ReleaseRegistryUnavailableError)
            {
                throw err
            }
            console.error(C.ReleaseLogPrefix, C.ReleaseRefreshFailedLog + ReleaseRefresher.FailureText(err))
            ctx.WriteJson(C.StatusInternal, { error: C.ReleaseRefreshFailedMessage })
            return
        }
        ctx.WriteJson(C.StatusOk, result)
    }

    /** POST /api/manifests/VERSION/withdrawn `{ reason }`: withdraws the version (404 for an unknown one). */
    private async HandleWithdraw(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (typeof body.reason !== 'string' || body.reason.trim().length === 0)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.ReasonRequiredMessage })
            return
        }
        const who = C.Who(ctx)
        const manifest: ManifestDto = await this.options.Deployments.SetWithdrawn(ctx.Param(C.VersionParam), true, body.reason.trim(), who.email)
        ctx.WriteJson(C.StatusOk, manifest)
    }

    /** DELETE /api/manifests/VERSION/withdrawn: restores a withdrawn version (404 for an unknown one). */
    private async HandleRestore(ctx: RequestContext): Promise<void>
    {
        JsonApi.Drain(ctx.Request)
        ctx.WriteJson(ControlPlaneHost.StatusOk, await this.options.Deployments.SetWithdrawn(ctx.Param(ControlPlaneHost.VersionParam), false))
    }

    // ---- Frontdoor control-plane self-upgrade (Option A, in-process half) -----------------------------------------------

    /**
     * POST /api/control-plane/components/COMPONENT/upgrade `{ targetDigest, targetVersion, dumpBeforeRoll?, reason }`:
     * records a signed upgrade intent a frontdoor host executor pulls (nothing acts on it until one is enrolled).
     */
    private async HandleControlPlaneUpgrade(controlPlane: ControlPlaneUpgrades, ctx: RequestContext): Promise<void>
    {
        await this.RecordControlPlaneIntent(ctx, (component, body, by) => controlPlane.Upgrade(component, body, by, null))
    }

    private async HandleControlPlaneRollback(controlPlane: ControlPlaneUpgrades, ctx: RequestContext): Promise<void>
    {
        await this.RecordControlPlaneIntent(ctx, (component, body, by) => controlPlane.Rollback(component, body, by, null))
    }

    /** Reads the body, records the intent through `record`, answers the intent summary or the refusal's HTTP status. */
    private async RecordControlPlaneIntent(ctx: RequestContext, record: (component: string, body: Record<string, unknown>, publishedBy: string) => Promise<ControlPlaneUpgradeIntent>): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        try
        {
            const intent = await record(ctx.Param(C.ComponentParam), body, C.PublishedByOf(ctx))
            ctx.WriteJson(C.StatusOk, C.ControlPlaneIntentDto(intent))
        }
        catch (err)
        {
            if (err instanceof ControlPlaneUpgradeRefusedError)
            {
                ctx.WriteJson(err.Status, { error: err.message })
                return
            }
            throw err
        }
    }

    /** Who a control-plane intent names: `operator:<email>` for a human, or the session subject (`agent:<id>`) otherwise. */
    private static PublishedByOf(ctx: RequestContext): string
    {
        const who = ControlPlaneHost.Who(ctx)
        return who.email.length > 0 ? ControlPlaneHost.OperatorKeyPrefix + who.email : ctx.RequireSession().Subject
    }

    /** The intent as the operator/approval preview reads it: coordinates and status, never the signed envelope bytes. */
    private static ControlPlaneIntentDto(intent: ControlPlaneUpgradeIntent): Record<string, unknown>
    {
        return {
            id: intent.id,
            component: intent.component,
            targetDigest: intent.targetDigest,
            targetVersion: intent.targetVersion,
            dumpBeforeRoll: intent.dumpBeforeRoll,
            reason: intent.reason,
            status: intent.status,
            digest: intent.digest,
            issuedAt: intent.issuedAt,
            expiresAt: intent.expiresAt,
        }
    }

    // ---- Platform records -----------------------------------------------------------------------------------------------

    private async ListPlatform(resource: PlatformResource): Promise<readonly (ClientDto | TenantDto | HiveDto)[]>
    {
        const directory = this.options.Directory
        switch (resource)
        {
            case PlatformResource.Clients:
                return await Promise.all(directory.ListClients().map(client => this.ClientDtoOf(client)))
            case PlatformResource.Tenants:
                return await Promise.all(directory.ListTenants().map(t => this.TenantDtoOf(t)))
            default:
                return directory.ListHives()
        }
    }

    /** Who an operator's create names (PlatformTenantRecord.createdBy): `operator:<email>`, the subject when the session
     *  carries no email. */
    private static OperatorKeyOf(ctx: RequestContext): string | undefined
    {
        const session = ctx.Session
        return session === null ? undefined : ControlPlaneHost.OperatorKeyPrefix + (session.Claims.First(ControlPlaneHost.EmailClaim) ?? session.Subject)
    }

    /** A placement's HTTP shape: its id and state, the tenant and client it is for, when it was requested, and the hive
     *  that has enrolled from it (once one has) — none of its host, scheduling or failure internals. */
    private static ToPlacementDto(record: PlacementRecord): Record<string, unknown>
    {
        return {
            id: record.id, tenantId: record.tenantId, clientId: record.clientId, state: record.state, requestedAt: record.requestedAt,
            ...(record.hiveId === undefined ? {} : { hiveId: record.hiveId }),
            // The serving label (`<tenant>-<suffix>`) IS the hive's host handle; emit it so a dependent pinned to a prior
            // handle (an MCP/connector endpoint) can be repointed programmatically after a re-placement (#58c). A re-placement
            // cannot reuse the old label (one-name-one-holder), so emitting the new one is how continuity is restored.
            ...(record.label === undefined ? {} : { label: record.label }),
        }
    }

    /** Projects a stored tenant to its HTTP shape, dropping the internal IdP refs (base URL, CA path, admin-token ref). */
    private static ToTenantDto(record: TenantRecord): TenantDto
    {
        return {
            id: record.id, clientId: record.clientId, displayName: record.displayName, createdAt: record.createdAt,
            ownerEmail: record.ownerEmail, ownerPrincipalId: record.ownerPrincipalId,
            ...(record.tags !== undefined && record.tags.length > 0 ? { tags: [...record.tags] } : {}),
        }
    }

    /** The tenant's HTTP shape with its statement's summary (its plan, state and budget), absent until a tenant-scope
     *  statement arrives. */
    private async TenantDtoOf(record: TenantRecord): Promise<TenantDto>
    {
        const dto = ControlPlaneHost.ToTenantDto(record)
        const summary = await this.entitlements.TenantSummary(record.id)
        return summary === undefined ? dto : { ...dto, entitlement: summary }
    }

    /** The client record with its statement's summary. */
    private async ClientDtoOf(client: ClientRecord): Promise<ClientDto>
    {
        const record = ClientRecords.Of(client)
        const summary = await this.entitlements.Summary(client.id)
        return summary === undefined ? record : { ...record, entitlement: summary }
    }

    private async HandleGetPlatform(resource: PlatformResource, ctx: RequestContext): Promise<void>
    {
        const record = await this.GetPlatform(resource, ctx.Param(ControlPlaneHost.IdParam))
        if (record === undefined)
        {
            ctx.WriteJson(ControlPlaneHost.StatusNotFound, { error: ControlPlaneHost.NotFoundMessage })
            return
        }
        ctx.WriteJson(ControlPlaneHost.StatusOk, record)
    }

    private async GetPlatform(resource: PlatformResource, id: string): Promise<ClientDto | TenantDto | HiveDto | undefined>
    {
        const directory = this.options.Directory
        switch (resource)
        {
            case PlatformResource.Clients:
            {
                const client = directory.GetClient(id)
                return client === undefined ? undefined : await this.ClientDtoOf(client)
            }
            case PlatformResource.Tenants:
            {
                const tenant = directory.GetTenant(id)
                return tenant === undefined ? undefined : await this.TenantDtoOf(tenant)
            }
            default:
                return directory.GetHive(id)
        }
    }

    // --- Hive template library (templatized hives) ---

    /** GET /api/templates/:id — one template, from the global source or the org catalog. */
    private HandleGetTemplate(library: HiveTemplateLibrary, ctx: RequestContext): void
    {
        const C = ControlPlaneHost
        const template = library.GetTemplate(ctx.Param(C.IdParam))
        if (template === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return
        }
        ctx.WriteJson(C.StatusOk, template)
    }

    /** POST /api/templates — publish (create or replace) a template in the org's local catalog (operator.full). */
    private async HandlePublishTemplate(library: HiveTemplateLibrary, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const record = this.TemplateFromBody(ctx, body)
        if (record === undefined)
        {
            return
        }
        const dto = await library.PublishTemplate(record)
        ctx.WriteJson(C.StatusCreated, dto)
    }

    /** DELETE /api/templates/:id — remove an org-catalog template; a read-only (global) template is refused (409). */
    private async HandleDeleteTemplate(library: HiveTemplateLibrary, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        JsonApi.Drain(ctx.Request)
        try
        {
            await library.DeleteTemplate(ctx.Param(C.IdParam))
        }
        catch (error)
        {
            if (error instanceof TemplateLibraryConflictError)
            {
                ctx.WriteJson(C.StatusConflict, { error: error.message })
                return
            }
            throw error
        }
        ctx.WriteJson(C.StatusOk, { ok: true })
    }

    /** POST /api/template-sources — add an admin-configured source (operator.full). */
    private async HandleAddTemplateSource(library: HiveTemplateLibrary, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const record = this.SourceFromBody(ctx, body)
        if (record === undefined)
        {
            return
        }
        try
        {
            const dto = await library.AddSource(record)
            ctx.WriteJson(C.StatusCreated, dto)
        }
        catch (error)
        {
            if (error instanceof TemplateLibraryConflictError)
            {
                ctx.WriteJson(C.StatusConflict, { error: error.message })
                return
            }
            throw error
        }
    }

    /** DELETE /api/template-sources/:id — remove an admin-configured source; a built-in source is refused (409). */
    private async HandleRemoveTemplateSource(library: HiveTemplateLibrary, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        JsonApi.Drain(ctx.Request)
        try
        {
            await library.RemoveSource(ctx.Param(C.IdParam))
        }
        catch (error)
        {
            if (error instanceof TemplateLibraryConflictError)
            {
                ctx.WriteJson(C.StatusConflict, { error: error.message })
                return
            }
            throw error
        }
        ctx.WriteJson(C.StatusOk, { ok: true })
    }

    /** POST /api/template-sources/:id/enabled — enable/disable an admin-configured source (operator.full). */
    private async HandleSetTemplateSourceEnabled(library: HiveTemplateLibrary, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const enabled = body[C.EnabledField]
        if (typeof enabled !== 'boolean')
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.SourceEnabledRequiredMessage })
            return
        }
        try
        {
            const dto = await library.SetSourceEnabled(ctx.Param(C.IdParam), enabled)
            if (dto === undefined)
            {
                ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
                return
            }
            ctx.WriteJson(C.StatusOk, dto)
        }
        catch (error)
        {
            if (error instanceof TemplateLibraryConflictError)
            {
                ctx.WriteJson(C.StatusConflict, { error: error.message })
                return
            }
            throw error
        }
    }

    /** Validates a publish body into a template record, writing a 400 and returning undefined on any malformed field. */
    private TemplateFromBody(ctx: RequestContext, body: Record<string, unknown>): HiveTemplateRecord | undefined
    {
        const C = ControlPlaneHost
        if (!C.NonEmpty(body.id))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.IdRequiredMessage })
            return undefined
        }
        if (!C.NonEmpty(body.version))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TemplateVersionRequiredMessage })
            return undefined
        }
        if (typeof body.displayName !== 'string')
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.DisplayNameRequiredMessage })
            return undefined
        }
        const components = C.ParseComponents(body.payload)
        if (components === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TemplatePayloadRequiredMessage })
            return undefined
        }
        const parameters = C.ParseParameters(body.parameters)
        if (parameters === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TemplateParametersInvalidMessage })
            return undefined
        }
        const capabilities = C.ParseCapabilities(body.capabilities)
        if (capabilities === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TemplateCapabilitiesInvalidMessage })
            return undefined
        }
        const tier = C.ParseTier(body.governance)
        if (tier === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TemplateTierInvalidMessage })
            return undefined
        }
        const placement = C.ParsePlacement(body.placement)
        if (placement === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TemplatePlacementInvalidMessage })
            return undefined
        }
        const description = typeof body.description === 'string' ? body.description : undefined
        return {
            id: body.id as string,
            version: body.version as string,
            displayName: body.displayName,
            ...(description === undefined ? {} : { description }),
            payload: { kind: TemplatePayloadKind.Helm, components },
            parameters,
            placement,
            capabilities,
            governance: { defaultTier: tier },
            updatedAt: new Date().toISOString(),
        }
    }

    /** Validates an add-source body into a source record, writing a 400 and returning undefined on a malformed field. */
    private SourceFromBody(ctx: RequestContext, body: Record<string, unknown>): TemplateSourceRecord | undefined
    {
        const C = ControlPlaneHost
        if (!C.NonEmpty(body.id))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.IdRequiredMessage })
            return undefined
        }
        if (typeof body.displayName !== 'string')
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.DisplayNameRequiredMessage })
            return undefined
        }
        if (!C.NonEmpty(body.endpoint))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.SourceEndpointRequiredMessage })
            return undefined
        }
        const enabled = body.enabled === undefined ? true : body.enabled
        if (typeof enabled !== 'boolean')
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.SourceEnabledRequiredMessage })
            return undefined
        }
        const credentialRef = typeof body.credentialRef === 'string' && body.credentialRef.length > 0 ? body.credentialRef : undefined
        return {
            id: body.id as string,
            displayName: body.displayName,
            kind: TemplateSourceKind.Oci,
            endpoint: body.endpoint as string,
            enabled,
            ...(credentialRef === undefined ? {} : { credentialRef }),
        }
    }

    private static ParseComponents(payload: unknown): TemplateComponent[] | undefined
    {
        if (!ControlPlaneHost.IsObject(payload))
        {
            return undefined
        }
        const raw = (payload as Record<string, unknown>).components
        if (!Array.isArray(raw) || raw.length === 0)
        {
            return undefined
        }
        const components: TemplateComponent[] = []
        for (const entry of raw)
        {
            if (!ControlPlaneHost.IsObject(entry))
            {
                return undefined
            }
            const record = entry as Record<string, unknown>
            if (!ControlPlaneHost.NonEmpty(record.name) || !ControlPlaneHost.NonEmpty(record.chart))
            {
                return undefined
            }
            const digest = typeof record.digest === 'string' ? record.digest : undefined
            components.push({ name: record.name as string, chart: record.chart as string, ...(digest === undefined ? {} : { digest }) })
        }
        return components
    }

    private static ParseParameters(raw: unknown): TemplateParameter[] | undefined
    {
        if (raw === undefined)
        {
            return []
        }
        if (!Array.isArray(raw))
        {
            return undefined
        }
        const types = new Set<string>(Object.values(TemplateParameterType))
        const parameters: TemplateParameter[] = []
        for (const entry of raw)
        {
            if (!ControlPlaneHost.IsObject(entry))
            {
                return undefined
            }
            const record = entry as Record<string, unknown>
            if (!ControlPlaneHost.NonEmpty(record.name) || typeof record.type !== 'string' || !types.has(record.type) || typeof record.required !== 'boolean')
            {
                return undefined
            }
            const values = Array.isArray(record.values) && record.values.every(v => typeof v === 'string') ? record.values as string[] : undefined
            parameters.push({
                name: record.name as string,
                type: record.type as TemplateParameterType,
                required: record.required,
                ...(typeof record.default === 'string' ? { default: record.default } : {}),
                ...(values === undefined ? {} : { values }),
                ...(typeof record.help === 'string' ? { help: record.help } : {}),
            })
        }
        return parameters
    }

    private static ParseCapabilities(raw: unknown): TemplateCapability[] | undefined
    {
        if (raw === undefined)
        {
            return []
        }
        if (!Array.isArray(raw))
        {
            return undefined
        }
        const known = new Set<string>(Object.values(TemplateCapability))
        const capabilities: TemplateCapability[] = []
        for (const entry of raw)
        {
            if (typeof entry !== 'string' || !known.has(entry))
            {
                return undefined
            }
            capabilities.push(entry as TemplateCapability)
        }
        return capabilities
    }

    private static ParseTier(governance: unknown): GovernanceTier | undefined
    {
        if (governance === undefined)
        {
            return GovernanceTier.Supervised
        }
        if (!ControlPlaneHost.IsObject(governance))
        {
            return undefined
        }
        const tier = (governance as Record<string, unknown>).defaultTier
        if (tier === undefined)
        {
            return GovernanceTier.Supervised
        }
        const known = new Set<string>(Object.values(GovernanceTier))
        return typeof tier === 'string' && known.has(tier) ? tier as GovernanceTier : undefined
    }

    private static ParsePlacement(placement: unknown): TemplatePlacement | undefined
    {
        if (placement === undefined)
        {
            return { slots: 1, singleton: false }
        }
        if (!ControlPlaneHost.IsObject(placement))
        {
            return undefined
        }
        const record = placement as Record<string, unknown>
        const slots = record.slots === undefined ? 1 : record.slots
        if (typeof slots !== 'number' || !Number.isFinite(slots) || slots < 0)
        {
            return undefined
        }
        const singleton = record.singleton === undefined ? false : record.singleton
        if (typeof singleton !== 'boolean')
        {
            return undefined
        }
        const cpu = typeof record.cpu === 'string' ? record.cpu : undefined
        const memory = typeof record.memory === 'string' ? record.memory : undefined
        return { slots, singleton, ...(cpu === undefined ? {} : { cpu }), ...(memory === undefined ? {} : { memory }) }
    }

    /**
     * POST /api/tenants/:id/ledger-register: opens (or re-opens) the tenant's commercial record in the clients ledger for a
     * tenant that already exists in the console but is not yet in the ledger (an operator reconcile; the create path does
     * this for new tenants). Idempotent: a tenant already registered under its client is a no-op success. Mounted only
     * when the ledger link is configured. A ledger refusal (a taken id, an unreachable ledger) answers with its own status.
     */
    private async HandleRegisterTenantInLedger(ledger: ILedgerTenants, ctx: RequestContext): Promise<void>
    {
        const tenant = this.options.Directory.GetTenant(ctx.Param(ControlPlaneHost.IdParam))
        if (tenant === undefined)
        {
            ctx.WriteJson(ControlPlaneHost.StatusNotFound, { error: ControlPlaneHost.NotFoundMessage })
            return
        }
        await ledger.Register(tenant.clientId, tenant.id, tenant.displayName)
        ctx.WriteJson(ControlPlaneHost.StatusOk, ControlPlaneHost.ToTenantDto(tenant))
    }

    /**
     * DELETE /api/(tenants|hives)/ID. A hive is deleted everywhere under the per-hive operation lock
     * (`?force=true` deletes anyway; the audit note says so, as the query itself is never audited) and answers what it kept.
     */
    private async HandleDeletePlatform(resource: PlatformResource, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        JsonApi.Drain(ctx.Request)
        const id = ctx.Param(C.IdParam)
        const cascade = ctx.Query.get(C.CascadeParam) === C.CascadeValue
        if (resource !== PlatformResource.Hives)
        {
            await this.DeletePlatform(resource, id, cascade)
            if (cascade)
            {
                ctx.NoteAudit(C.CascadedNote)
            }
            ctx.WriteJson(C.StatusOk, { ok: true })
            return
        }
        if (this.RefuseIfHiveBusy(ctx, id))
        {
            return
        }
        const force = ctx.Query.get(C.ForceParam) === C.ForceValue
        this.hiveWrites.add(id)
        let outcome: HiveDeleteOutcome
        try
        {
            outcome = await this.DeleteHiveEverywhere(id, cascade)
        }
        finally
        {
            this.hiveWrites.delete(id)
        }
        const note = C.HiveDeleteNote(outcome, force, cascade)
        if (note !== undefined)
        {
            ctx.NoteAudit(note)
        }
        ctx.WriteJson(C.StatusOk, { ok: true, ...outcome })
    }

    /**
     * POST /api/tenants/ID/teardown: the first-class cascading teardown of a tenant (platform.tenant.teardown) — the same
     * cascade the delete route runs under ?cascade=true, as a catalogued action an automation client can drive (the query
     * flag is not catalogue-reachable). Tears down the tenant's hives and their environments, then the tenant itself; the
     * gate's TagGovernance(Delete) on the tenant makes it Autonomous on a disposable tenant and Supervised on production.
     */
    private async HandleTeardownTenant(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        JsonApi.Drain(ctx.Request)
        await this.DeletePlatform(PlatformResource.Tenants, ctx.Param(C.IdParam), true)
        ctx.NoteAudit(C.CascadedNote)
        ctx.WriteJson(C.StatusOk, { ok: true })
    }

    /** Deletes a tenant. Hives are deleted by DeleteHiveEverywhere, under the per-hive operation lock. With `cascade`, the
     *  tenant's hives (and their environments) are torn down first, so a disposable tenant can be removed in one governed
     *  call instead of a hand-ordered sequence; without it the hives guard still 409s a non-empty tenant. */
    private async DeletePlatform(resource: PlatformResource, id: string, cascade: boolean): Promise<void>
    {
        const directory = this.options.Directory
        switch (resource)
        {
            case PlatformResource.Tenants:
                if (cascade)
                {
                    await this.CascadeTenantHives(id)
                }
                // Fail-closed: the hives guard runs first, then the per-tenant IdP is torn down BEFORE the record is removed,
                // so a teardown failure leaves the tenant record for retry rather than stranding a live IdP.
                directory.AssertTenantDeletable(id)
                // Remove means remove: the tenant's placements that no hive enrolled from yet (requested/scheduled/placed)
                // are decommissioned so their hosts free the slots they hold; a placement with a hive is removed with its hive.
                await this.DecommissionTenantPlacements(id)
                await this.options.Idp?.TeardownForTenant(id)
                await directory.DeleteTenant(id)
                await this.options.Provisioning.ForgetTenant(id)
                await this.ForgetTenantConsoleRecords(id)
                break
        }
    }

    /** Logs a failed forget of console records by the error's name only (a raw message may carry store details). */
    private static LogForgetFailure(prefix: string, hiveId: string, err: unknown, infix: string): void
    {
        console.error(prefix + hiveId + infix + (err instanceof Error ? err.name : ControlPlaneHost.UnknownErrorName))
    }

    /**
     * Drops the console advert a hive's console reported. Best effort: the record or setting is already gone, so a store failure
     * only leaves a stale advert (never usable: it names a hive without a console) and must not turn the completed change into an
     * error. Callers run it only after the console setting is cleared (or the hive deleted): the receiver re-checks the setting at
     * write time, so an advert in flight during the removal is refused rather than stored after this forget.
     */
    private async ForgetHiveAdvert(prefix: string, hiveId: string): Promise<void>
    {
        const adverts = this.options.Adverts
        if (adverts === undefined)
        {
            return
        }
        try
        {
            await adverts.ForgetHive(hiveId)
        }
        catch (err)
        {
            ControlPlaneHost.LogForgetFailure(prefix, hiveId, err, ControlPlaneHost.ForgetAdvertLogInfix)
        }
    }

    /**
     * Drops a deleted tenant's console advert and email domain standing (approvals, revokes, verification tokens); each best
     * effort like ForgetHiveAdvert.
     */
    private async ForgetTenantConsoleRecords(tenantId: string): Promise<void>
    {
        const C = ControlPlaneHost
        try
        {
            await this.options.Adverts?.ForgetTenant(tenantId)
        }
        catch (err)
        {
            C.LogForgetFailure(C.TenantDeleteLogPrefix, tenantId, err, C.ForgetAdvertLogInfix)
        }
        try
        {
            await this.options.Approvals?.ForgetTenant(tenantId)
        }
        catch (err)
        {
            C.LogForgetFailure(C.TenantDeleteLogPrefix, tenantId, err, C.ForgetApprovalsLogInfix)
        }
    }

    /** The audit note of a hive delete: that it was a delete anyway, what it kept (`retained: ...`) and which environment
     *  namespaces it could not delete (`failed: ...`). */
    private static HiveDeleteNote(outcome: HiveDeleteOutcome, forced: boolean, cascaded: boolean): string | undefined
    {
        const C = ControlPlaneHost
        const parts: string[] = []
        if (forced)
        {
            parts.push(C.ForcedNote)
        }
        if (cascaded)
        {
            parts.push(C.CascadedNote)
        }
        if (outcome.retained.length > 0)
        {
            parts.push(C.RetainedNotePrefix + outcome.retained.join(C.NoteSeparator))
        }
        if (outcome.failed.length > 0)
        {
            parts.push(C.FailedNotePrefix + outcome.failed.join(C.NoteSeparator))
        }
        return parts.length === 0 ? undefined : parts.join(C.AuditNoteSeparator)
    }

    /**
     * Deletes a hive's records: the environments guard runs first so a non-empty hive is never dropped, then its rollout
     * registration, the record and finally its console advert. A hive the console placed on a host (C5.1) also has its
     * placement decommissioned — remove means remove: the host-agent deletes the cluster and the host frees the slot the
     * placement held, exactly as the customer "leave hive" flow does. The platform reaches into no cluster itself (the
     * customer's own engine removes its workloads for a self-run hive), so `force` changes nothing but the audit note.
     */
    private async DeleteHiveEverywhere(id: string, cascade: boolean = false): Promise<HiveDeleteOutcome>
    {
        const directory = this.options.Directory
        if (cascade)
        {
            await this.CascadeHiveEnvironments(id)
        }
        directory.AssertHiveDeletable(id)
        const placements = this.options.Placements
        const placement = placements?.OfHive(id)
        await this.options.Deployments.DeregisterHive(id)
        await directory.DeleteHive(id)
        if (placements !== undefined && placement !== undefined && PlacementRegistry.IsRemovable(placement))
        {
            await placements.BeginRemoval(placement.id)
        }
        await this.ForgetHiveAdvert(ControlPlaneHost.ForgetFailedLogPrefix, id)
        return { retained: [], failed: [] }
    }

    /**
     * Tears down every hive a tenant being cascade-deleted owns, each by DeleteHiveEverywhere under the per-hive operation
     * lock and itself cascading its environments — so a disposable tenant's whole infrastructure is removed in one governed
     * call, in order (environments → hive → tenant). A hosted hive's placement is decommissioned, so its host-agent destroys
     * the cluster and every environment and graph on the hive's own console dies with it; the control-plane records are the
     * counterpart cleaned up here. The tenant teardown's own AssertTenantDeletable then finds no hives left.
     */
    private async CascadeTenantHives(tenantId: string): Promise<void>
    {
        for (const hive of this.options.Directory.ListHives(tenantId))
        {
            this.hiveWrites.add(hive.id)
            try
            {
                await this.DeleteHiveEverywhere(hive.id, true)
            }
            finally
            {
                this.hiveWrites.delete(hive.id)
            }
        }
    }

    /**
     * Deletes every environment record the hive owns in the platform registry before the hive is removed, so a cascade
     * does not 409 on a non-empty hive. IEnvironmentService.Delete drops the environment's graphs with it. A hosted hive's
     * environments live on its own in-cluster console (not the platform registry) and die with the cluster when its
     * placement is removed, so this cleans up only the records the platform plane itself keeps (level-less or directly
     * placed hives).
     */
    private async CascadeHiveEnvironments(hiveId: string): Promise<void>
    {
        for (const env of this.options.Service.List().filter(record => record.hiveId === hiveId))
        {
            await this.options.Service.Delete(env.name)
        }
    }

    /**
     * Decommissions every live placement of a tenant being deleted: one no hive enrolled from yet is withdrawn — cancelled
     * while requested, otherwise its removal is begun so its host frees the slot. A placement already removing, removed,
     * failed or cancelled is left as it is. A no-op when the console takes no hosts (no placements).
     */
    private async DecommissionTenantPlacements(tenantId: string): Promise<void>
    {
        const placements = this.options.Placements
        if (placements === undefined)
        {
            return
        }
        for (const placement of placements.List().filter(record => record.tenantId === tenantId))
        {
            if (placement.state === PlacementState.Requested)
            {
                await placements.Cancel(placement.id)
            }
            else if (PlacementRegistry.IsRemovable(placement))
            {
                await placements.BeginRemoval(placement.id)
            }
        }
    }

    /**
     * POST /api/(tenants|hives): provisions a tenant (its Owner password revealed once) or registers a hive, each only when
     * the client's entitlement allows it (OperatorEntitlementGate: create-tenant, enrol-hive).
     */
    private async HandleCreatePlatform(resource: PlatformResource, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (!C.NonEmpty(body.id))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.IdRequiredMessage })
            return
        }
        if (typeof body.displayName !== 'string')
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.DisplayNameRequiredMessage })
            return
        }
        const id = body.id as string
        const displayName = body.displayName
        const directory = this.options.Directory
        let created: TenantDto | HiveDto
        if (resource === PlatformResource.Tenants)
        {
            if (!C.NonEmpty(body.clientId))
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.ClientIdRequiredMessage })
                return
            }
            if (!C.NonEmpty(body.ownerEmail))
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.OwnerEmailRequiredMessage })
                return
            }
            if (id.startsWith(C.ReservedIdPrefix))
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.ReservedIdMessage })
                return
            }
            const clientId = body.clientId as string
            const bornTags = this.BornTags(ctx, body)
            if (bornTags === undefined)
            {
                return
            }
            // The reserved test prefix is for disposable tenants only: refuse it for a production (non-disposable) create,
            // so a `broker-<prefix>…` can only ever belong to a disposable test tenant — the invariant the autonomous
            // orphan-broker cleanup leans on (HandleDeregisterOrphanBroker). A disposable (temporary+teardown) create may
            // use it, and is the only create that may.
            if (!C.DisposableOnly(bornTags) && C.IsDisposableTestTenantId(id))
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.ReservedTestTenantIdMessage })
                return
            }
            const { record, ownerPassword } = await this.entitlements.Run({ ClientId: clientId }, [EntitledOperation.CreateTenant],
                () => this.options.Provisioning.Provision({ id, clientId, displayName, ownerEmail: body.ownerEmail as string, createdBy: ControlPlaneHost.OperatorKeyOf(ctx), tags: bornTags }))
            // The one-time Owner password is revealed exactly once here; never logged or stored.
            CacheControl.NoStore(ctx.Response)
            // In-hive sign-in seeds no password: the Owner signs in through the tenant's hive, so none is shown.
            const owner = ownerPassword === undefined
                ? { email: record.ownerEmail, principalId: record.ownerPrincipalId }
                : { email: record.ownerEmail, principalId: record.ownerPrincipalId, password: ownerPassword }
            ctx.WriteJson(C.StatusCreated, { ...C.ToTenantDto(record), owner })
            return
        }
        else
        {
            if (!C.NonEmpty(body.tenantId))
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.TenantIdRequiredMessage })
                return
            }
            const cluster = C.ParseCluster(body.cluster)
            if (cluster === undefined)
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.ClusterInvalidMessage + Object.values(HiveBackend).join(C.ValueListSeparator) })
                return
            }
            const registry = C.ParseRegistry(body.registry)
            if (registry === undefined)
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.RegistryInvalidMessage + Object.values(InfraMode).join(C.ValueListSeparator) })
                return
            }
            if (!C.OptionalString(body.trustRootRef))
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.OptionalStringMessage })
                return
            }
            const tenantId = body.tenantId as string
            const bornTags = this.BornTags(ctx, body)
            if (bornTags === undefined)
            {
                return
            }
            const create = (): Promise<HiveDto> => directory.CreateHive({ id, tenantId, displayName, cluster, registry, trustRootRef: body.trustRootRef as string | undefined, tags: bornTags })
            const tenant = directory.GetTenant(tenantId)
            // An unknown tenant is the directory's own refusal (404); a known one's own plan must allow another hive, and
            // its client must not be suspended (the client-level hold cascades).
            created = tenant === undefined ? await create() : await this.entitlements.Run({ ClientId: tenant.clientId, TenantId: tenantId }, [EntitledOperation.EnrolHive], create)
        }
        ctx.WriteJson(C.StatusCreated, created)
    }

    /**
     * POST /api/tenants/ID/placement: requests a hosted hive for the tenant — the operator / governed-automation
     * counterpart of the customer enrolment flow's StartEnrolment(Hosted). The tenant's client is resolved from the
     * directory (404 for an unknown tenant); the tenant's own plan must allow another hive (enrol-hive, the client-level
     * hold cascading), exactly as an operator hive create does. Idempotent: a tenant that already has a live placement
     * (requested, scheduled or placed) gets that one back (200) with no second request and no second entitlement draw, so
     * a repeated run — a nightly build re-asking — never piles up placements. A fresh placement answers 201. A hosted hive
     * is always own-domain, so no console-address choice is taken here.
     */
    private async HandleRequestPlacement(placements: PlacementRegistry, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        JsonApi.Drain(ctx.Request)
        const tenantId = ctx.Param(C.IdParam)
        const tenant = this.options.Directory.GetTenant(tenantId)
        if (tenant === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return
        }
        const live = placements.LiveFor(tenantId)[0]
        if (live !== undefined)
        {
            ctx.WriteJson(C.StatusOk, C.ToPlacementDto(live))
            return
        }
        const requestedBy = C.OperatorKeyOf(ctx)
        if (requestedBy === undefined)
        {
            ctx.WriteJson(C.StatusUnauthorized, { error: C.UnauthenticatedMessage })
            return
        }
        const record = await this.entitlements.Run({ ClientId: tenant.clientId, TenantId: tenantId }, [EntitledOperation.EnrolHive],
            () => placements.Request(tenant.clientId, tenantId, requestedBy))
        ctx.WriteJson(C.StatusCreated, C.ToPlacementDto(record))
    }

    /** POST /api/provision: a client, tenant and hive in one go (each new or `existing`), its one-time secrets revealed once. */
    private async HandleProvision(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const client = body.client as Record<string, unknown> | undefined
        const tenant = body.tenant as Record<string, unknown> | undefined
        const hive = body.hive as Record<string, unknown> | undefined
        if (!C.IsObject(client) || !C.IsObject(tenant) || !C.IsObject(hive))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.SubObjectRequiredMessage })
            return
        }
        const idsOk = C.NonEmpty(client.id) && C.NonEmpty(tenant.id) && C.NonEmpty(hive.id)
        if (!idsOk)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.IdRequiredMessage })
            return
        }
        // `existing: true` references a record that already exists; only its id is read.
        if (!C.OptionalBoolean(client.existing) || !C.OptionalBoolean(tenant.existing))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.ExistingFlagMessage })
            return
        }
        // The clients ledger owns clients: provisioning takes an existing one only.
        if (client.existing !== true)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.ExistingClientMessage })
            return
        }
        const existingTenant = tenant.existing === true
        if ((!existingTenant && typeof tenant.displayName !== 'string') || typeof hive.displayName !== 'string')
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.DisplayNameRequiredMessage })
            return
        }
        if (!existingTenant && !C.NonEmpty(tenant.ownerEmail))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.OwnerEmailRequiredMessage })
            return
        }
        if (!existingTenant && (tenant.id as string).startsWith(C.ReservedIdPrefix))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.ReservedIdMessage })
            return
        }
        const cluster = C.ParseCluster(hive.cluster)
        if (cluster === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.ClusterInvalidMessage + Object.values(HiveBackend).join(C.ValueListSeparator) })
            return
        }
        const registry = C.ParseRegistry(hive.registry)
        if (registry === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.RegistryInvalidMessage + Object.values(InfraMode).join(C.ValueListSeparator) })
            return
        }
        if (!C.OptionalString(hive.trustRootRef))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.OptionalStringMessage })
            return
        }
        // An ephemeral provision (body `tags` a disposable-only set) borns the new tenant and hive with those tags; the
        // variant made it Autonomous. A present but invalid `tags` field is a 400 (object-tag ceilings, B-tag-2).
        const bornTags = this.BornTags(ctx, body)
        if (bornTags === undefined)
        {
            return
        }
        // A per-call parent target: only for a NEW tenant this very request borns (a create is churn, so it needs a
        // `temporary` tag), so it can only ever provision a throwaway tenant against the supplied parent, never attach to an
        // existing (possibly production) one.
        let parentIdp: IParentIdpProvisioner | undefined
        if (C.ParentTargetRequested(body))
        {
            if (existingTenant)
            {
                ctx.WriteJson(C.StatusBadRequest, { error: C.ParentTargetNewTenantMessage })
                return
            }
            parentIdp = this.ResolveParentTarget(ctx, body, bornTags, ObjectTag.Temporary)
            if (parentIdp === undefined)
            {
                return
            }
        }
        try
        {
            const result = await this.orchestrator.Provision({
                client: { existing: true, id: client.id as string },
                tenant: existingTenant
                    ? { existing: true, id: tenant.id as string }
                    : { id: tenant.id as string, displayName: tenant.displayName as string, ownerEmail: tenant.ownerEmail as string },
                hive: { id: hive.id as string, displayName: hive.displayName, cluster, registry, trustRootRef: hive.trustRootRef as string | undefined },
                createdBy: ControlPlaneHost.OperatorKeyOf(ctx),
                tags: bornTags,
                ...(parentIdp === undefined ? {} : { parentIdp }),
            })
            // The one-time secrets (the Owner password only for a new tenant) are revealed exactly once here; never logged or stored.
            CacheControl.NoStore(ctx.Response)
            ctx.WriteJson(C.StatusCreated, { client: result.client, tenant: C.ToTenantDto(result.tenant), hive: result.hive, secrets: result.secrets })
        }
        catch (e)
        {
            if (e instanceof ProvisionFailedError)
            {
                ctx.WriteJson(C.StatusInternal, { error: e.message, rollback: e.rollback })
                return
            }
            throw e
        }
    }

    /** POST /api/orgs/:clientId/operators — seed a federated operator into the org parent realm and add it to a per-tenant
     *  operator group (never the org-admin group). Mints a password when none is given and reveals it once. (§6.3) */
    private async HandleSeedOrgOperator(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const clientId = ctx.Param(C.ClientIdParam)
        const group = typeof body.group === 'string' ? body.group : undefined
        if (typeof body.email !== 'string' || !C.PlausibleEmail(body.email) || !C.NonEmpty(body.principalId)
            || !C.NonEmpty(body.displayName) || group === undefined || !C.IsGroupPath(group)
            || (body.password !== undefined && (typeof body.password !== 'string' || body.password.length < C.MinOperatorPasswordLength)))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.OrgOperatorSeedFieldsMessage })
            return
        }
        // Seeding an operator is churn: a temporary tenant.
        const parentIdp = this.OrgOperatorParentIdp(ctx, body, clientId, ObjectTag.Temporary)
        if (parentIdp === undefined)
        {
            return
        }
        const password = typeof body.password === 'string' ? body.password : C.MintOperatorPassword()
        const account: ParentOperatorSeed = { email: body.email, principalId: body.principalId as string, displayName: body.displayName as string, password }
        await this.WithParentIdp(ctx, async () =>
        {
            // The group is created and its membership added at the parent; the account is seeded between the two. The group
            // guard (ReservedOperatorGroupError) fires on EnsureOperatorGroup first, so nothing is seeded for a refused group.
            await parentIdp.EnsureOperatorGroup(clientId, group)
            await parentIdp.SeedOperator(clientId, account)
            await parentIdp.AddOperatorToGroup(clientId, account.principalId, group)
            // The seeded password is revealed exactly once here; never logged or stored.
            CacheControl.NoStore(ctx.Response)
            ctx.WriteJson(C.StatusCreated, { clientId, principalId: account.principalId, group, password })
        })
    }

    /** POST /api/orgs/:clientId/operators/teardown — teardown of parent-realm operator artifacts: disable the named operator
     *  accounts and remove a per-tenant operator group and its memberships. Never the org-admin group. (§6.4) */
    private async HandleTeardownOrgOperator(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const clientId = ctx.Param(C.ClientIdParam)
        const group = body.group === undefined ? undefined : (typeof body.group === 'string' && C.IsGroupPath(body.group) ? body.group : null)
        const principals = C.StringList(body.principals)
        if (group === null || principals === null || (group === undefined && principals.length === 0))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.OrgOperatorTeardownFieldsMessage })
            return
        }
        // Tearing operators down is a delete: a teardown tenant.
        const parentIdp = this.OrgOperatorParentIdp(ctx, body, clientId, ObjectTag.Teardown)
        if (parentIdp === undefined)
        {
            return
        }
        await this.WithParentIdp(ctx, async () =>
        {
            for (const principalId of principals)
            {
                await parentIdp.SetOperatorDisabled(clientId, principalId, true)
            }
            if (group !== undefined)
            {
                await parentIdp.RemoveOperatorGroup(clientId, group)
            }
            ctx.WriteJson(C.StatusOk, { clientId, disabled: principals, removedGroup: group ?? null })
        })
    }

    /** POST /api/tenants/:id/realm/login-clients — register a confidential OIDC login client in the tenant's realm (for the
     *  federated-login e2e harness to drive the auth-code flow). The control plane mints the secret and reveals it once; the
     *  per-call tenant IdP target (the on-hive harness supplies the tenant hive IdP's `/_admin` URL, realm admin token and
     *  CA) is masked in the preview. Only for a disposable tenant tagged `temporary` (registering a client is churn). */
    private async HandleRegisterLoginClient(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const tenantId = ctx.Param(C.IdParam)
        const clientId = typeof body.clientId === 'string' ? body.clientId : undefined
        const redirectUris = C.ParseRedirectUris(body[C.RedirectUrisKey])
        if (clientId === undefined || !C.IsLoginClientId(clientId) || redirectUris === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.LoginClientFieldsMessage })
            return
        }
        // Registering a login client is churn: a temporary tenant.
        const client = this.ResolveTenantRealmClient(ctx, tenantId, body, ObjectTag.Temporary)
        if (client === undefined)
        {
            return
        }
        const secret = randomBytes(C.LoginClientSecretBytes).toString('base64url')
        await this.WithParentIdp(ctx, async () =>
        {
            await client.RegisterClient(tenantId, { clientId, redirectUris, secret })
            // The minted secret is revealed exactly once here; never logged or stored.
            CacheControl.NoStore(ctx.Response)
            ctx.WriteJson(C.StatusCreated, { tenantId, clientId, redirectUris, secret })
        })
    }

    /** POST /api/tenants/:id/realm/service-accounts — mint the e2e runner's service account in the tenant's own hive realm:
     *  register a `private_key_jwt`/JWKS machine client (`clientId` + the harness-supplied public `jwk`, ES256/RS256) and
     *  grant it the realm roles in `roleMappings`, so a hands-free run re-provisions the runner identity on each fresh
     *  disposable hive. Carries the per-call tenant IdP target (the frontdoor holds no tenant realm admin token); only for a
     *  disposable tenant tagged `temporary` (minting a client is churn). No secret is minted — the runner holds its own key. */
    private async HandleRegisterServiceAccount(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const tenantId = ctx.Param(C.IdParam)
        const clientId = typeof body.clientId === 'string' ? body.clientId : undefined
        const jwk = C.AsJwkObject(body[C.JwkKey])
        const mappings = C.ParseServiceAccountRoleMappings(body[C.RoleMappingsKey])
        if (clientId === undefined || !C.IsServiceAccountClientId(clientId) || jwk === undefined || mappings === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.ServiceAccountFieldsMessage })
            return
        }
        // Minting a service account is churn: a temporary tenant.
        const client = this.ResolveTenantRealmClient(ctx, tenantId, body, ObjectTag.Temporary)
        if (client === undefined)
        {
            return
        }
        await this.WithParentIdp(ctx, async () =>
        {
            await client.RegisterServiceAccount(tenantId, { clientId, jwk })
            // Grants are idempotent at the IdP; a mapping the realm already holds is accepted and left as it is.
            for (const mapping of mappings)
            {
                await client.AddRoleMapping(tenantId, mapping)
            }
            ctx.WriteJson(C.StatusCreated, { tenantId, clientId, roles: mappings.map(m => m.role) })
        })
    }

    /** A service-account client id the mint accepts: lowercase, 3-63 chars of `[a-z0-9-]` starting with a letter (the
     *  tenant IdP's own `service-accounts` rule), and neither a broker client (`broker-`) nor an IdP-reserved id (`_`). */
    private static IsServiceAccountClientId(value: string): boolean
    {
        const C = ControlPlaneHost
        return C.ServiceAccountClientIdPattern.test(value)
            && !value.startsWith(C.BrokerClientPrefix) && !value.startsWith(C.ReservedIdPrefix)
    }

    /** A request's `jwk` as a plain JSON object (a public JWK); undefined when absent, null, an array, or not an object.
     *  The tenant IdP validates the real key shape (ES256 on P-256, or RS256); this is a clean 400 for obvious garbage. */
    private static AsJwkObject(value: unknown): Record<string, unknown> | undefined
    {
        return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
    }

    /** A request's optional `roleMappings` as 0-16 realm role mappings; undefined (a 400) when the field is present but not
     *  such an array or any entry is malformed. Absent or an empty array grants nothing (a registration without a grant is
     *  valid). The tenant IdP validates the role and member again at the grant. */
    private static ParseServiceAccountRoleMappings(value: unknown): readonly IdpRoleMapping[] | undefined
    {
        const C = ControlPlaneHost
        if (value === undefined)
        {
            return []
        }
        if (!Array.isArray(value) || value.length > C.MaxRoleMappings)
        {
            return undefined
        }
        const out: IdpRoleMapping[] = []
        for (const entry of value)
        {
            const mapping = C.ParseRoleMapping(entry)
            if (mapping === undefined)
            {
                return undefined
            }
            out.push(mapping)
        }
        return out
    }

    /** One `{ role, member: { kind, source?, value } }` role mapping; undefined when a field is missing, over length, or the
     *  member kind is not one the IdP admin API accepts. `source` is required for the federated kinds, omitted for `account`. */
    private static ParseRoleMapping(entry: unknown): IdpRoleMapping | undefined
    {
        const C = ControlPlaneHost
        if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
        {
            return undefined
        }
        const record = entry as Record<string, unknown>
        const role = record[C.RoleKey]
        const member = record[C.MemberKey]
        if (typeof role !== 'string' || role.length === 0 || role.length > C.MaxRoleFieldLength
            || typeof member !== 'object' || member === null || Array.isArray(member))
        {
            return undefined
        }
        const memberRecord = member as Record<string, unknown>
        const kind = C.AsRoleMemberKind(memberRecord[C.MemberKindKey])
        const source = memberRecord[C.MemberSourceKey]
        const memberValue = memberRecord[C.MemberValueKey]
        if (kind === undefined || typeof memberValue !== 'string' || memberValue.length === 0 || memberValue.length > C.MaxRoleFieldLength)
        {
            return undefined
        }
        if (kind === IdpRoleMemberKind.Account)
        {
            return { role, member: { kind, value: memberValue } }
        }
        if (typeof source !== 'string' || source.length === 0 || source.length > C.MaxRoleFieldLength)
        {
            return undefined
        }
        return { role, member: { kind, source, value: memberValue } }
    }

    /** The `member.kind` of a role mapping as its enum member, or undefined when it is not a value the IdP admin API accepts. */
    private static AsRoleMemberKind(value: unknown): IdpRoleMemberKind | undefined
    {
        return typeof value === 'string' && (Object.values(IdpRoleMemberKind) as string[]).includes(value) ? value as IdpRoleMemberKind : undefined
    }

    /** DELETE /api/tenants/:id/realm/login-clients/:clientId — remove a login client from the tenant's realm. Idempotent.
     *  Carries the same per-call tenant IdP target in its body (the frontdoor holds no tenant realm admin token). */
    private async HandleDeregisterLoginClient(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const tenantId = ctx.Param(C.IdParam)
        const clientId = ctx.Param(C.ClientIdParam)
        // Deregistering a login client is a delete: a teardown tenant.
        const client = this.ResolveTenantRealmClient(ctx, tenantId, body, ObjectTag.Teardown)
        if (client === undefined)
        {
            return
        }
        await this.WithParentIdp(ctx, async () =>
        {
            await client.DeregisterClient(tenantId, clientId)
            ctx.WriteJson(C.StatusOk, { tenantId, clientId, deregistered: true })
        })
    }

    /** POST /api/tenants/:id/realm/owner-password — set a fresh Owner (break-glass) password in the tenant's own hive realm
     *  and reveal it once (NoStore), never stored or logged. Only for a disposable tenant tagged `temporary` (resetting the
     *  owner password is churn; DisposableTenant), and the
     *  per-call tenant IdP target it carries is never echoed. The Owner principal reset is the tenant record's own
     *  ownerPrincipalId (never caller-supplied), so this can only ever reset the recorded Owner of the named tenant. The
     *  counterpart of platform.tenant.reset-owner-password for a hosted (in-hive) realm the frontdoor holds no admin token for. */
    private async HandleResetTenantRealmOwnerPassword(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const tenantId = ctx.Param(C.IdParam)
        // Resetting the owner password is churn: a temporary tenant.
        const tenant = this.DisposableTenant(ctx, tenantId, ObjectTag.Temporary)
        if (tenant === undefined)
        {
            return
        }
        if (tenant.ownerPrincipalId === undefined || tenant.ownerEmail === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.TenantRealmOwnerNotRecordedMessage })
            return
        }
        const client = this.ResolveTenantRealmClient(ctx, tenantId, body, ObjectTag.Temporary)
        if (client === undefined)
        {
            return
        }
        const ownerPrincipalId = tenant.ownerPrincipalId
        // The owner account the realm seeded signs in as `owner@<console host>` (the hosted engine's chart default); the
        // tenant record's `ownerEmail` is the pre-placement placeholder and does NOT authenticate, so recover the real
        // address from the resolved sign-in host. The target re-parse cannot fail — ResolveTenantRealmClient validated it
        // above — and the record value is the fallback if its host is somehow unreadable.
        const target = ParentTarget.Parse(body[C.IdpTargetKey], body[C.IdpTargetCredentialKey])
        const idpHost = target === undefined ? undefined : ParentTarget.HostOf(target.PublicIssuerBase)
        const ownerEmail = idpHost === undefined ? tenant.ownerEmail : C.OwnerEmailLocalPart + HiveNames.ConsoleHostOfIdpHost(idpHost)
        const ownerPassword = randomBytes(C.OwnerPasswordBytes).toString('base64url')
        await this.WithParentIdp(ctx, async () =>
        {
            await client.ResetPassword(tenantId, ownerPrincipalId, ownerPassword)
            // The fresh Owner password is revealed exactly once here; never logged or stored.
            CacheControl.NoStore(ctx.Response)
            ctx.WriteJson(C.StatusOk, { tenantId, ownerEmail, ownerPassword })
        })
    }

    /** POST /api/tenants/:id/federate — federate an existing hosted tenant against the control plane's CONFIGURED org parent
     *  (the governed path for a tenant created hosted, create + placement, whose realm the new-tenant provision federation
     *  never reached, so human/federated login could not work). Idempotent; registers a broker client at the REAL org parent
     *  (the configured seam), so — unlike the per-call login-client / seed / reset actions — it is approval-gated. Confined to
     *  a disposable tenant tagged `temporary` (federation is churn setup; DisposableTenant). Returns the org parent issuer /
     *  realm, the tenant's broker client id and the operator groups that map to `admin`; never the broker secret, which is
     *  sealed and reaches the hive only through the signed ParentLinkGrant. */
    private async HandleFederateTenant(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const tenantId = ctx.Param(C.IdParam)
        // Federation is churn setup for a disposable test tenant.
        const tenant = this.DisposableTenant(ctx, tenantId, ObjectTag.Temporary)
        if (tenant === undefined)
        {
            return
        }
        await this.WithParentIdp(ctx, async () =>
        {
            const result = await this.orchestrator.FederateTenant(tenantId)
            if (result === undefined)
            {
                ctx.WriteJson(C.StatusConflict, { error: C.ParentIdpNotConfiguredMessage })
                return
            }
            ctx.WriteJson(C.StatusOk, { tenantId, clientId: tenant.clientId, ...result })
        })
    }

    /**
     * Create a RUNTIME environment on a disposable (temporary) test tenant's hive: resolve the tenant's enrolled hive
     * and issue a signed create-environment intent the hive applies. The platform plane's governed counterpart of the
     * customer API's RequestEnvironment. DisposableTenant(Temporary) confines it to a temporary test tenant; a repeated
     * create of the same environment answers the same open intent, and an intent refusal maps to its wire status.
     */
    /** POST /api/tenants/:id/realm/target — read back a disposable tenant's IdP admin target + credential from its serving
     *  hive, so the hands-free fed-login runner need not capture the sealed admin token + CA host-side. */
    private async HandleReadTenantRealmTarget(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const reader = this.options.TenantRealmTargets
        if (reader === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.TenantRealmUnavailableMessage })
            return
        }
        const tenantId = ctx.Param(C.IdParam)
        // Reading the realm admin credential is churn for a disposable test tenant (temporary, and never production).
        const tenant = this.DisposableTenant(ctx, tenantId, ObjectTag.Temporary)
        if (tenant === undefined)
        {
            return
        }
        const hive = this.options.Directory.ListHives(tenantId)[0]
        if (hive === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.NoHiveForTenantMessage })
            return
        }
        try
        {
            const target = await reader.Read(tenantId, hive)
            // The admin token + CA are revealed exactly once here (NoStore); never logged, and never added to the audit note.
            CacheControl.NoStore(ctx.Response)
            ctx.WriteJson(C.StatusOk, target)
        }
        catch (error)
        {
            if (error instanceof TenantIdpUnreachableError || error instanceof TenantIdpCredentialUnreadableError)
            {
                ctx.WriteJson(C.StatusConflict, { error: error.message })
                return
            }
            throw error
        }
    }

    private async HandleCreateEnvironment(intents: OperatorIntentRoutes, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const tenantId = ctx.Param(C.IdParam)
        // Creating an environment (a dev env by default) is churn setup for a disposable test tenant.
        const tenant = this.DisposableTenant(ctx, tenantId, ObjectTag.Temporary)
        if (tenant === undefined)
        {
            return
        }
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (!C.NonEmpty(body[C.BodyFieldEnvironment]))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.EnvironmentRequiredMessage })
            return
        }
        const hive = this.options.Directory.ListHives(tenantId)[0]
        if (hive === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.NoHiveForTenantMessage })
            return
        }
        const environment = body[C.BodyFieldEnvironment] as string
        const purpose = typeof body[C.BodyFieldPurpose] === 'string' ? body[C.BodyFieldPurpose] as string : undefined
        const publishedBy = C.PublishedByPrefix + OperatorRoleClaims.PrincipalOf(ctx.RequireSession()).email
        try
        {
            const record = await intents.RequestEnvironment(hive.id, environment, purpose, publishedBy)
            ctx.NoteAudit(environment)
            ctx.WriteJson(C.StatusCreated, { tenantId, hiveId: hive.id, environment, intentId: record.id })
        }
        catch (error)
        {
            if (error instanceof IntentRefusedError)
            {
                ctx.WriteJson(error.Status, { error: error.message, code: error.Code })
                return
            }
            throw error
        }
    }

    /** POST /api/hives/:id/deploy-template — deploy an instance of a catalog template onto the hive (templatized hives,
     *  phase 3a). The generalised form of env-create: it resolves the template named in the body and, for `pragmatic-env`,
     *  carves the runtime environment exactly as HandleCreateEnvironment does (one signed CreateEnvironment intent the hive
     *  applies). The gate has already folded the action's Autonomous ceiling with the hive's object tags (hiveMutate —
     *  Autonomous onto a disposable hive, Supervised onto an untagged/production one), so the handler just does the work.
     *  Every other template resolves its parameter schema against the body and publishes a deploy-template intent
     *  (components from the payload, validated parameter values) that the hive's agent installs. A body naming no known
     *  template is refused 404, a missing environment or bad parameter 400. */
    private async HandleDeployTemplate(templates: HiveTemplateLibrary, intents: OperatorIntentRoutes, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const hiveId = ctx.Param(C.IdParam)
        const hive = this.options.Directory.GetHive(hiveId)
        if (hive === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.DeployHiveNotFoundMessage })
            return
        }
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (!C.NonEmpty(body[C.BodyFieldTemplate]))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TemplateRequiredMessage })
            return
        }
        const template = templates.GetTemplate(body[C.BodyFieldTemplate] as string)
        if (template === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.UnknownTemplateMessage })
            return
        }
        if (!C.NonEmpty(body[C.BodyFieldEnvironment]))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.EnvironmentRequiredMessage })
            return
        }
        const environment = body[C.BodyFieldEnvironment] as string
        const carve = C.RequiresConsoleCarve(template)
        // A workload (non-carve) template fills its parameter schema from the body; resolve + validate before anything is published,
        // so a bad value is refused 400 rather than signed into an intent the hive's agent cannot satisfy.
        let parameters: readonly { name: string, value: string }[] = []
        if (!carve)
        {
            const resolved = C.ResolveTemplateParameters(template, body[C.BodyFieldParameters])
            if ('error' in resolved)
            {
                ctx.WriteJson(C.StatusBadRequest, { error: resolved.error })
                return
            }
            parameters = resolved.parameters
        }
        const publishedBy = C.PublishedByPrefix + OperatorRoleClaims.PrincipalOf(ctx.RequireSession()).email
        try
        {
            // A carve template keeps the env-create parity path (one create-environment intent the console carves);
            // every other template publishes a deploy-template intent whose components the hive's agent installs.
            const record = carve
                ? await intents.RequestEnvironment(hive.id, environment, typeof body[C.BodyFieldPurpose] === 'string' ? body[C.BodyFieldPurpose] as string : undefined, publishedBy)
                : await intents.RequestDeployTemplate(hive.id, template.id, environment, template.payload.components.map(component => ({ name: component.name, chart: component.chart, digest: component.digest })), parameters, publishedBy)
            ctx.NoteAudit(environment)
            ctx.WriteJson(C.StatusCreated, { hiveId: hive.id, templateId: template.id, environment, intentId: record.id })
        }
        catch (error)
        {
            if (error instanceof IntentRefusedError)
            {
                ctx.WriteJson(error.Status, { error: error.message, code: error.Code })
                return
            }
            throw error
        }
    }

    /**
     * Deletes a deployed template instance from a hive, for the operator / automation instance-delete action (POST
     * `/api/hives/:id/undeploy-template` `{ templateId, environment }`). Resolves the template, then publishes an
     * undeploy-template intent naming the template's component names in `environment` — the hive's agent uninstalls
     * each one (the mirror of HandleDeployTemplate). The engine template (`pragmatic-env`) is refused 409: its
     * environment is carved inside the running engine, not a set of installed charts, so it is torn down through the
     * tenant/hive teardown cascade, not this action. A body naming no known template is refused 404, a missing
     * templateId or environment 400.
     */
    private async HandleDeleteInstance(templates: HiveTemplateLibrary, intents: OperatorIntentRoutes, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const hiveId = ctx.Param(C.IdParam)
        const hive = this.options.Directory.GetHive(hiveId)
        if (hive === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.DeployHiveNotFoundMessage })
            return
        }
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (!C.NonEmpty(body[C.BodyFieldTemplate]))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TemplateRequiredMessage })
            return
        }
        const template = templates.GetTemplate(body[C.BodyFieldTemplate] as string)
        if (template === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.UnknownTemplateMessage })
            return
        }
        if (!C.NonEmpty(body[C.BodyFieldEnvironment]))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.EnvironmentRequiredMessage })
            return
        }
        const environment = body[C.BodyFieldEnvironment] as string
        if (C.RequiresConsoleCarve(template))
        {
            ctx.WriteJson(C.StatusConflict, { error: C.EngineUndeployMessage })
            return
        }
        const components = template.payload.components.map(component => component.name)
        const publishedBy = C.PublishedByPrefix + OperatorRoleClaims.PrincipalOf(ctx.RequireSession()).email
        try
        {
            const record = await intents.RequestUndeployTemplate(hive.id, environment, components, publishedBy)
            ctx.NoteAudit(environment)
            ctx.WriteJson(C.StatusCreated, { hiveId: hive.id, templateId: template.id, environment, intentId: record.id })
        }
        catch (error)
        {
            if (error instanceof IntentRefusedError)
            {
                ctx.WriteJson(error.Status, { error: error.message, code: error.Code })
                return
            }
            throw error
        }
    }

    /**
     * Whether a template's instance is carved inside the running engine (its identity realm, graph and persistence
     * procured in the in-cluster console) rather than installed as a workload by the hive's agent. Capability-driven:
     * it keys on the template's DECLARED capabilities, not a hardcoded template id. A template declaring any
     * in-engine-carve capability (Identity / Graph / Persistence) takes the carve path; one declaring only external
     * seams (Ingress / Egress) or none is a plain Helm install. `pragmatic-env` declares all four so it carves exactly
     * as before, and `proof-app` declares only Ingress so it installs — behaviour unchanged, the fork no longer id-bound.
     */
    private static RequiresConsoleCarve(template: HiveTemplateRecord): boolean
    {
        return template.capabilities.some(capability => ControlPlaneHost.ConsoleCarveCapabilities.has(capability))
    }

    /** The capabilities a template can only get by being carved inside the running engine (vs. installed as a
     *  workload): the in-cluster identity realm, the graph, and the environment's persistence. Ingress and Egress are
     *  satisfied outside the engine, so they do not force the carve path. */
    private static readonly ConsoleCarveCapabilities: ReadonlySet<TemplateCapability> = new Set([TemplateCapability.Identity, TemplateCapability.Graph, TemplateCapability.Persistence])

    /**
     * Resolves a template's declared parameters against the `parameters` object of a deploy body: every required
     * parameter must have a value (supplied or a declared default), every supplied value must match its declared type
     * (and, for an enum, be one of its values), and no unsupplied parameter name is accepted (a typo is refused, not
     * silently dropped). Returns the resolved name/value pairs (each value as the string the protocol carries), or a
     * single `{ error }` describing the first problem. A template with no parameters and no body object resolves to none.
     */
    private static ResolveTemplateParameters(template: HiveTemplateRecord, raw: unknown): { parameters: { name: string, value: string }[] } | { error: string }
    {
        const C = ControlPlaneHost
        if (raw !== undefined && (typeof raw !== 'object' || raw === null || Array.isArray(raw)))
        {
            return { error: C.ParametersObjectMessage }
        }
        const supplied = (raw ?? {}) as Record<string, unknown>
        const declared = new Set(template.parameters.map(parameter => parameter.name))
        for (const name of Object.keys(supplied))
        {
            if (!declared.has(name))
            {
                return { error: C.UnknownParameterMessage + name }
            }
        }
        const parameters: { name: string, value: string }[] = []
        for (const parameter of template.parameters)
        {
            const value = supplied[parameter.name]
            if (value === undefined)
            {
                if (parameter.default !== undefined)
                {
                    parameters.push({ name: parameter.name, value: parameter.default })
                }
                else if (parameter.required)
                {
                    return { error: C.MissingParameterMessage + parameter.name }
                }
                continue
            }
            const encoded = C.EncodeParameterValue(parameter, value)
            if (encoded === undefined)
            {
                return { error: C.InvalidParameterMessage + parameter.name }
            }
            parameters.push({ name: parameter.name, value: encoded })
        }
        return { parameters }
    }

    /** The wire string for a supplied parameter value, when it matches the parameter's declared type (and, for an enum,
     *  is one of its values); undefined when it does not. Numbers must be finite; booleans and strings pass through. */
    private static EncodeParameterValue(parameter: TemplateParameter, value: unknown): string | undefined
    {
        switch (parameter.type)
        {
            case TemplateParameterType.String:
                return typeof value === 'string' ? value : undefined
            case TemplateParameterType.Number:
                return typeof value === 'number' && Number.isFinite(value) ? String(value) : undefined
            case TemplateParameterType.Boolean:
                return typeof value === 'boolean' ? String(value) : undefined
            case TemplateParameterType.Enum:
                return typeof value === 'string' && (parameter.values ?? []).includes(value) ? value : undefined
            default:
                return undefined
        }
    }

    /** POST /api/tenants/:id/org-principal — seed a federated principal into the org parent realm for a disposable tenant's
     *  run (tagged `temporary`; seeding a principal is churn). By default group-less, so no tenant realm maps it and deny-by-default leaves it with no admin anywhere
     *  (the "no implicit admin" assertion). With `operator: true` it is also added to THIS tenant's own per-tenant admin
     *  group (PerTenantGroupOf — server-derived, never caller-supplied), the group only this tenant's realm maps to `admin`,
     *  so the operator is admin on this disposable tenant alone (the federated-operator + isolation assertions). The
     *  principal id is MINTED here (never caller-supplied) and recorded on the tenant ledger, so this can only ever touch an
     *  id minted for this disposable tenant, never a staff principal. Mints a password when none is given and reveals it
     *  once. */
    private async HandleSeedOrgPrincipal(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        const tenantId = ctx.Param(C.IdParam)
        // Seeding a principal is churn: a temporary tenant.
        const tenant = this.DisposableTenant(ctx, tenantId, ObjectTag.Temporary)
        if (tenant === undefined)
        {
            return
        }
        if (typeof body.email !== 'string' || !C.PlausibleEmail(body.email) || !C.NonEmpty(body.displayName)
            || (body.password !== undefined && (typeof body.password !== 'string' || body.password.length < C.MinOperatorPasswordLength)))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.OrgPrincipalFieldsMessage })
            return
        }
        const parentIdp = this.options.ParentIdp
        if (parentIdp === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.ParentIdpNotConfiguredMessage })
            return
        }
        // The principal id is MINTED (never caller-supplied): `<tenantId>-e2e-<random>`. The random suffix means it can
        // never alias a pre-existing staff account, and recording it on the tenant ledger (before seeding, so a failed
        // seed still leaves a disable-able record) is what makes teardown provably unable to touch a non-minted id.
        const principalId = tenantId + C.TestPrincipalInfix + randomBytes(C.TestPrincipalIdBytes).toString('base64url')
        const password = typeof body.password === 'string' ? body.password : C.MintOperatorPassword()
        const account: ParentOperatorSeed = { email: body.email, principalId, displayName: body.displayName as string, password }
        // Optional operator mode: also add the minted principal to THIS tenant's own per-tenant admin group (for the
        // federated-operator check). The group is server-derived (PerTenantGroupOf), never caller-supplied, so an operator
        // seeded here is admin on this disposable tenant alone — never the org-admin group, never another tenant's group.
        const asOperator = body[C.BodyFieldOperator] === true
        await this.options.Directory.AddTenantTestPrincipal(tenantId, principalId)
        await this.WithParentIdp(ctx, async () =>
        {
            await parentIdp.SeedOperator(tenant.clientId, account)
            let group: string | undefined
            if (asOperator)
            {
                group = parentIdp.PerTenantGroupOf(tenantId)
                await parentIdp.EnsureOperatorGroup(tenant.clientId, group)
                await parentIdp.AddOperatorToGroup(tenant.clientId, principalId, group)
            }
            // The seeded password is revealed exactly once here; never logged or stored.
            CacheControl.NoStore(ctx.Response)
            ctx.WriteJson(C.StatusCreated, { tenantId, clientId: tenant.clientId, principalId, email: body.email, password, ...(group === undefined ? {} : { group }) })
        })
    }

    /** DELETE /api/tenants/:id/org-principal/:principalId — disable a group-less org-parent principal seeded for this
     *  disposable tenant. The principal id must be namespaced to the tenant id, so teardown can only ever disable an id
     *  minted for this tenant, never a staff principal. Idempotent at the IdP (SetAccountDisabled). */
    private async HandleTeardownOrgPrincipal(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const tenantId = ctx.Param(C.IdParam)
        const principalId = ctx.Param(C.PrincipalIdParam)
        // Tearing a principal down is a delete: a teardown tenant.
        const tenant = this.DisposableTenant(ctx, tenantId, ObjectTag.Teardown)
        if (tenant === undefined)
        {
            return
        }
        const parentIdp = this.options.ParentIdp
        if (parentIdp === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.ParentIdpNotConfiguredMessage })
            return
        }
        // Load-bearing: only a principal id the control plane MINTED for this tenant (recorded on its ledger) may be
        // disabled. A staff principal in the shared org realm is never on the ledger, so teardown can never disable it,
        // whatever the tenant id. 404 for any id this tenant did not mint.
        if (tenant.testPrincipals?.includes(principalId) !== true)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return
        }
        await this.WithParentIdp(ctx, async () =>
        {
            await parentIdp.SetOperatorDisabled(tenant.clientId, principalId, true)
            await this.options.Directory.RemoveTenantTestPrincipal(tenantId, principalId)
            ctx.WriteJson(C.StatusOk, { tenantId, clientId: tenant.clientId, principalId, disabled: true })
        })
    }

    /** DELETE /api/tenants/:id/broker-client — deregister the tenant's broker client at its org parent realm (teardown
     *  hygiene: run before deleting a federated test tenant so no broker client is left orphaned). Only for a
     *  disposable tenant tagged `teardown` (deregistering a broker is a delete); a production tenant's broker client is never removed autonomously. Idempotent. */
    private async HandleDeregisterBroker(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const tenantId = ctx.Param(C.IdParam)
        // Deregistering a broker is a delete: a teardown tenant.
        const tenant = this.DisposableTenant(ctx, tenantId, ObjectTag.Teardown)
        if (tenant === undefined)
        {
            return
        }
        const parentIdp = this.options.ParentIdp
        if (parentIdp === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.ParentIdpNotConfiguredMessage })
            return
        }
        await this.WithParentIdp(ctx, async () =>
        {
            await parentIdp.Deregister(tenant.clientId, tenantId)
            ctx.WriteJson(C.StatusOk, { tenantId, clientId: tenant.clientId, deregistered: true })
        })
    }

    /** DELETE /api/orgs/:clientId/broker-clients/:tenantId — remove a broker client (`broker-<tenantId>`) an org parent
     *  realm (`org-<clientId>`) still holds after its disposable test tenant was deleted (teardown hygiene for a run that
     *  tore the tenant down before deregistering its broker, or whose deregister failed). There is no tenant record left to
     *  tag-check, so two independent handler guards stand in for the usual tag governance, each on its own sufficient to
     *  keep this off staff's (and any live/production) broker:
     *   1. the tenant id must carry the reserved disposable-test prefix (`IsDisposableTestTenantId`) — a production tenant
     *      can never be born with it through the governed create surface, so `broker-<prefix>…` is provably a test broker;
     *   2. no live tenant may still hold that id (`GetTenant` undefined) — a live tenant's broker is removed through
     *      `platform.tenant.deregister-broker`, which tag-checks the tenant. Staff's tenant is permanently live, so this
     *      alone bars staff even were the prefix guard somehow satisfied.
     *  Idempotent at the parent (Deregister of an absent client is not an error). */
    private async HandleDeregisterOrphanBroker(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const clientId = ctx.Param(C.ClientIdParam)
        const tenantId = ctx.Param(C.TenantIdParam)
        if (!C.IsDisposableTestTenantId(tenantId))
        {
            ctx.WriteJson(C.StatusForbidden, { error: C.OrphanBrokerNotDisposableMessage })
            return
        }
        if (this.options.Directory.GetTenant(tenantId) !== undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.OrphanBrokerTenantLiveMessage })
            return
        }
        const parentIdp = this.options.ParentIdp
        if (parentIdp === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.ParentIdpNotConfiguredMessage })
            return
        }
        await this.WithParentIdp(ctx, async () =>
        {
            await parentIdp.Deregister(clientId, tenantId)
            ctx.WriteJson(C.StatusOk, { clientId, tenantId, brokerClientId: C.BrokerClientPrefix + tenantId, deregistered: true })
        })
    }

    /** Whether a tenant id is a disposable test-tenant id: it carries the reserved test prefix and has at least one
     *  character beyond it. Load-bearing for the orphan-broker guard — see HandleDeregisterOrphanBroker and
     *  ReservedTestTenantPrefix. The production create surface refuses this prefix, so it can only ever name a test tenant. */
    private static IsDisposableTestTenantId(tenantId: string): boolean
    {
        const C = ControlPlaneHost
        return tenantId.startsWith(C.ReservedTestTenantPrefix) && tenantId.length > C.ReservedTestTenantPrefix.length
    }

    /** The tenant named by a tenant-keyed federated-login action, or undefined with the error response written: 404 for an
     *  unknown tenant, 403 when its tags do not make it disposable for `required` (temporary for a churn action, teardown
     *  for a delete action; never production), so these actions can only ever act for a disposable test tenant. The gate
     *  already folds the same tags into the ceiling; this is the load-bearing handler-side check. */
    /** The 403 reason a tenant's tags did not make it disposable for `required`: teardown (a delete action) or temporary
     *  (a churn action). */
    private static NotDisposableMessageFor(required: ObjectTag): string
    {
        const C = ControlPlaneHost
        return required === ObjectTag.Teardown ? C.DeleteNotDisposableMessage : C.ChurnNotDisposableMessage
    }

    private DisposableTenant(ctx: RequestContext, tenantId: string, required: ObjectTag): TenantRecord | undefined
    {
        const C = ControlPlaneHost
        const tenant = this.options.Directory.GetTenant(tenantId)
        if (tenant === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return undefined
        }
        if (!ParentTargetPolicy.AllowsTag(tenant.tags, required))
        {
            ctx.WriteJson(C.StatusForbidden, { error: C.NotDisposableMessageFor(required) })
            return undefined
        }
        return tenant
    }

    /** The tenant-realm admin client for a request's per-call tenant IdP target, or undefined with the error response
     *  written: 404 for an unknown tenant, 409 when the tenant-realm seam is off, 400 for a malformed target, 403 when the
     *  tenant's tags do not make it disposable for `required` (temporary for a churn action, teardown for a delete action)
     *  or the target names the production parent. The target and its credential never appear in a response. */
    private ResolveTenantRealmClient(ctx: RequestContext, tenantId: string, body: Record<string, unknown>, required: ObjectTag): ITenantRealmClient | undefined
    {
        const C = ControlPlaneHost
        const tenant = this.options.Directory.GetTenant(tenantId)
        if (tenant === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return undefined
        }
        const realms = this.options.TenantRealms
        if (realms === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.TenantRealmUnavailableMessage })
            return undefined
        }
        const target = ParentTarget.Parse(body[C.IdpTargetKey], body[C.IdpTargetCredentialKey])
        if (target === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.IdpTargetInvalidMessage })
            return undefined
        }
        if (!ParentTargetPolicy.AllowsTag(tenant.tags, required))
        {
            ctx.WriteJson(C.StatusForbidden, { error: C.NotDisposableMessageFor(required) })
            return undefined
        }
        if (realms.Policy.IsProduction(target))
        {
            ctx.WriteJson(C.StatusForbidden, { error: C.IdpTargetProductionMessage })
            return undefined
        }
        const caIssue = target.CaRootIssue()
        if (caIssue !== undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: caIssue })
            return undefined
        }
        return realms.Client(target)
    }

    /** A login client id a login-client register accepts: 1-128 chars of `[A-Za-z0-9._-]` starting alphanumeric, and
     *  neither a broker client (`broker-`) nor an IdP-reserved id (`_`). */
    private static IsLoginClientId(value: string): boolean
    {
        const C = ControlPlaneHost
        return value.length > 0 && value.length <= C.MaxLoginClientIdLength && C.LoginClientIdPattern.test(value)
            && !value.startsWith(C.BrokerClientPrefix) && !value.startsWith(C.ReservedIdPrefix)
    }

    /** A request's `redirectUris` as 1-8 https-or-loopback URLs (no fragment or credentials); undefined when the field is
     *  absent, not such an array, or any entry is not a valid redirect URI. */
    private static ParseRedirectUris(value: unknown): readonly string[] | undefined
    {
        const C = ControlPlaneHost
        if (!Array.isArray(value) || value.length === 0 || value.length > C.MaxRedirectUris)
        {
            return undefined
        }
        const out: string[] = []
        for (const entry of value)
        {
            if (typeof entry !== 'string' || !C.IsRedirectUri(entry))
            {
                return undefined
            }
            out.push(entry)
        }
        return out
    }

    /** A redirect URI the console accepts for a login client: https, or http on a loopback host; no fragment or credentials.
     *  The tenant IdP validates again at registration; this gives a clean 400 for an obviously malformed URI. */
    private static IsRedirectUri(value: string): boolean
    {
        const C = ControlPlaneHost
        if (value.length === 0 || value.length > C.MaxRedirectUriLength)
        {
            return false
        }
        let url: URL
        try
        {
            url = new URL(value)
        }
        catch
        {
            return false
        }
        if (url.hash !== '' || url.username !== '' || url.password !== '')
        {
            return false
        }
        if (url.protocol === C.HttpsProtocol)
        {
            return true
        }
        return url.protocol === C.HttpProtocol && C.LoopbackHosts.has(url.hostname.toLowerCase())
    }

    /**
     * The parent IdP an org-operator action (seed / teardown) acts on. With a per-call parent target in the body, the
     * supplied parent — for the tenant named by `tenantId`, which must belong to this client and be disposable for the
     * action's capability (`required`: `temporary` for seed, `teardown` for teardown; never `production`), so the override
     * can only ever manage a throwaway tenant's operators; otherwise the control plane's own configured parent (409 when
     * that seam is off). undefined when an error response has been written.
     */
    private OrgOperatorParentIdp(ctx: RequestContext, body: Record<string, unknown>, clientId: string, required: ObjectTag): IParentIdpProvisioner | undefined
    {
        const C = ControlPlaneHost
        if (!C.ParentTargetRequested(body))
        {
            if (this.options.ParentIdp === undefined)
            {
                ctx.WriteJson(C.StatusConflict, { error: C.ParentIdpNotConfiguredMessage })
            }
            return this.options.ParentIdp
        }
        if (!C.NonEmpty(body[C.TenantIdKey]))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.ParentTargetTenantIdMessage })
            return undefined
        }
        const tenant = this.options.Directory.GetTenant(body[C.TenantIdKey] as string)
        if (tenant === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return undefined
        }
        // A tenant of another client is refused with the same answer as an untagged one: the override reaches only this
        // client's own throwaway tenant.
        const tags = tenant.clientId === clientId ? tenant.tags : undefined
        return this.ResolveParentTarget(ctx, body, tags, required)
    }

    /** Whether a request body carries a per-call parent target (either part): the request is then handled as an override. */
    private static ParentTargetRequested(body: Record<string, unknown>): boolean
    {
        return ControlPlaneHost.ParentTargetKey in body || ControlPlaneHost.ParentTargetCredentialKey in body
    }

    /**
     * The provisioner for a request's per-call parent target, or undefined with the error response written: 409 when the
     * control plane has no targets seam, 400 for a malformed target, 403 when the tenant (its `tags`) is not disposable for
     * churn (a per-call parent target only ever borns a new tenant, so it needs `temporary`, never `production`), or when
     * the target names the production parent. The target and its credential never appear in a response.
     */
    private ResolveParentTarget(ctx: RequestContext, body: Record<string, unknown>, tags: readonly ObjectTag[] | undefined, required: ObjectTag): IParentIdpProvisioner | undefined
    {
        const C = ControlPlaneHost
        const targets = this.options.ParentTargets
        if (targets === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.ParentTargetUnavailableMessage })
            return undefined
        }
        const target = ParentTarget.Parse(body[C.ParentTargetKey], body[C.ParentTargetCredentialKey])
        if (target === undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.ParentTargetInvalidMessage })
            return undefined
        }
        if (!ParentTargetPolicy.AllowsTag(tags, required))
        {
            ctx.WriteJson(C.StatusForbidden, { error: C.NotDisposableMessageFor(required) })
            return undefined
        }
        if (targets.Policy.IsProduction(target))
        {
            ctx.WriteJson(C.StatusForbidden, { error: C.ParentTargetProductionMessage })
            return undefined
        }
        const caIssue = target.CaRootIssue()
        if (caIssue !== undefined)
        {
            ctx.WriteJson(C.StatusBadRequest, { error: caIssue })
            return undefined
        }
        return targets.Provisioner(target)
    }

    /** Runs a parent-IdP operation, mapping its failures to a meaningful status with a fixed safe message (never the
     *  parent's own text): the reserved-group guard to 403; an upstream admin rejection to 404 / 409 when it names the
     *  resource state the caller referenced (an absent realm/account/client, or a conflict the caller can act on),
     *  otherwise 502 — the upstream's own status and sanitized code ride in the body in every case; a transport timeout
     *  to 504, any other transport failure (TLS, refused, reset) to 502, with the Node transport code in the body.
     *  Other errors propagate to the pipeline. */
    private async WithParentIdp(ctx: RequestContext, work: () => Promise<void>): Promise<void>
    {
        const C = ControlPlaneHost
        try
        {
            await work()
        }
        catch (e)
        {
            if (e instanceof ReservedOperatorGroupError)
            {
                ctx.WriteJson(C.StatusForbidden, { error: C.ReservedOperatorGroupMessage })
                return
            }
            if (e instanceof IdpAdminError)
            {
                // The upstream status and (already-sanitized) error code carry no request data or secret, so surfacing
                // them is safe. A 404 (absent realm/account/client) and a 409 (conflict) name the resource state the
                // caller referenced, so they pass through as themselves; every other upstream status (a 400/401/403 that
                // reflects the FRONTDOOR's own request or admin credential, a 5xx, anything else) is a gateway failure the
                // caller did not cause, mapped to 502 — but the real upstreamStatus/upstreamCode still ride in the body.
                ctx.WriteJson(C.UpstreamFailureStatus(e.Status), { error: C.ParentIdpFailedMessage, upstreamStatus: e.Status, ...(e.Code === undefined ? {} : { upstreamCode: e.Code }) })
                return
            }
            if (e instanceof IdpAdminTransportError)
            {
                // The Node transport code (e.g. UNABLE_TO_GET_ISSUER_CERT for a mis-supplied CA, ETIMEDOUT for a hung
                // upstream) names the real cause. A timeout maps to 504 (the gateway waited and gave up); every other
                // transport failure (TLS, refused, reset) is a 502.
                const status = e.Code === C.TransportTimeoutCode ? C.StatusGatewayTimeout : C.StatusBadGateway
                ctx.WriteJson(status, { error: C.ParentIdpFailedMessage, transportCode: e.Code })
                return
            }
            throw e
        }
    }

    /** The response status for an upstream IdP admin rejection: a 404 or 409 passes through (it names the resource state
     *  the caller referenced); every other upstream status is a 502 (a gateway failure the caller did not cause). */
    private static UpstreamFailureStatus(upstreamStatus: number): number
    {
        const C = ControlPlaneHost
        return upstreamStatus === C.StatusNotFound || upstreamStatus === C.StatusConflict ? upstreamStatus : C.StatusBadGateway
    }

    /** A realm group path: a leading `/`, then `/`-separated segments of letters, digits, `.`, `_`, `-` (as the IdP validates). */
    private static IsGroupPath(value: string): boolean
    {
        return value.length <= ControlPlaneHost.MaxGroupPathLength && ControlPlaneHost.GroupPathPattern.test(value)
    }

    /** A throwaway operator password: 24 random bytes, base64url (32 chars, well over the minimum). */
    private static MintOperatorPassword(): string
    {
        return randomBytes(ControlPlaneHost.OrgOperatorSecretBytes).toString('base64url')
    }

    /** A body field as a list of non-empty principal ids: [] when absent, null when present but not an array of non-empty strings. */
    private static StringList(value: unknown): string[] | null
    {
        if (value === undefined)
        {
            return []
        }
        if (!Array.isArray(value))
        {
            return null
        }
        const out: string[] = []
        for (const item of value)
        {
            if (typeof item !== 'string' || item.trim().length === 0)
            {
                return null
            }
            out.push(item)
        }
        return out
    }

    private static IsObject(v: unknown): v is Record<string, unknown>
    {
        return typeof v === 'object' && v !== null && !Array.isArray(v)
    }

    private static OptionalString(v: unknown): boolean
    {
        return v === undefined || typeof v === 'string'
    }

    private static OptionalBoolean(v: unknown): boolean
    {
        return v === undefined || typeof v === 'boolean'
    }

    private static ParseCluster(v: unknown): ClusterSpec | undefined
    {
        if (v === null || typeof v !== 'object')
        {
            return undefined
        }
        const c = v as Record<string, unknown>
        if (!(Object.values(HiveBackend) as unknown[]).includes(c.backend) || !(Object.values(InfraMode) as unknown[]).includes(c.mode) || !ControlPlaneHost.OptionalString(c.configRef))
        {
            return undefined
        }
        return { backend: c.backend as HiveBackend, mode: c.mode as InfraMode, configRef: c.configRef as string | undefined }
    }

    private static ParseRegistry(v: unknown): RegistrySpec | undefined
    {
        if (v === null || typeof v !== 'object')
        {
            return undefined
        }
        const r = v as Record<string, unknown>
        if (!(Object.values(InfraMode) as unknown[]).includes(r.mode) || !ControlPlaneHost.OptionalString(r.endpoint) || !ControlPlaneHost.OptionalString(r.credentialRef))
        {
            return undefined
        }
        return { mode: r.mode as InfraMode, endpoint: r.endpoint as string | undefined, credentialRef: r.credentialRef as string | undefined }
    }

    // ---- Graphs ---------------------------------------------------------------------------------------------------------

    /** POST /api/environments/SOURCE/graphs/GRAPH/promote `{ targetEnv }`: relays the promotion into the runtime target. */
    private async HandlePromote(ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (!C.NonEmpty(body.targetEnv))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.TargetEnvRequiredMessage })
            return
        }
        ctx.WriteJson(C.StatusOk, await this.options.Graphs.Promote(ctx.Param(C.EnvParam), ctx.Param(C.GraphParam), body.targetEnv as string))
    }

    /** Creates a graph in one of the tenant's environments by issuing a signed create-graph intent the hive forwards to
     *  its own console (environment-intent-applier → the environment's graph store): the platform plane is never an
     *  environment's Owner, so it cannot create the graph itself. The governed counterpart of the tenant console's own
     *  graph-create, routed to the hosted hive's console. */
    private async HandleRequestGraph(intents: OperatorIntentRoutes, ctx: RequestContext): Promise<void>
    {
        const C = ControlPlaneHost
        const tenantId = ctx.Param(C.IdParam)
        if (this.options.Directory.GetTenant(tenantId) === undefined)
        {
            ctx.WriteJson(C.StatusNotFound, { error: C.NotFoundMessage })
            return
        }
        const body = await this.ReadJsonObject(ctx)
        if (body === undefined)
        {
            return
        }
        if (!C.NonEmpty(body[C.BodyFieldEnvironment]))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.EnvironmentRequiredMessage })
            return
        }
        if (!C.NonEmpty(body[C.BodyFieldName]))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.NameRequiredMessage })
            return
        }
        const description = body[C.BodyFieldDescription]
        if (description !== undefined && typeof description !== 'string')
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.DescriptionRequiredMessage })
            return
        }
        const hive = this.options.Directory.ListHives(tenantId)[0]
        if (hive === undefined)
        {
            ctx.WriteJson(C.StatusConflict, { error: C.NoHiveForTenantMessage })
            return
        }
        const environment = body[C.BodyFieldEnvironment] as string
        const name = body[C.BodyFieldName] as string
        const publishedBy = C.PublishedByPrefix + OperatorRoleClaims.PrincipalOf(ctx.RequireSession()).email
        try
        {
            const record = await intents.RequestGraph(hive.id, environment, name, description ?? '', publishedBy)
            ctx.NoteAudit(environment + C.GraphAuditSeparator + name)
            ctx.WriteJson(C.StatusCreated, { tenantId, hiveId: hive.id, environment, graph: name, intentId: record.id })
        }
        catch (error)
        {
            if (error instanceof IntentRefusedError)
            {
                ctx.WriteJson(error.Status, { error: error.message, code: error.Code })
                return
            }
            throw error
        }
    }

    private async HandleDeleteGraph(ctx: RequestContext): Promise<void>
    {
        JsonApi.Drain(ctx.Request)
        await this.options.Graphs.Delete(ctx.Param(ControlPlaneHost.EnvParam), ctx.Param(ControlPlaneHost.GraphParam))
        ctx.WriteJson(ControlPlaneHost.StatusOk, { ok: true })
    }

    // ---- Shared ---------------------------------------------------------------------------------------------------------

    /** Reads and parses a JSON object body (capped at the route's limit, else 413); writes the 400 and returns undefined when it is not one. */
    private async ReadJsonObject(ctx: RequestContext): Promise<Record<string, unknown> | undefined>
    {
        const C = ControlPlaneHost
        // A service-principal (automation) request has its body pre-read into ctx.Body by the host to compute the approval
        // digest, which drains ctx.Request; reading the drained stream again never ends and hangs to the caller's deadline.
        // So read the pre-buffered body when it is present, and read the stream only when it was not buffered (a human session).
        const raw = ctx.Body !== undefined ? ctx.Body.toString(C.Utf8) : await JsonApi.ReadText(ctx.Request, ctx.BodyLimit)
        let body: unknown
        try
        {
            body = JSON.parse(raw)
        }
        catch
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.BadJsonMessage })
            return undefined
        }
        if (!C.IsObject(body))
        {
            ctx.WriteJson(C.StatusBadRequest, { error: C.BodyObjectMessage })
            return undefined
        }
        return body
    }

    private static NonEmpty(v: unknown): boolean
    {
        return typeof v === 'string' && v.length > 0
    }

    // ---- The events socket ----------------------------------------------------------------------------------------------

    /**
     * An operator events socket that passed the host's upgrade checks (allowed Host and Origin, a single-use ticket naming a
     * live session). Re-checked once the handshake completed: a logout that ran after the ticket's redeem would otherwise find
     * no socket to close. Tracked per session, so a logout, a revoke or the periodic sweep closes it.
     */
    private AdmitClient(ws: WebSocket, ctx: SocketContext): void
    {
        // Attached synchronously, before any await: an error mid-validation must not surface as an unhandled event.
        ws.on(ControlPlaneHost.ErrorEvent, () => ws.terminate())
        const session = ctx.Session
        if (session === null)
        {
            ws.terminate()
            return
        }
        void this.StillLive(session.Id).then(live =>
        {
            if (!live || ws.readyState !== WebSocket.OPEN)
            {
                ws.terminate()
                return
            }
            this.AddClient(session.Id, ws)
            ws.on(ControlPlaneHost.CloseEvent, () => this.OnClientGone())
        })
    }

    /** Whether the session is still live and its operator still signed in (never throws: a failed check answers false). */
    private async StillLive(sessionId: string): Promise<boolean>
    {
        try
        {
            const session = await this.sessions.Store.ValidateId(sessionId)
            return session !== null && (await this.gate.Refreshed(session)) !== null
        }
        catch
        {
            return false
        }
    }

    /** Tracks an operator ws client; the first one subscribes to environment lifecycle changes (made on any plane) to push them. */
    private AddClient(sessionId: string, ws: WebSocket): void
    {
        this.registry.Add(sessionId, ws)
        if (this.changeSubscription === undefined)
        {
            this.changeSubscription = this.options.Service.OnChanged(() => this.Broadcast({ type: ControlPlaneHost.ChangedType }))
        }
    }

    private OnClientGone(): void
    {
        if (this.registry.Size() === 0)
        {
            this.ReleaseChangeSubscription()
        }
    }

    /** Periodically closes sockets whose session no longer validates (expired or revoked elsewhere). */
    private StartRevalidation(): void
    {
        if (this.revalidateTimer !== undefined)
        {
            clearInterval(this.revalidateTimer)
        }
        this.revalidateTimer = setInterval(() => { void this.RevalidateSockets() }, this.revalidateIntervalMs)
        this.revalidateTimer.unref()
    }

    private async RevalidateSockets(): Promise<void>
    {
        if (this.revalidating)
        {
            return
        }
        this.revalidating = true
        try
        {
            await this.CloseRevokedSockets()
        }
        finally
        {
            this.revalidating = false
        }
    }

    /**
     * Closes every event socket whose session no longer validates. Run by the periodic sweep and, at once, after a change that
     * ends sessions (a password reset or change, a disable, a revoke), so the cut is not left to the next tick. A check that
     * fails (the store is unreachable) leaves the socket for the next tick.
     */
    private async CloseRevokedSockets(): Promise<void>
    {
        for (const sessionId of this.registry.Tokens())
        {
            let live: boolean
            try
            {
                const session = await this.sessions.Store.ValidateId(sessionId)
                live = session !== null && (await this.gate.Refreshed(session)) !== null
            }
            catch
            {
                continue
            }
            // Re-checked after the await: a session shielded by a running own-password change is never closed here.
            if (!live && !this.protectedSessions.has(sessionId))
            {
                this.registry.CloseToken(sessionId)
            }
        }
    }

    private ReleaseChangeSubscription(): void
    {
        this.changeSubscription?.()
        this.changeSubscription = undefined
    }

    private Broadcast(event: ChangedEvent): void
    {
        const text = JSON.stringify(event)
        for (const c of this.registry.All())
        {
            if (c.readyState === WebSocket.OPEN)
            {
                c.send(text)
            }
        }
    }
}
