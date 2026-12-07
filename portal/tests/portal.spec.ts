import { test, expect, type Locator, type Page } from '@playwright/test'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

// A recorded API call: method + path (+ parsed JSON body when one was sent).
type Call = { method: string; path: string; body?: unknown }

// Serves the built dist/ statically and fakes the control-plane API with
// canned data, recording every login/logout and every mutating call (which it
// refuses), except the stand-up of NewHiveId and its automatic agent install,
// which it plays through (Installing, then Connected). GATED: needs Playwright
// browser binaries and a prior `npm run build`; not part of `npm test`.
class FakeControlPlane
{
    public static readonly LoginPath = '/api/login'
    public static readonly LogoutPath = '/api/logout'
    public static readonly MethodPost = 'POST'
    public static readonly OperatorEmail = 'op@example.com'
    public static readonly OperatorPassword = 'correct-horse'
    public static readonly ClientId = 'tailspin'
    public static readonly ClientName = 'Tailspin Holdings'
    public static readonly TenantId = 'tailspin-prod'
    public static readonly TenantName = 'Tailspin Production'
    public static readonly HiveId = 'hive-eu-1'
    public static readonly HiveName = 'EU Hive 1'
    public static readonly SilentHiveId = 'hive-us-1'
    public static readonly SilentHiveName = 'US Hive 1'
    public static readonly Version = '4.2.0'
    public static readonly PreviousVersion = '4.1.0'
    public static readonly Image = 'registry.example/apps/maps:4.2.0'
    public static readonly Digest = 'sha256:0f3a9c'
    // The digest as the release detail shows it (the hash, algorithm dropped).
    public static readonly DigestLabel = '0f3a9c'
    // A release imported (and verified) from the release registry, and one rejected on import.
    public static readonly RegistryVersion = '4.3.0'
    public static readonly RejectedVersion = '4.4.0'
    public static readonly ServerCommit = '1f2e3d4c5b6a79881f2e3d4c5b6a79881f2e3d4c'
    // The server commit as the release detail shows it (git's short form).
    public static readonly ServerCommitShort = '1f2e3d4'
    public static readonly SiblingRepo = 'todl'
    public static readonly SigningKeyId = 'release-2026'
    public static readonly BuiltAt = '2026-11-09T14:30:00.000Z'
    public static readonly BuiltAtLabel = '2026-11-09 14:30'
    public static readonly RejectedReason = 'signature did not verify for image: pragmatic-env-server'
    private static readonly RegistryNamespace = 'ghcr.io/pragmatic-tech-ai/'
    private static readonly DigestPrefix = 'sha256:'
    private static readonly DigestSeparator = '@'
    private static readonly VerifiedState = 'verified'
    private static readonly RejectedState = 'rejected'
    // The eight release images, in release order.
    public static readonly ReleaseApps: readonly string[] = [
        'pragmatic-platform-admin', 'pragmatic-platform-edge', 'pragmatic-env-server', 'pragmatic-env-gateway',
        'pragmatic-hive-agent', 'pragmatic-tenant-admin', 'pragmatic-tenant-idp', 'pragmatic-ui-unpack',
    ]
    // The ledger row's action label for AdoptAction, as the hive detail shows it.
    public static readonly AdoptedLabel = 'Adopted'
    // The check-in row's summary for the one ready environment Observations() reports.
    public static readonly CheckInSummary = '1 of 1 ready'
    public static readonly Notes = 'Faster capability maps.'
    public static readonly CredentialRef = 'registry-pull/tailspin'
    public static readonly FontExt = '.woff2'
    // The Local hive the stand-up test provisions; its install runs automatically.
    public static readonly NewHiveId = 'tailspin-local'
    public static readonly NewHiveName = 'Tailspin local'
    // The provision's one-time token: the automatic path must never show it.
    public static readonly ProvisionToken = 'e2e-provision-token-never-shown'
    private static readonly ProvisionPath = '/api/provision'
    // Resetting TenantId's Owner password is played through (a one-time reveal).
    public static readonly OwnerResetPath = '/api/tenants/tailspin-prod/owner-password'
    public static readonly OwnerResetEmail = 'owner@tailspin.example'
    public static readonly OwnerResetPassword = 'e2e-reset-owner-password-shown-once'
    // Deleting HiveId plays the agent-removal failure, then succeeds when forced (delete anyway).
    public static readonly HiveItemPath = '/api/hives/hive-eu-1'
    public static readonly UninstallFailure = "Could not remove the hive's agent from its cluster: kubectl failed: connection refused. Fix cluster access and retry, or delete anyway to remove only the platform record."
    public static readonly UninstallFailureStart = /^Could not remove the hive's agent/
    private static readonly UninstallFailedCode = 'agent-uninstall-failed'
    public static readonly ForcedNotice = 'The agent was not removed: the agent may remain in the cluster, locked out (its token is revoked), until someone removes it.'
    public static readonly DeletedNoticeStart = /^Hive hive-eu-1 was deleted\./
    private static readonly ForceQuery = 'force=true'
    private static readonly MethodDelete = 'DELETE'
    private static readonly NewHiveBootstrapPath = '/api/hives/tailspin-local/bootstrap'
    private static readonly NewHiveInstallPath = '/api/hives/tailspin-local/agent-install'
    // The own-password change is played through: WrongCurrentPassword is refused (403), any other is accepted.
    public static readonly SessionPasswordPath = '/api/session/password'
    public static readonly CurrentPassword = 'e2e-current-password'
    public static readonly WrongCurrentPassword = 'e2e-not-the-password'
    public static readonly NewPassword = 'e2e-new-password-12'
    public static readonly WrongPasswordError = 'The current password is not correct.'
    private static readonly InstallStartedAt = '2026-11-03T10:00:00.000Z'
    private static readonly InstallFinishedAt = '2026-11-03T10:02:00.000Z'
    private static readonly InstallingState = 'installing'
    private static readonly ConnectedState = 'connected'
    private static readonly PreparingStep = 'preparing-cluster'
    private static readonly StoringTokenStep = 'storing-token'
    private static readonly WaitingStep = 'waiting-for-check-in'
    private static readonly LocalBackend = 'local'
    private static readonly SessionPath = '/api/session'
    private static readonly SessionMethodsPath = '/api/session/methods'
    public static readonly StaffBeginPath = '/auth/oidc/begin'
    private static readonly ClientsPath = '/api/clients'
    private static readonly TenantsPath = '/api/tenants'
    private static readonly FleetPath = '/api/fleet'
    private static readonly HivesPath = '/api/hives'
    private static readonly RolloutsPath = '/api/rollouts'
    private static readonly PoliciesPath = '/api/policies'
    private static readonly ManifestsPath = '/api/manifests'
    private static readonly HiveLedgerPath = '/api/hives/hive-eu-1/ledger'
    private static readonly HiveObservationsPath = '/api/hives/hive-eu-1/observations'
    private static readonly HiveBootstrapPath = '/api/hives/hive-eu-1/bootstrap'
    public static readonly BootstrapFileName = 'bootstrap-hive-eu-1.json'
    private static readonly ApiPrefix = '/api/'
    private static readonly StableChannel = 'stable'
    private static readonly EarlyChannel = 'early'
    private static readonly AdoptAction = 'adopted'
    private static readonly LedgerId = 'l-1'
    private static readonly ObservationId = 'o-1'
    private static readonly PublishedAt = '2026-10-10T00:00:00.000Z'
    private static readonly AdoptedAt = '2026-10-12T00:00:00.000Z'
    private static readonly FullAppRole = 'operator.full'
    public static readonly ReadOnlyAppRole = 'operator.read-only'
    private static readonly PasswordMethod = 'pwd'
    // Automation (Lane C2).
    public static readonly AutomationActionsPath = '/api/automation/actions'
    public static readonly AutomationPolicyPath = '/api/automation/policy'
    public static readonly ApprovalsPath = '/api/automation/approvals'
    private static readonly AutomationPrefix = '/api/automation/'
    private static readonly ApproveSuffix = '/approve'
    private static readonly RefuseSuffix = '/refuse'
    public static readonly ApprovalId = 'ap-1'
    public static readonly ApprovalAction = 'platform.releases.refresh'
    public static readonly PasswordResetAction = 'platform.operators.password-reset'
    public static readonly ApprovalPath = '/api/releases/refresh'
    public static readonly RefuseReason = 'no capacity right now'
    private static readonly PendingStatus = 'pending'
    private static readonly ApprovedStatus = 'approved'
    private static readonly RefusedStatus = 'refused'
    private static readonly PrincipalId = 'p-1'
    private static readonly InvalidPolicyError = 'invalid_policy'
    private static readonly InvalidDocumentProblem = 'Invalid automation policy document'
    private static readonly AboveCeilingProblem = 'Setting exceeds the action ceiling: '
    private static readonly NotPendingError = 'approval_not_pending'
    // The console's own answers to a non-resolver and to an id it does not have (AutomationEndpoint).
    private static readonly ForbiddenError = 'forbidden'
    private static readonly NotFoundError = 'not_found'
    // The console's public URL, which every approval view's link is built over (AutomationLinks).
    private static readonly PublicUrl = 'https://admin.pragmatic.test'
    private static readonly ApprovalLinkPrefix = '/?approval='
    private static readonly ReturnParam = 'return'
    private static readonly ApprovalParam = 'approval'
    private static readonly ParseBase = 'http://return.invalid'
    private static readonly AfterSignInPath = '/'
    private static readonly PolicySchema = 1
    private static readonly SettingKeys: readonly string[] = ['action', 'principal', 'level']
    private static readonly Levels: readonly string[] = ['none', 'supervised', 'autonomous']
    public static readonly WsTicketPath = '/api/ws-ticket'
    private static readonly NoSocketsError = 'no event sockets in the e2e fake'
    private static readonly CreatedAt = '2026-01-01T00:00:00.000Z'
    private static readonly ClusterBackend = 'aks'
    private static readonly ClusterMode = 'attach'
    private static readonly EnvName = 'production'
    private static readonly EnvDetail = 'ready'
    private static readonly UnauthenticatedError = 'unauthenticated'
    private static readonly RefusedError = 'refused by the e2e fake'
    private static readonly SetCookieHeader = 'set-cookie'
    private static readonly SessionCookie = 'sid=test; Path=/; HttpOnly'
    private static readonly HtmlExt = '.html'
    private static readonly JsExt = '.js'
    private static readonly CssExt = '.css'
    private static readonly SvgExt = '.svg'
    private static readonly RootPath = '/'
    private static readonly IndexFile = 'index.html'
    private static readonly ParentSegment = '..'
    private static readonly QuerySeparator = '?'
    private static readonly MethodGet = 'GET'
    private static readonly HostLocal = '127.0.0.1'
    private static readonly ContentTypeHeader = 'content-type'
    private static readonly JsonType = 'application/json'
    private static readonly DefaultType = 'application/octet-stream'
    private static readonly Types: Record<string, string> =
    {
        [FakeControlPlane.HtmlExt]: 'text/html',
        [FakeControlPlane.JsExt]: 'text/javascript',
        [FakeControlPlane.CssExt]: 'text/css',
        [FakeControlPlane.SvgExt]: 'image/svg+xml',
        [FakeControlPlane.FontExt]: 'font/woff2',
    }

    public readonly Calls: Call[] = []
    // Every static file requested but not found in dist/ (fonts included).
    public readonly NotFound: string[] = []
    // Every theme font served.
    public readonly FontsServed: string[] = []
    public Authenticated = true
    // Whether the console offers staff sign-in (GET /api/session/methods).
    public StaffSignIn = false
    // How often the browser left for the staff sign-in's begin route.
    public StaffBegins = 0
    // Reads of the new hive's install status so far (the first reports a running step, later ones Connected).
    public InstallReads = 0
    // Whether the hive was deleted with force (delete anyway).
    public ForcedDelete = false
    // The signed-in operator's app role (set to ReadOnlyAppRole for the read-only test).
    public Role: string = FakeControlPlane.FullAppRole
    // The approval queue (a POST approve/refuse mutates the matching one's status).
    public Approvals: Array<Record<string, unknown>> = []
    // The automation policy (an accepted PUT replaces it, stamped as the console stamps it).
    public Policy: Record<string, unknown> = {}
    // Every policy PUT the console refused (400 invalid_policy), with the problems it named.
    public readonly PolicyRejections: string[][] = []
    // While set, every approve/refuse finds its approval already resolved elsewhere (a 409, as for another operator).
    public ResolvedElsewhere = false
    // Reads of the approval queue so far (the page polls it while on screen).
    public ApprovalsReads = 0
    // The status filter of every approval-queue read ('' for none), in order.
    public readonly ApprovalsQueries: string[] = []
    // Reads of one approval by id so far (an approval link's detail).
    public ApprovalReads = 0
    // When set, a staff sign-in begin plays the whole sign-in through (the realm and the console's callback): the
    // browser comes back signed in, on the begin's `return` when it is a plain own-origin path, else on /.
    public StaffBeginSignsIn = false
    // The `return` each staff sign-in begin carried (null: none).
    public readonly StaffBeginReturns: Array<string | null> = []
    private readonly root = fileURLToPath(new URL('../dist/', import.meta.url))
    private server: Server | undefined

    public async Start(): Promise<string>
    {
        this.server = createServer((req, res) => { void this.Handle(req, res) })
        await new Promise<void>(resolve => this.server!.listen(0, FakeControlPlane.HostLocal, resolve))
        const addr = this.server.address()
        const port = typeof addr === 'object' && addr !== null ? addr.port : 0
        return `http://${FakeControlPlane.HostLocal}:${port}`
    }

    public async Stop(): Promise<void>
    {
        await new Promise<void>(resolve => this.server?.close(() => resolve()))
    }

    public Find(method: string, path: string): Call | undefined
    {
        return this.Calls.find(c => c.method === method && c.path === path)
    }

    // Every refused mutating call: all but login/logout and the played-through stand-up writes.
    public get Mutations(): Call[]
    {
        return this.Calls.filter(c => c.path !== FakeControlPlane.LoginPath && c.path !== FakeControlPlane.LogoutPath && c.path !== FakeControlPlane.WsTicketPath
            && !FakeControlPlane.IsPlayedWrite(c.path))
    }

    // A return the console's ReturnPathPolicy (prefix /) would admit, in the small: one leading slash, no backslash,
    // no fragment.
    private static IsPlainReturn(returnTo: string | null): boolean
    {
        return returnTo !== null && returnTo.startsWith(FakeControlPlane.RootPath) && !returnTo.startsWith('//') && !returnTo.includes('\\') && !returnTo.includes('#')
    }

    private static IsPlayedWrite(path: string): boolean
    {
        return path === FakeControlPlane.ProvisionPath || path === FakeControlPlane.NewHiveInstallPath || path === FakeControlPlane.HiveItemPath
            || path === FakeControlPlane.OwnerResetPath || path === FakeControlPlane.SessionPasswordPath
            || path.startsWith(FakeControlPlane.AutomationPrefix)
    }

    private Operator(): Record<string, unknown>
    {
        return { subject: FakeControlPlane.PrincipalId, claims: { email: [FakeControlPlane.OperatorEmail], app_roles: [this.Role], amr: [FakeControlPlane.PasswordMethod] } }
    }

    // Resets the automation state to a default policy and one pending approval (called in beforeEach).
    public ResetAutomation(): void
    {
        this.Role = FakeControlPlane.FullAppRole
        // A never-changed policy, as AutomationPolicy.Default().ToJson() reads: the audit fields are null.
        this.Policy = { schema: 1, enabled: true, settings: [], ticketLifetimeMs: 86400000, pendingLifetimeMs: 604800000, updatedBy: null, updatedAt: null }
        this.PolicyRejections.length = 0
        this.ResolvedElsewhere = false
        this.ApprovalsReads = 0
        this.ApprovalsQueries.length = 0
        this.ApprovalReads = 0
        this.StaffBeginSignsIn = false
        this.StaffBeginReturns.length = 0
        this.Approvals = [{
            id: FakeControlPlane.ApprovalId, status: FakeControlPlane.PendingStatus, action: FakeControlPlane.ApprovalAction,
            method: FakeControlPlane.MethodPost, path: FakeControlPlane.ApprovalPath, preview: '{}',
            submittedAt: FakeControlPlane.PublishedAt, expiresAt: FakeControlPlane.AdoptedAt,
            link: FakeControlPlane.PublicUrl + FakeControlPlane.ApprovalLinkPrefix + FakeControlPlane.ApprovalId,
        }]
    }

    // The catalogue, as AutomationEndpoint answers GET /api/automation/actions: wrapped in { actions }.
    private static AutomationActions(): Array<Record<string, string>>
    {
        return [
            { action: FakeControlPlane.ApprovalAction, method: FakeControlPlane.MethodPost, pattern: FakeControlPlane.ApprovalPath, ceiling: 'supervised', level: 'supervised' },
            { action: FakeControlPlane.PasswordResetAction, method: FakeControlPlane.MethodPost, pattern: '/api/operators/password-reset', ceiling: 'none', level: 'none' },
        ]
    }

    // The shape app-host's AutomationPolicy.FromJson insists on (it throws on anything else, a 400 invalid_policy):
    // schema 1, a boolean `enabled`, settings of three strings, numeric lifetimes, and both audit fields present as a
    // string or null.
    private static IsPolicyDocument(body: unknown): boolean
    {
        const F = FakeControlPlane
        if (typeof body !== 'object' || body === null || Array.isArray(body))
        {
            return false
        }
        const doc = body as Record<string, unknown>
        const nullOrString = (value: unknown): boolean => value === null || typeof value === 'string'
        return doc.schema === F.PolicySchema && typeof doc.enabled === 'boolean'
            && Array.isArray(doc.settings) && doc.settings.every(s => typeof s === 'object' && s !== null
                && F.SettingKeys.every(k => typeof (s as Record<string, unknown>)[k] === 'string'))
            && typeof doc.ticketLifetimeMs === 'number' && typeof doc.pendingLifetimeMs === 'number'
            && nullOrString(doc.updatedBy) && nullOrString(doc.updatedAt)
    }

    // The console's PUT: the strict parse, then the rules (here: no setting above its action's ceiling); an accepted
    // document is stamped with the signed-in subject and the time, and the saved policy is the reply.
    private PutPolicy(res: ServerResponse, body: unknown): void
    {
        const F = FakeControlPlane
        if (!F.IsPolicyDocument(body))
        {
            this.RejectPolicy(res, [F.InvalidDocumentProblem])
            return
        }
        const doc = body as { settings: Array<Record<string, string>> }
        const problems = doc.settings
            .filter(s => F.Levels.indexOf(s.level!) > F.Levels.indexOf(F.AutomationActions().find(a => a.action === s.action)?.ceiling ?? ''))
            .map(s => F.AboveCeilingProblem + s.action)
        if (problems.length > 0)
        {
            this.RejectPolicy(res, problems)
            return
        }
        this.Policy = { ...(body as Record<string, unknown>), updatedBy: F.PrincipalId, updatedAt: F.CreatedAt }
        F.Json(res, 200, this.Policy)
    }

    private RejectPolicy(res: ServerResponse, problems: string[]): void
    {
        this.PolicyRejections.push(problems)
        FakeControlPlane.Json(res, 400, { error: FakeControlPlane.InvalidPolicyError, problems })
    }

    private static ApproveId(path: string): string
    {
        return path.slice(FakeControlPlane.ApprovalsPath.length + 1, path.length - FakeControlPlane.ApproveSuffix.length)
    }

    private static RefuseId(path: string): string
    {
        return path.slice(FakeControlPlane.ApprovalsPath.length + 1, path.length - FakeControlPlane.RefuseSuffix.length)
    }

    // Resolves the matching pending approval (approved or refused) as the console does: the resolver is the signed-in
    // subject, the reply is the resolved approval, and one that is no longer pending is a 409.
    private Resolve(res: ServerResponse, id: string, status: string, reason: string | undefined): void
    {
        const F = FakeControlPlane
        const approval = this.Approvals.find(a => a.id === id)
        if (approval === undefined || approval.status !== F.PendingStatus || this.ResolvedElsewhere)
        {
            F.Json(res, 409, { error: F.NotPendingError })
            return
        }
        approval.status = status
        approval.resolvedBy = F.PrincipalId
        approval.resolvedAt = F.CreatedAt
        if (reason !== undefined)
        {
            approval.reason = reason
        }
        F.Json(res, 200, approval)
    }

    private Clients(): unknown[]
    {
        return [{ id: FakeControlPlane.ClientId, displayName: FakeControlPlane.ClientName, createdAt: FakeControlPlane.CreatedAt }]
    }

    private Tenants(): unknown[]
    {
        return [{ id: FakeControlPlane.TenantId, clientId: FakeControlPlane.ClientId, displayName: FakeControlPlane.TenantName, createdAt: FakeControlPlane.CreatedAt }]
    }

    private Fleet(): unknown[]
    {
        return [{
            id: FakeControlPlane.HiveId,
            displayName: FakeControlPlane.HiveName,
            tenant: { id: FakeControlPlane.TenantId, displayName: FakeControlPlane.TenantName },
            client: { id: FakeControlPlane.ClientId, displayName: FakeControlPlane.ClientName },
            clusterBackend: FakeControlPlane.ClusterBackend,
            clusterMode: FakeControlPlane.ClusterMode,
            lastSeen: new Date().toISOString(),
            environments: [{ name: FakeControlPlane.EnvName, ready: true, image: FakeControlPlane.Image, detail: FakeControlPlane.EnvDetail }],
        }, {
            // Never checked in: listed under Needs attention.
            id: FakeControlPlane.SilentHiveId,
            displayName: FakeControlPlane.SilentHiveName,
            tenant: null,
            client: null,
            clusterBackend: FakeControlPlane.ClusterBackend,
            clusterMode: FakeControlPlane.ClusterMode,
            lastSeen: null,
            environments: [],
        }]
    }

    private Hives(): unknown[]
    {
        return [{
            id: FakeControlPlane.HiveId,
            tenantId: FakeControlPlane.TenantId,
            displayName: FakeControlPlane.HiveName,
            cluster: { backend: FakeControlPlane.ClusterBackend, mode: FakeControlPlane.ClusterMode },
            registry: { mode: FakeControlPlane.ClusterMode, credentialRef: FakeControlPlane.CredentialRef },
        }]
    }

    private Rollouts(): unknown[]
    {
        return [{
            hiveId: FakeControlPlane.HiveId,
            targetVersion: FakeControlPlane.Version,
            environments: [{ environmentName: FakeControlPlane.EnvName, runningImage: FakeControlPlane.Image, obsolete: false, ready: true }],
        }]
    }

    private Policies(): unknown[]
    {
        return [{
            tenantId: FakeControlPlane.TenantId,
            hiveId: FakeControlPlane.HiveId,
            channels: [FakeControlPlane.StableChannel, FakeControlPlane.EarlyChannel],
            minVersion: FakeControlPlane.PreviousVersion,
        }]
    }

    private Ledger(): unknown[]
    {
        return [{
            id: FakeControlPlane.LedgerId,
            tenantId: FakeControlPlane.TenantId,
            hiveId: FakeControlPlane.HiveId,
            version: FakeControlPlane.Version,
            action: FakeControlPlane.AdoptAction,
            at: FakeControlPlane.AdoptedAt,
        }]
    }

    private Observations(): unknown[]
    {
        return [{
            id: FakeControlPlane.ObservationId,
            hiveId: FakeControlPlane.HiveId,
            environments: [{ environmentName: FakeControlPlane.EnvName, ready: true, runningImage: FakeControlPlane.Image, detail: FakeControlPlane.EnvDetail }],
            reportedAt: new Date().toISOString(),
        }]
    }

    // The hive's secret-free agent install bundle.
    private Bootstrap(): unknown
    {
        return {
            hiveId: FakeControlPlane.HiveId,
            fileName: FakeControlPlane.BootstrapFileName,
            manifest: '{"apiVersion":"v1","kind":"List","items":[]}',
            namespace: 'pragmatic-system',
            agentName: 'pragmatic-hive-hive-eu-1-agent',
            hiveSelector: 'pragmatic/hive=hive-eu-1',
            tokenSecretName: 'pragmatic-hive-hive-eu-1-agent-token',
            tokenSecretKey: 'token',
            channelUrl: 'http://host.docker.internal:7001',
            autoInstall: false,
        }
    }

    // The new Local hive's bundle: the control plane installs its agent.
    private NewHiveBootstrap(): unknown
    {
        return {
            hiveId: FakeControlPlane.NewHiveId,
            fileName: 'bootstrap-' + FakeControlPlane.NewHiveId + '.json',
            manifest: '{"apiVersion":"v1","kind":"List","items":[]}',
            namespace: 'pragmatic-system',
            agentName: 'pragmatic-hive-' + FakeControlPlane.NewHiveId + '-agent',
            hiveSelector: 'pragmatic/hive=' + FakeControlPlane.NewHiveId,
            tokenSecretName: 'pragmatic-hive-' + FakeControlPlane.NewHiveId + '-agent-token',
            tokenSecretKey: 'token',
            channelUrl: 'http://host.docker.internal:7001',
            autoInstall: true,
        }
    }

    // The stand-up's provision result onto the existing client and tenant: the hive and only an agent token.
    private Provisioned(): unknown
    {
        return {
            client: this.Clients()[0],
            tenant: this.Tenants()[0],
            hive: {
                id: FakeControlPlane.NewHiveId,
                tenantId: FakeControlPlane.TenantId,
                displayName: FakeControlPlane.NewHiveName,
                cluster: { backend: FakeControlPlane.LocalBackend, mode: FakeControlPlane.ClusterMode },
                registry: { mode: FakeControlPlane.ClusterMode },
            },
            secrets: { agentToken: FakeControlPlane.ProvisionToken },
        }
    }

    private static InstallStatus(state: string, step: string): Record<string, unknown>
    {
        const status: Record<string, unknown> = { state, step, startedAt: FakeControlPlane.InstallStartedAt }
        if (state !== FakeControlPlane.InstallingState)
        {
            status.finishedAt = FakeControlPlane.InstallFinishedAt
        }
        return status
    }

    // The automatic install as the control plane plays it: the first read is mid-way, later reads Connected.
    private InstallProgress(): unknown
    {
        this.InstallReads++
        return this.InstallReads === 1
            ? FakeControlPlane.InstallStatus(FakeControlPlane.InstallingState, FakeControlPlane.StoringTokenStep)
            : FakeControlPlane.InstallStatus(FakeControlPlane.ConnectedState, FakeControlPlane.WaitingStep)
    }

    private Manifests(): unknown[]
    {
        return [{
            id: FakeControlPlane.Version,
            image: FakeControlPlane.Image,
            notes: FakeControlPlane.Notes,
            publishedAt: FakeControlPlane.PublishedAt,
            channel: FakeControlPlane.StableChannel,
            digest: FakeControlPlane.Digest,
            signed: true,
        }, this.RegistryManifest(), {
            id: FakeControlPlane.RejectedVersion,
            image: '',
            publishedAt: FakeControlPlane.BuiltAt,
            channel: FakeControlPlane.StableChannel,
            signed: false,
            release: { state: FakeControlPlane.RejectedState, rejectedReason: FakeControlPlane.RejectedReason },
        }]
    }

    // The digest of the i-th release image: a distinct hex digit repeated.
    public static ReleaseDigest(index: number): string
    {
        return FakeControlPlane.DigestPrefix + (index + 1).toString(16).repeat(64)
    }

    // The i-th release image's digest as the detail shows it (the hash, algorithm dropped, to 12 characters).
    public static ReleaseDigestLabel(index: number): string
    {
        return FakeControlPlane.ReleaseDigest(index).slice(FakeControlPlane.DigestPrefix.length, FakeControlPlane.DigestPrefix.length + 12)
    }

    private RegistryManifest(): unknown
    {
        const images: Record<string, { repository: string; digest: string }> = {}
        FakeControlPlane.ReleaseApps.forEach((app, i) =>
        {
            images[app] = { repository: FakeControlPlane.RegistryNamespace + app, digest: FakeControlPlane.ReleaseDigest(i) }
        })
        const server = images[FakeControlPlane.ReleaseApps[2]!]!
        return {
            id: FakeControlPlane.RegistryVersion,
            image: server.repository + FakeControlPlane.DigestSeparator + server.digest,
            publishedAt: FakeControlPlane.BuiltAt,
            channel: FakeControlPlane.StableChannel,
            digest: server.digest,
            signed: true,
            release: {
                state: FakeControlPlane.VerifiedState,
                serverCommit: FakeControlPlane.ServerCommit,
                siblingCommits: { [FakeControlPlane.SiblingRepo]: FakeControlPlane.ServerCommit },
                builtAt: FakeControlPlane.BuiltAt,
                signingKeyId: FakeControlPlane.SigningKeyId,
                images,
            },
        }
    }

    private static ReadBody(req: IncomingMessage): Promise<string>
    {
        return new Promise(resolve =>
        {
            const chunks: Buffer[] = []
            req.on('data', (c: Buffer) => { chunks.push(c) })
            req.on('end', () => { resolve(Buffer.concat(chunks).toString('utf8')) })
        })
    }

    private static Json(res: ServerResponse, status: number, body: unknown): void
    {
        res.writeHead(status, { [FakeControlPlane.ContentTypeHeader]: FakeControlPlane.JsonType })
        res.end(JSON.stringify(body))
    }

    private async Handle(req: IncomingMessage, res: ServerResponse): Promise<void>
    {
        const method = req.method ?? FakeControlPlane.MethodGet
        const path = (req.url ?? FakeControlPlane.RootPath).split(FakeControlPlane.QuerySeparator)[0]!
        if (path === FakeControlPlane.SessionMethodsPath)
        {
            FakeControlPlane.Json(res, 200, { staff: this.StaffSignIn })
            return
        }
        if (path === FakeControlPlane.StaffBeginPath)
        {
            this.StaffBegins++
            const returnTo = new URLSearchParams((req.url ?? '').split(FakeControlPlane.QuerySeparator).slice(1).join(FakeControlPlane.QuerySeparator)).get(FakeControlPlane.ReturnParam)
            this.StaffBeginReturns.push(returnTo)
            if (this.StaffBeginSignsIn)
            {
                this.Authenticated = true
                res.writeHead(302, { Location: FakeControlPlane.IsPlainReturn(returnTo) ? returnTo as string : FakeControlPlane.AfterSignInPath })
                res.end()
                return
            }
            // A refused staff sign-in, as the console's callback answers it: the forbidden page, keeping only the
            // approval id of an admitted return.
            const approval = FakeControlPlane.IsPlainReturn(returnTo) ? new URL(returnTo as string, FakeControlPlane.ParseBase).searchParams.get(FakeControlPlane.ApprovalParam) : null
            res.writeHead(302, { Location: '/?sign_in=forbidden' + (approval === null ? '' : '&' + FakeControlPlane.ApprovalParam + '=' + encodeURIComponent(approval)) })
            res.end()
            return
        }
        if (path === FakeControlPlane.SessionPath)
        {
            if (this.Authenticated)
            {
                FakeControlPlane.Json(res, 200, this.Operator())
            }
            else
            {
                FakeControlPlane.Json(res, 401, { error: FakeControlPlane.UnauthenticatedError })
            }
            return
        }
        if (path === FakeControlPlane.LoginPath)
        {
            const raw = await FakeControlPlane.ReadBody(req)
            this.Calls.push({ method, path, body: JSON.parse(raw) })
            this.Authenticated = true
            res.writeHead(200, { [FakeControlPlane.ContentTypeHeader]: FakeControlPlane.JsonType, [FakeControlPlane.SetCookieHeader]: FakeControlPlane.SessionCookie })
            res.end(JSON.stringify(this.Operator()))
            return
        }
        if (path === FakeControlPlane.LogoutPath)
        {
            await FakeControlPlane.ReadBody(req)
            this.Calls.push({ method, path })
            this.Authenticated = false
            FakeControlPlane.Json(res, 200, {})
            return
        }
        if (path.startsWith(FakeControlPlane.ApiPrefix))
        {
            await this.Api(method, path, req, res)
            return
        }
        await this.Serve(path, res)
    }

    // Lists for the pages the spec visits, [] for every other read, and a
    // refusal for every write (recorded so a test can assert none happened).
    // The events ticket is unavailable (503), so the client opens no socket; a refused write is a 403 (a 401 would end
    // the session in the shell).
    private async Api(method: string, path: string, req: IncomingMessage, res: ServerResponse): Promise<void>
    {
        if (!this.Authenticated)
        {
            FakeControlPlane.Json(res, 401, { error: FakeControlPlane.UnauthenticatedError })
            return
        }
        if (method !== FakeControlPlane.MethodGet)
        {
            const raw = await FakeControlPlane.ReadBody(req)
            this.Calls.push({ method, path, body: raw.length > 0 ? JSON.parse(raw) : undefined })
            if (path === FakeControlPlane.ProvisionPath)
            {
                FakeControlPlane.Json(res, 201, this.Provisioned())
                return
            }
            if (path === FakeControlPlane.SessionPasswordPath)
            {
                const wrong = (this.Calls[this.Calls.length - 1]?.body as { currentPassword?: string } | undefined)?.currentPassword === FakeControlPlane.WrongCurrentPassword
                FakeControlPlane.Json(res, wrong ? 403 : 200, wrong ? { error: FakeControlPlane.WrongPasswordError } : { ok: true })
                return
            }
            if (path === FakeControlPlane.OwnerResetPath)
            {
                FakeControlPlane.Json(res, 200, { ownerEmail: FakeControlPlane.OwnerResetEmail, ownerPassword: FakeControlPlane.OwnerResetPassword, sessionsRevoked: true })
                return
            }
            if (path === FakeControlPlane.HiveItemPath && method === FakeControlPlane.MethodDelete)
            {
                this.ForcedDelete = (req.url ?? '').includes(FakeControlPlane.ForceQuery)
                if (this.ForcedDelete)
                {
                    FakeControlPlane.Json(res, 200, { ok: true, retained: [], notice: FakeControlPlane.ForcedNotice })
                }
                else
                {
                    FakeControlPlane.Json(res, 409, { error: FakeControlPlane.UninstallFailure, code: FakeControlPlane.UninstallFailedCode })
                }
                return
            }
            if (path === FakeControlPlane.NewHiveInstallPath)
            {
                FakeControlPlane.Json(res, 202, FakeControlPlane.InstallStatus(FakeControlPlane.InstallingState, FakeControlPlane.PreparingStep))
                return
            }
            if (path === FakeControlPlane.WsTicketPath)
            {
                FakeControlPlane.Json(res, 503, { error: FakeControlPlane.NoSocketsError })
                return
            }
            const body = this.Calls[this.Calls.length - 1]?.body as Record<string, unknown> | undefined
            if (path === FakeControlPlane.AutomationPolicyPath)
            {
                this.PutPolicy(res, body)
                return
            }
            if (path.startsWith(FakeControlPlane.ApprovalsPath) && path.endsWith(FakeControlPlane.ApproveSuffix))
            {
                this.Resolve(res, FakeControlPlane.ApproveId(path), FakeControlPlane.ApprovedStatus, undefined)
                return
            }
            if (path.startsWith(FakeControlPlane.ApprovalsPath) && path.endsWith(FakeControlPlane.RefuseSuffix))
            {
                this.Resolve(res, FakeControlPlane.RefuseId(path), FakeControlPlane.RefusedStatus, typeof body?.reason === 'string' ? body.reason : undefined)
                return
            }
            FakeControlPlane.Json(res, 403, { error: FakeControlPlane.RefusedError })
            return
        }
        if (path === FakeControlPlane.AutomationActionsPath)
        {
            FakeControlPlane.Json(res, 200, { actions: FakeControlPlane.AutomationActions() })
            return
        }
        if (path === FakeControlPlane.AutomationPolicyPath)
        {
            FakeControlPlane.Json(res, 200, this.Policy)
            return
        }
        // The approval reads need the resolver role (operator.full) as the console's do; anyone else is 403 forbidden.
        if (path === FakeControlPlane.ApprovalsPath)
        {
            this.ApprovalsReads++
            const status = new URLSearchParams((req.url ?? '').split(FakeControlPlane.QuerySeparator)[1] ?? '').get('status')
            this.ApprovalsQueries.push(status ?? '')
            if (this.Role !== FakeControlPlane.FullAppRole)
            {
                FakeControlPlane.Json(res, 403, { error: FakeControlPlane.ForbiddenError })
                return
            }
            FakeControlPlane.Json(res, 200, { approvals: status === null ? this.Approvals : this.Approvals.filter(a => a.status === status) })
            return
        }
        if (path.startsWith(FakeControlPlane.ApprovalsPath + FakeControlPlane.RootPath))
        {
            this.ApprovalReads++
            if (this.Role !== FakeControlPlane.FullAppRole)
            {
                FakeControlPlane.Json(res, 403, { error: FakeControlPlane.ForbiddenError })
                return
            }
            const id = decodeURIComponent(path.slice(FakeControlPlane.ApprovalsPath.length + 1))
            const approval = this.Approvals.find(a => a.id === id)
            FakeControlPlane.Json(res, approval === undefined ? 404 : 200, approval ?? { error: FakeControlPlane.NotFoundError })
            return
        }
        switch (path)
        {
            case FakeControlPlane.ClientsPath:
                FakeControlPlane.Json(res, 200, this.Clients())
                return
            case FakeControlPlane.TenantsPath:
                FakeControlPlane.Json(res, 200, this.Tenants())
                return
            case FakeControlPlane.FleetPath:
                FakeControlPlane.Json(res, 200, this.Fleet())
                return
            case FakeControlPlane.HivesPath:
                FakeControlPlane.Json(res, 200, this.Hives())
                return
            case FakeControlPlane.RolloutsPath:
                FakeControlPlane.Json(res, 200, this.Rollouts())
                return
            case FakeControlPlane.PoliciesPath:
                FakeControlPlane.Json(res, 200, this.Policies())
                return
            case FakeControlPlane.HiveLedgerPath:
                FakeControlPlane.Json(res, 200, this.Ledger())
                return
            case FakeControlPlane.HiveObservationsPath:
                FakeControlPlane.Json(res, 200, this.Observations())
                return
            case FakeControlPlane.ManifestsPath:
                FakeControlPlane.Json(res, 200, this.Manifests())
                return
            case FakeControlPlane.HiveBootstrapPath:
                FakeControlPlane.Json(res, 200, this.Bootstrap())
                return
            case FakeControlPlane.NewHiveBootstrapPath:
                FakeControlPlane.Json(res, 200, this.NewHiveBootstrap())
                return
            case FakeControlPlane.NewHiveInstallPath:
                FakeControlPlane.Json(res, 200, this.InstallProgress())
                return
            default:
                FakeControlPlane.Json(res, 200, [])
        }
    }

    private async Serve(path: string, res: ServerResponse): Promise<void>
    {
        const rel = path === FakeControlPlane.RootPath ? FakeControlPlane.IndexFile : normalize(path).slice(1)
        if (rel.startsWith(FakeControlPlane.ParentSegment))
        {
            this.NotFound.push(path)
            res.writeHead(404)
            res.end()
            return
        }
        try
        {
            const body = await readFile(join(this.root, rel))
            res.writeHead(200, { [FakeControlPlane.ContentTypeHeader]: FakeControlPlane.Types[extname(rel)] ?? FakeControlPlane.DefaultType })
            res.end(body)
            if (extname(rel) === FakeControlPlane.FontExt)
            {
                this.FontsServed.push(path)
            }
        }
        catch
        {
            this.NotFound.push(path)
            res.writeHead(404)
            res.end()
        }
    }
}

// The new app's visible text, as its .mu markup spells it.
class PortalText
{
    public static readonly SignInText = 'Sign in to continue.'
    public static readonly LoginLabel = 'Sign in with password'
    public static readonly StaffSignInLabel = 'Sign in with Pragmatic staff'
    public static readonly BreakGlassLabel = 'Use the break-glass password'
    public static readonly ForbiddenNotice = 'Signed in, but your account has no operator role for this console.'
    public static readonly FailedNotice = "Staff sign-in didn't complete."
    public static readonly FailedQuery = '/?sign_in=failed'
    public static readonly EmailPlaceholder = 'Email'
    public static readonly PasswordPlaceholder = 'Password'
    public static readonly LogoutLabel = 'Log out'
    public static readonly ChangePasswordLabel = 'Change password'
    public static readonly PasswordMismatch = 'The two new passwords do not match.'
    public static readonly PasswordChangedNotice = 'Password changed. Your other sessions were signed out.'
    public static readonly FleetSubtitle = 'Every hive, read from its last check-in. Exceptions first.'
    public static readonly TenantsSubtitle = 'Customer workspaces. Each is bound to exactly one hive.'
    public static readonly TenantDetailCaption = 'Hive binding'
    public static readonly BackLabel = 'Back'
    public static readonly ClientsSubtitle = 'Organisations and people the clients ledger states, with their plan and limits. Each has tenants; each tenant runs in exactly one hive.'
    public static readonly CreateClientLabel = 'Create client'
    // A single-line dialog caption: wrapped text renders as one SVG text per line.
    public static readonly CancelLabel = 'Cancel'
    public static readonly NeedsAttentionCaption = 'Needs attention'
    public static readonly StandUpLabel = 'Stand up a hive'
    public static readonly NewClientChoice = 'New client'
    public static readonly NewTenantChoice = 'New tenant'
    public static readonly NextLabel = 'Next'
    public static readonly TenantIdCaption = 'Tenant id'
    public static readonly HiveIdCaption = 'Hive id'
    public static readonly HiveIdPlaceholder = 'e.g. tailspin-hive'
    public static readonly HiveNamePlaceholder = 'e.g. Tailspin hive'
    public static readonly StandUpSubmitLabel = 'Stand up hive'
    public static readonly InstallingCaption = 'Installing the agent'
    public static readonly ApplyStepLabel = 'Apply the agent'
    public static readonly CheckInStepLabel = 'Wait for the agent to check in'
    public static readonly ConnectedText = 'Connected. The agent checked in.'
    public static readonly ManualTokenCaption = 'One-time agent token'
    public static readonly DeleteHiveLabel = 'Delete hive'
    public static readonly ResetOwnerLabel = 'Reset Owner password'
    public static readonly ResetLabel = 'Reset'
    public static readonly OwnerResetHeading = 'Owner password reset'
    public static readonly DeleteLabel = 'Delete'
    public static readonly DeleteAnywayLabel = 'Delete anyway'
    public static readonly DeleteAnywayTitle = 'Delete the hive anyway?'
    // Each rail section's page title (its H3), in RailEntry order.
    public static readonly SectionTitles: readonly string[] = [
        'Fleet', 'Clients', 'Tenants', 'Hives', 'Hosts', 'Registry & Releases', 'Release Policy', 'Activity', 'Approvals', 'Automation', 'Settings',
    ]
    // The rail an operator.read-only session sees: the operator-only Approvals and Automation are hidden.
    public static readonly ReadOnlySectionTitles: readonly string[] = [
        'Fleet', 'Clients', 'Tenants', 'Hives', 'Hosts', 'Registry & Releases', 'Release Policy', 'Activity', 'Settings',
    ]
    public static readonly ApprovalsSubtitle = 'Supervised actions an agent has queued. Review the request, then approve or refuse it; the agent then runs its approved request once.'
    public static readonly AutomationTitle = 'Automation'
    public static readonly ApproveLabel = 'Approve'
    public static readonly RefuseLabel = 'Refuse'
    public static readonly RefuseReasonPlaceholder = 'e.g. not during the release freeze'
    public static readonly TurnOffLabel = 'Turn off'
    public static readonly TurnOnLabel = 'Turn on'
    public static readonly KillSwitchDialogStart = /^Turn automation off\?/
    public static readonly SaveLabel = 'Save'
    public static readonly DefaultSetting = 'Default (= ceiling)'
    public static readonly NoneLevel = 'None'
    public static readonly StarPrincipal = '*'
    public static readonly NoneValue = 'none'
    public static readonly LastChangedBy = /^Last changed by /
    public static readonly LastChangedBySelf = 'Last changed by op@example.com at 2026-01-01 00:00'
    public static readonly AlreadyResolvedNotice = 'This approval was already resolved or expired.'
    public static readonly NotFoundNotice = 'The approval this link names was not found. It may have been removed, or the link is incomplete.'
    public static readonly PreviewCaption = 'Preview (secrets redacted)'
    public static readonly OneAgentApproval = '1 agent approval'
    public static readonly TwoAgentApprovals = '2 agent approvals'
    public static readonly PendingQuery = 'pending'
    public static readonly ApprovalLink = '/?approval=ap-1'
    public static readonly MissingApprovalLink = '/?approval=nope'
    public static readonly ApprovedStatus = 'approved'
    public static readonly RefusedStatus = 'refused'
    public static readonly HiveDetailCaptions: readonly string[] = [
        'Agent install', 'Download bundle', 'Reissue agent token',
        'Home channel', 'Credentials', 'Rollout', 'Per-hive policy', 'Version history', 'Recent check-ins',
    ]
    public static readonly ReleaseDetailCaptions: readonly string[] = [
        'Manifest', 'What\'s new', 'Where it runs',
    ]
    // What only a registry release's detail adds.
    public static readonly ImagesCaption = 'Images'
    public static readonly SiblingCommitsCaption = 'Sibling commits'
    public static readonly RegistryReleaseCaptions: readonly string[] = [
        'Release', 'Verification', 'Built', 'Server commit', 'Signer key', PortalText.ImagesCaption, PortalText.SiblingCommitsCaption,
    ]
    public static readonly RefreshFromRegistryLabel = 'Refresh from registry'
    public static readonly VerificationHeader = 'Verification'
    public static readonly VerifiedLabel = 'Verified'
    public static readonly RejectedLabel = 'Rejected'
    // Text a template shows only when a binding or a label formatter failed.
    public static readonly BrokenBinding = /undefined|\[object Object\]|NaN/
}

// The rail's entries, in the order app.mu lists the section modules.
enum RailEntry
{
    Fleet,
    Clients,
    Tenants,
    Hives,
    Hosts,
    Releases,
    ReleasePolicy,
    Activity,
    Approvals,
    Automation,
    Settings,
}

// Interaction helpers. Mural renders the whole app as SVG, and each control's
// hit rect sits over its text, so clicks are forced through it. The portal's
// TextBoxes are real browser inputs (TextBox.UsesNativeInput), found by their
// placeholder attribute. The rail is icon-only (its names are tooltips), so an entry is
// clicked at its position, derived from RailLayout below; every click then
// asserts the entry's page title, so a layout drift fails loudly.
class PortalSteps
{
    // Every masked (IsPassword) native input on the page.
    public static readonly PasswordInputs = 'input[type="password"]'
    // The rail's geometry in CSS px at the default viewport, the one place
    // the spec knows it. Mural's ActivityBarRail template is 48 wide (so its
    // icons centre at x=24); its entries are fixed-pitch ActivityBarItems 40
    // apart (32 high + the item padding), the first centred at y=97 (below
    // the shell's title bar and the rail's header actions).
    private static readonly RailLayout = { CenterX: 24, FirstCenterY: 97, Pitch: 40 } as const

    // Text boxes are real browser inputs (TextBox.UsesNativeInput): focus one by its placeholder.
    public static async TypeInto(page: Page, placeholder: string, text: string): Promise<void>
    {
        await page.locator('input[placeholder="' + placeholder + '"]').last().click()
        await page.keyboard.type(text)
    }

    // A dialog's input is clicked and typed into exactly as a person would (no forced focus).
    public static async TypeIntoDialog(page: Page, placeholder: string, text: string): Promise<void>
    {
        const input = page.locator('input[placeholder="' + placeholder + '"]').last()
        await input.click()
        await page.keyboard.type(text)
        await expect(input).toHaveValue(text)
    }

    // The n-th masked password input (0: current, 1: new, 2: confirm), clicked and typed into as a person would.
    public static async TypePassword(page: Page, index: number, text: string): Promise<void>
    {
        const input = page.locator(PortalSteps.PasswordInputs).nth(index)
        const box = await input.boundingBox()
        if (box === null)
        {
            throw new Error('password input ' + index + ' has no box')
        }
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        await page.keyboard.type(text)
        await expect(input).toHaveValue(text)
    }

    // A mouse click at the centre of the LOWEST visible exact text match on screen: a dialog's button, not the
    // header button (or its tooltip) of the same label above it.
    public static async RealClickLowest(page: Page, text: string): Promise<void>
    {
        const matches = PortalSteps.Text(page, text).filter({ visible: true })
        let lowest: { x: number; y: number; width: number; height: number } | null = null
        for (let i = 0; i < await matches.count(); i++)
        {
            const box = await matches.nth(i).boundingBox()
            if (box !== null && (lowest === null || box.y > lowest.y))
            {
                lowest = box
            }
        }
        if (lowest === null)
        {
            throw new Error('no box for ' + text)
        }
        await page.mouse.click(lowest.x + lowest.width / 2, lowest.y + lowest.height / 2)
    }

    // A mouse click at the on-screen centre of the visible text, as a person clicks (no forced dispatch to the element).
    public static async RealClick(page: Page, text: string): Promise<void>
    {
        const box = await PortalSteps.Visible(page, text).boundingBox()
        if (box === null)
        {
            throw new Error('no box for ' + text)
        }
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    }

    public static Text(page: Page, text: string): Locator
    {
        return page.getByText(text, { exact: true })
    }

    public static async Click(page: Page, text: string): Promise<void>
    {
        await PortalSteps.Text(page, text).first().click({ force: true })
    }

    // Clicks a rail entry and waits for that section's page title.
    public static async OpenSection(page: Page, entry: RailEntry): Promise<void>
    {
        const layout = PortalSteps.RailLayout
        await page.mouse.click(layout.CenterX, layout.FirstCenterY + layout.Pitch * entry)
        await expect(PortalSteps.Visible(page, PortalText.SectionTitles[entry]!)).toBeVisible()
    }

    // The first visible exact match (tooltips and offscreen copies excluded).
    public static Visible(page: Page, text: string): Locator
    {
        return PortalSteps.Text(page, text).filter({ visible: true }).first()
    }

    // Asserts no rendered text shows a broken binding.
    public static async ExpectNoBrokenText(page: Page): Promise<void>
    {
        await expect(page.getByText(PortalText.BrokenBinding)).toHaveCount(0)
    }
}

test.describe('admin portal', () =>
{
    const fake = new FakeControlPlane()
    let base = ''

    test.beforeAll(async () => { base = await fake.Start() })
    test.afterAll(async () => { await fake.Stop() })
    test.beforeEach(() =>
    {
        fake.Authenticated = true
        fake.StaffSignIn = false
        fake.StaffBegins = 0
        fake.Calls.length = 0
        fake.NotFound.length = 0
        fake.FontsServed.length = 0
        fake.InstallReads = 0
        fake.ForcedDelete = false
        fake.ResetAutomation()
    })
    test.afterEach(() =>
    {
        expect(fake.Mutations).toEqual([])
        expect(fake.NotFound).toEqual([])
    })

    test('the theme fonts are served from the build', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await expect.poll(() => fake.FontsServed.length).toBeGreaterThan(0)
        expect(fake.NotFound).toEqual([])
    })

    test('every rail entry opens its section', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        for (const entry of [RailEntry.Clients, RailEntry.Tenants, RailEntry.Hives, RailEntry.Hosts, RailEntry.Releases,
            RailEntry.ReleasePolicy, RailEntry.Activity, RailEntry.Settings, RailEntry.Fleet])
        {
            await PortalSteps.OpenSection(page, entry)
        }
    })

    test('Fleet: a hive that never checked in is listed under Needs attention', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await expect(PortalSteps.Visible(page, PortalText.NeedsAttentionCaption)).toBeVisible()
        // Once in the Needs-attention list, once in the hives table.
        await expect(PortalSteps.Text(page, FakeControlPlane.SilentHiveName).filter({ visible: true })).toHaveCount(2)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Fleet: a hive row opens the hive detail with every section rendered', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.Click(page, FakeControlPlane.HiveName)
        for (const caption of PortalText.HiveDetailCaptions)
        {
            await expect(PortalSteps.Visible(page, caption)).toBeVisible()
        }
        await expect(PortalSteps.Visible(page, FakeControlPlane.HiveId)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.BootstrapFileName)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.CredentialRef)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.Version)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.Image)).toBeVisible()
        // Row-specific: the Version history (ledger) row and the Recent check-ins row.
        await expect(PortalSteps.Visible(page, FakeControlPlane.AdoptedLabel)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.CheckInSummary)).toBeVisible()
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Releases: a version row opens the release detail with every section rendered', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Releases)
        await PortalSteps.Click(page, FakeControlPlane.Version)
        for (const caption of PortalText.ReleaseDetailCaptions)
        {
            await expect(PortalSteps.Visible(page, caption)).toBeVisible()
        }
        await expect(PortalSteps.Visible(page, FakeControlPlane.DigestLabel)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.Notes)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.HiveName)).toBeVisible()
        // A local manifest shows none of a registry release's provenance.
        await expect(PortalSteps.Text(page, PortalText.SiblingCommitsCaption).filter({ visible: true })).toHaveCount(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Releases: the list offers Refresh from registry and shows each version\'s verification', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Releases)
        await expect(PortalSteps.Visible(page, PortalText.RefreshFromRegistryLabel)).toBeVisible()
        await expect(PortalSteps.Visible(page, PortalText.VerificationHeader)).toBeVisible()
        await expect(PortalSteps.Visible(page, PortalText.VerifiedLabel)).toBeVisible()
        await expect(PortalSteps.Visible(page, PortalText.RejectedLabel)).toBeVisible()
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Releases: a registry release shows its provenance and eight images; a rejected one its reason', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Releases)
        await PortalSteps.Click(page, FakeControlPlane.RegistryVersion)
        for (const caption of PortalText.RegistryReleaseCaptions)
        {
            await expect(PortalSteps.Visible(page, caption)).toBeVisible()
        }
        await expect(PortalSteps.Visible(page, FakeControlPlane.BuiltAtLabel)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.SigningKeyId)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.SiblingRepo)).toBeVisible()
        expect(await PortalSteps.Text(page, FakeControlPlane.ServerCommitShort).filter({ visible: true }).count()).toBe(2)
        for (const [i, app] of FakeControlPlane.ReleaseApps.entries())
        {
            await expect(PortalSteps.Visible(page, app)).toBeVisible()
            await expect(PortalSteps.Visible(page, FakeControlPlane.ReleaseDigestLabel(i))).toBeVisible()
        }
        await PortalSteps.ExpectNoBrokenText(page)
        await PortalSteps.Click(page, PortalText.BackLabel)
        await PortalSteps.Click(page, FakeControlPlane.RejectedVersion)
        await expect(PortalSteps.Visible(page, FakeControlPlane.RejectedReason)).toBeVisible()
        await expect(PortalSteps.Text(page, PortalText.ImagesCaption).filter({ visible: true })).toHaveCount(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('logging in posts the credentials and then shows the Fleet page', async ({ page }) =>
    {
        fake.Authenticated = false
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.SignInText)).toBeVisible()
        await PortalSteps.TypeInto(page, PortalText.EmailPlaceholder, FakeControlPlane.OperatorEmail)
        await PortalSteps.TypeInto(page, PortalText.PasswordPlaceholder, FakeControlPlane.OperatorPassword)
        await PortalSteps.Click(page, PortalText.LoginLabel)
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.LoginPath)).toBeDefined()
        expect(fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.LoginPath)!.body).toEqual({
            email: FakeControlPlane.OperatorEmail,
            password: FakeControlPlane.OperatorPassword,
        })
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await expect(PortalSteps.Text(page, FakeControlPlane.HiveName).first()).toBeVisible()
    })

    test('staff sign-in is the primary action when offered; break-glass sits behind its disclosure', async ({ page }) =>
    {
        fake.Authenticated = false
        fake.StaffSignIn = true
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.StaffSignInLabel)).toBeVisible()
        await expect(page.getByPlaceholder(PortalText.PasswordPlaceholder)).toHaveCount(0)
        await PortalSteps.Click(page, PortalText.BreakGlassLabel)
        await PortalSteps.TypeInto(page, PortalText.EmailPlaceholder, FakeControlPlane.OperatorEmail)
        await PortalSteps.TypeInto(page, PortalText.PasswordPlaceholder, FakeControlPlane.OperatorPassword)
        await PortalSteps.Click(page, PortalText.LoginLabel)
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.LoginPath)).toBeDefined()
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
    })

    test('staff sign-in leaves for the begin route; a refusal comes back as the no-operator-role page', async ({ page }) =>
    {
        fake.Authenticated = false
        fake.StaffSignIn = true
        await page.goto(base)
        await PortalSteps.Click(page, PortalText.StaffSignInLabel)
        await expect.poll(() => fake.StaffBegins).toBe(1)
        await expect(PortalSteps.Text(page, PortalText.ForbiddenNotice)).toBeVisible()
        await expect(PortalSteps.Text(page, PortalText.StaffSignInLabel)).toBeVisible()
    })

    test('a staff sign-in that did not complete says so on the sign-in page', async ({ page }) =>
    {
        fake.Authenticated = false
        fake.StaffSignIn = true
        await page.goto(base + PortalText.FailedQuery)
        await expect(PortalSteps.Text(page, PortalText.FailedNotice)).toBeVisible()
        await expect(PortalSteps.Text(page, PortalText.StaffSignInLabel)).toBeVisible()
    })

    test('Tenants: a tenant row opens its detail and Back returns to the list', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Tenants)
        await PortalSteps.Click(page, FakeControlPlane.TenantName)
        await expect(PortalSteps.Text(page, PortalText.TenantDetailCaption)).toBeVisible()
        await PortalSteps.Click(page, PortalText.BackLabel)
        await expect(PortalSteps.Text(page, PortalText.TenantsSubtitle)).toBeVisible()
        await expect(PortalSteps.Text(page, PortalText.TenantDetailCaption)).not.toBeVisible()
    })

    test('Clients: the list is read-only (clients come from the clients ledger: no Create client)', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Clients)
        await expect(PortalSteps.Text(page, PortalText.ClientsSubtitle)).toBeVisible()
        await expect(PortalSteps.Text(page, PortalText.CreateClientLabel)).toHaveCount(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Hives: the stand-up wizard picks an existing client and tenant from ComboBoxes', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Hives)
        await PortalSteps.Click(page, PortalText.StandUpLabel)
        await expect(PortalSteps.Visible(page, FakeControlPlane.ClientName)).toBeVisible()
        await expect(PortalSteps.Text(page, PortalText.NewClientChoice)).toHaveCount(0)
        await PortalSteps.Click(page, PortalText.NextLabel)
        await expect(PortalSteps.Visible(page, PortalText.NewTenantChoice)).toBeVisible()
        await PortalSteps.Click(page, PortalText.NewTenantChoice)
        await PortalSteps.Visible(page, FakeControlPlane.TenantName).click({ force: true })
        await expect(PortalSteps.Text(page, PortalText.TenantIdCaption).filter({ visible: true })).toHaveCount(0)
        await PortalSteps.Click(page, PortalText.NextLabel)
        await expect(PortalSteps.Visible(page, PortalText.HiveIdCaption)).toBeVisible()
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Hives: standing up a Local hive installs its agent automatically and ends Connected, never showing the token', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Hives)
        await PortalSteps.Click(page, PortalText.StandUpLabel)
        await expect(PortalSteps.Visible(page, FakeControlPlane.ClientName)).toBeVisible()
        await PortalSteps.Click(page, PortalText.NextLabel)
        await expect(PortalSteps.Visible(page, PortalText.NewTenantChoice)).toBeVisible()
        await PortalSteps.Click(page, PortalText.NewTenantChoice)
        await PortalSteps.Visible(page, FakeControlPlane.TenantName).click({ force: true })
        await PortalSteps.Click(page, PortalText.NextLabel)
        await expect(PortalSteps.Visible(page, PortalText.HiveIdCaption)).toBeVisible()
        await PortalSteps.TypeInto(page, PortalText.HiveIdPlaceholder, FakeControlPlane.NewHiveId)
        await PortalSteps.TypeInto(page, PortalText.HiveNamePlaceholder, FakeControlPlane.NewHiveName)
        await PortalSteps.Click(page, PortalText.NextLabel)
        await PortalSteps.Click(page, PortalText.StandUpSubmitLabel)
        await expect(PortalSteps.Visible(page, PortalText.InstallingCaption)).toBeVisible()
        await expect(PortalSteps.Visible(page, PortalText.ApplyStepLabel)).toBeVisible()
        await expect(PortalSteps.Visible(page, PortalText.CheckInStepLabel)).toBeVisible()
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, '/api/hives/' + FakeControlPlane.NewHiveId + '/agent-install')).toBeDefined()
        // Polled every 2 s: a mid-way read, then Connected.
        await expect(PortalSteps.Visible(page, PortalText.ConnectedText)).toBeVisible({ timeout: 10000 })
        expect(fake.InstallReads).toBeGreaterThanOrEqual(2)
        await expect(page.getByText(FakeControlPlane.ProvisionToken)).toHaveCount(0)
        await expect(PortalSteps.Text(page, PortalText.ManualTokenCaption).filter({ visible: true })).toHaveCount(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Hives: a delete that cannot remove the agent shows why and offers Delete anyway, which force-deletes', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.Click(page, FakeControlPlane.HiveName)
        await PortalSteps.Visible(page, PortalText.DeleteHiveLabel).click({ force: true })
        await PortalSteps.TypeIntoDialog(page, FakeControlPlane.HiveId, FakeControlPlane.HiveId)
        await PortalSteps.Visible(page, PortalText.DeleteLabel).click({ force: true })
        // Wrapped text renders one SVG text per line: match the reason's first words.
        await expect(page.getByText(FakeControlPlane.UninstallFailureStart).filter({ visible: true }).first()).toBeVisible()
        await expect.poll(() => fake.Find('DELETE', FakeControlPlane.HiveItemPath)).toBeDefined()
        expect(fake.ForcedDelete).toBe(false)
        await PortalSteps.Visible(page, PortalText.CancelLabel).click({ force: true })
        await PortalSteps.Visible(page, PortalText.DeleteAnywayLabel).click({ force: true })
        await expect(PortalSteps.Visible(page, PortalText.DeleteAnywayTitle)).toBeVisible()
        await PortalSteps.TypeIntoDialog(page, FakeControlPlane.HiveId, FakeControlPlane.HiveId)
        await PortalSteps.Text(page, PortalText.DeleteAnywayLabel).filter({ visible: true }).last().click({ force: true })
        await expect.poll(() => fake.ForcedDelete).toBe(true)
        await expect(PortalSteps.Text(page, PortalText.DeleteAnywayTitle).filter({ visible: true })).toHaveCount(0)
        // Back on the hives list, which says what the delete anyway may have left behind.
        await expect(page.getByText(FakeControlPlane.DeletedNoticeStart).filter({ visible: true }).first()).toBeVisible()
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Tenants: Reset Owner password confirms by name and reveals the new password once', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Tenants)
        await PortalSteps.Click(page, FakeControlPlane.TenantName)
        await PortalSteps.Visible(page, PortalText.ResetOwnerLabel).click({ force: true })
        await PortalSteps.TypeIntoDialog(page, FakeControlPlane.TenantId, FakeControlPlane.TenantId)
        await PortalSteps.Visible(page, PortalText.ResetLabel).click({ force: true })
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.OwnerResetPath)).toBeDefined()
        await expect(PortalSteps.Visible(page, PortalText.OwnerResetHeading)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.OwnerResetPassword)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.OwnerResetEmail)).toBeVisible()
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('a dialog text box takes a real click and real typing (no forced focus)', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Tenants)
        await PortalSteps.Click(page, FakeControlPlane.TenantName)
        await PortalSteps.Visible(page, PortalText.ResetOwnerLabel).click({ force: true })
        const input = page.locator('input[placeholder="' + FakeControlPlane.TenantId + '"]').last()
        await expect(input).toBeVisible()
        const box = await input.boundingBox()
        if (box === null)
        {
            throw new Error('the dialog input has no box')
        }
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        await page.keyboard.type(FakeControlPlane.TenantId)
        await expect(input).toHaveValue(FakeControlPlane.TenantId)
    })

    test('a dialog confirm button takes a real click after real typing', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Tenants)
        await PortalSteps.Click(page, FakeControlPlane.TenantName)
        await PortalSteps.Visible(page, PortalText.ResetOwnerLabel).click({ force: true })
        await PortalSteps.TypeIntoDialog(page, FakeControlPlane.TenantId, FakeControlPlane.TenantId)
        await PortalSteps.RealClick(page, PortalText.ResetLabel)
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.OwnerResetPath)).toBeDefined()
        await expect(PortalSteps.Visible(page, PortalText.OwnerResetHeading)).toBeVisible()
    })

    test('Change password: real clicks and typing into three masked inputs; a mismatch says so inline; the change lands and the header says so', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.RealClick(page, PortalText.ChangePasswordLabel)
        await expect(page.locator(PortalSteps.PasswordInputs)).toHaveCount(3)
        await PortalSteps.TypePassword(page, 0, FakeControlPlane.CurrentPassword)
        await PortalSteps.TypePassword(page, 1, FakeControlPlane.NewPassword)
        await PortalSteps.TypePassword(page, 2, FakeControlPlane.NewPassword + 'x')
        await expect(PortalSteps.Visible(page, PortalText.PasswordMismatch)).toBeVisible()
        await page.keyboard.press('Backspace')
        await expect(PortalSteps.Text(page, PortalText.PasswordMismatch).filter({ visible: true })).toHaveCount(0)
        await PortalSteps.RealClickLowest(page, PortalText.ChangePasswordLabel)
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.SessionPasswordPath)?.body).toEqual({
            currentPassword: FakeControlPlane.CurrentPassword, newPassword: FakeControlPlane.NewPassword, confirmPassword: FakeControlPlane.NewPassword,
        })
        await expect(PortalSteps.Visible(page, PortalText.PasswordChangedNotice)).toBeVisible()
        await expect(page.locator(PortalSteps.PasswordInputs)).toHaveCount(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Change password: a wrong current password keeps the dialog open with the reason and the operator signed in', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.RealClick(page, PortalText.ChangePasswordLabel)
        await PortalSteps.TypePassword(page, 0, FakeControlPlane.WrongCurrentPassword)
        await PortalSteps.TypePassword(page, 1, FakeControlPlane.NewPassword)
        await PortalSteps.TypePassword(page, 2, FakeControlPlane.NewPassword)
        await PortalSteps.RealClickLowest(page, PortalText.ChangePasswordLabel)
        await expect(PortalSteps.Visible(page, FakeControlPlane.WrongPasswordError)).toBeVisible()
        await expect(page.locator(PortalSteps.PasswordInputs)).toHaveCount(3)
        await expect(PortalSteps.Text(page, PortalText.SignInText)).toHaveCount(0)
    })

    test('Log out posts to the server and returns to the login page', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.Click(page, PortalText.LogoutLabel)
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.LogoutPath)).toBeDefined()
        await expect(PortalSteps.Text(page, PortalText.SignInText)).toBeVisible()
    })

    test('Approvals: an operator approves a pending approval and it leaves the pending list', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Approvals)
        await expect(PortalSteps.Visible(page, FakeControlPlane.ApprovalAction)).toBeVisible()
        await PortalSteps.RealClickLowest(page, PortalText.ApproveLabel)
        // The confirm dialog is open once its Cancel shows (its wrapped prompt renders one SVG text per line).
        await expect(PortalSteps.Visible(page, PortalText.CancelLabel)).toBeVisible()
        await PortalSteps.RealClickLowest(page, PortalText.ApproveLabel)
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.ApprovalsPath + '/' + FakeControlPlane.ApprovalId + '/approve')).toBeDefined()
        await expect.poll(() => fake.Approvals[0]?.status).toBe(PortalText.ApprovedStatus)
        await expect(PortalSteps.Text(page, PortalText.ApproveLabel).filter({ visible: true })).toHaveCount(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Approvals: an operator refuses with a reason', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Approvals)
        await PortalSteps.RealClickLowest(page, PortalText.RefuseLabel)
        await PortalSteps.TypeIntoDialog(page, PortalText.RefuseReasonPlaceholder, FakeControlPlane.RefuseReason)
        await PortalSteps.RealClickLowest(page, PortalText.RefuseLabel)
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.ApprovalsPath + '/' + FakeControlPlane.ApprovalId + '/refuse')?.body).toEqual({ reason: FakeControlPlane.RefuseReason })
        await expect.poll(() => fake.Approvals[0]?.status).toBe(PortalText.RefusedStatus)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Approvals: a request resolved elsewhere says so, and a poll does not clear the notice', async ({ page }) =>
    {
        fake.ResolvedElsewhere = true
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Approvals)
        await expect(PortalSteps.Visible(page, FakeControlPlane.ApprovalAction)).toBeVisible()
        await PortalSteps.RealClickLowest(page, PortalText.ApproveLabel)
        await expect(PortalSteps.Visible(page, PortalText.CancelLabel)).toBeVisible()
        await PortalSteps.RealClickLowest(page, PortalText.ApproveLabel)
        await expect(PortalSteps.Visible(page, PortalText.AlreadyResolvedNotice)).toBeVisible()
        const reads = fake.ApprovalsReads
        await expect.poll(() => fake.ApprovalsReads, { timeout: 15000 }).toBeGreaterThan(reads)
        await expect(PortalSteps.Visible(page, PortalText.AlreadyResolvedNotice)).toBeVisible()
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('an approval link opens that approval\'s detail for a resolver, with its redacted preview', async ({ page }) =>
    {
        await page.goto(base + PortalText.ApprovalLink)
        await expect(PortalSteps.Visible(page, PortalText.PreviewCaption)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.ApprovalAction)).toBeVisible()
        await expect.poll(() => fake.ApprovalReads).toBeGreaterThan(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('an approval link to an approval the console does not have lands on the list with a not-found notice', async ({ page }) =>
    {
        await page.goto(base + PortalText.MissingApprovalLink)
        await expect(PortalSteps.Visible(page, PortalText.NotFoundNotice)).toBeVisible()
        await expect(PortalSteps.Visible(page, PortalText.ApprovalsSubtitle)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.ApprovalAction)).toBeVisible()
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('signed out, an approval link survives staff sign-in: begin carries the return, the browser lands on the detail', async ({ page }) =>
    {
        fake.Authenticated = false
        fake.StaffSignIn = true
        fake.StaffBeginSignsIn = true
        await page.goto(base + PortalText.ApprovalLink)
        await PortalSteps.Click(page, PortalText.StaffSignInLabel)
        await expect.poll(() => fake.StaffBeginReturns).toEqual([PortalText.ApprovalLink])
        await expect(PortalSteps.Visible(page, PortalText.PreviewCaption)).toBeVisible()
        expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(PortalText.ApprovalLink)
    })

    test('a refused staff sign-in from an approval link keeps the link: signing in again carries the same return', async ({ page }) =>
    {
        fake.Authenticated = false
        fake.StaffSignIn = true
        await page.goto(base + PortalText.ApprovalLink)
        await PortalSteps.Click(page, PortalText.StaffSignInLabel)
        await expect(PortalSteps.Text(page, PortalText.ForbiddenNotice)).toBeVisible()
        await PortalSteps.Click(page, PortalText.StaffSignInLabel)
        await expect.poll(() => fake.StaffBeginReturns).toEqual([PortalText.ApprovalLink, PortalText.ApprovalLink])
    })

    test('signed out without a link, staff sign-in carries no return', async ({ page }) =>
    {
        fake.Authenticated = false
        fake.StaffSignIn = true
        fake.StaffBeginSignsIn = true
        await page.goto(base)
        await PortalSteps.Click(page, PortalText.StaffSignInLabel)
        await expect.poll(() => fake.StaffBeginReturns).toEqual([null])
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
    })

    test('the header badge counts pending agent approvals only, opens Approvals, and clears after approve', async ({ page }) =>
    {
        fake.Approvals.push({ ...fake.Approvals[0]!, id: 'ap-2', status: PortalText.ApprovedStatus })
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await expect(PortalSteps.Visible(page, PortalText.OneAgentApproval)).toBeVisible()
        expect(fake.ApprovalsQueries).toContain(PortalText.PendingQuery)
        await PortalSteps.RealClick(page, PortalText.OneAgentApproval)
        await expect(PortalSteps.Visible(page, PortalText.ApprovalsSubtitle)).toBeVisible()
        await PortalSteps.RealClickLowest(page, PortalText.ApproveLabel)
        await expect(PortalSteps.Visible(page, PortalText.CancelLabel)).toBeVisible()
        await PortalSteps.RealClickLowest(page, PortalText.ApproveLabel)
        await expect.poll(() => fake.Approvals[0]?.status).toBe(PortalText.ApprovedStatus)
        await expect(PortalSteps.Text(page, PortalText.OneAgentApproval).filter({ visible: true })).toHaveCount(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('approving from the approval link\'s detail resolves it and clears the badge', async ({ page }) =>
    {
        await page.goto(base + PortalText.ApprovalLink)
        await expect(PortalSteps.Visible(page, PortalText.PreviewCaption)).toBeVisible()
        await expect(PortalSteps.Visible(page, PortalText.OneAgentApproval)).toBeVisible()
        await PortalSteps.RealClickLowest(page, PortalText.ApproveLabel)
        await expect(PortalSteps.Visible(page, PortalText.CancelLabel)).toBeVisible()
        await PortalSteps.RealClickLowest(page, PortalText.ApproveLabel)
        await expect.poll(() => fake.Find(FakeControlPlane.MethodPost, FakeControlPlane.ApprovalsPath + '/' + FakeControlPlane.ApprovalId + '/approve')).toBeDefined()
        await expect(PortalSteps.Visible(page, PortalText.ApprovedStatus)).toBeVisible()
        await expect(PortalSteps.Text(page, PortalText.OneAgentApproval).filter({ visible: true })).toHaveCount(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('a read-only operator\'s approval link opens nothing and shows no badge; the console is never asked', async ({ page }) =>
    {
        fake.Role = FakeControlPlane.ReadOnlyAppRole
        await page.goto(base + PortalText.ApprovalLink)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await expect(PortalSteps.Text(page, PortalText.PreviewCaption)).toHaveCount(0)
        await expect(PortalSteps.Text(page, PortalText.OneAgentApproval)).toHaveCount(0)
        expect(fake.ApprovalReads).toBe(0)
        expect(fake.ApprovalsReads).toBe(0)
    })

    test('Automation: the catalogue lists every action, and a never-changed policy names nobody', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Automation)
        await expect(PortalSteps.Visible(page, FakeControlPlane.ApprovalAction)).toBeVisible()
        await expect(PortalSteps.Visible(page, FakeControlPlane.PasswordResetAction)).toBeVisible()
        await expect(page.getByText(PortalText.LastChangedBy)).toHaveCount(0)
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Automation: lowering a setting saves a document the console accepts, and the footer names who changed it', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Automation)
        await expect(PortalSteps.Visible(page, FakeControlPlane.ApprovalAction)).toBeVisible()
        // The lowest Default selector is platform.releases.refresh's (its area sorts after operators).
        await PortalSteps.RealClickLowest(page, PortalText.DefaultSetting)
        await PortalSteps.RealClickLowest(page, PortalText.NoneLevel)
        await PortalSteps.RealClick(page, PortalText.SaveLabel)
        await expect.poll(() => fake.Policy.settings).toEqual([{ action: FakeControlPlane.ApprovalAction, principal: PortalText.StarPrincipal, level: PortalText.NoneValue }])
        expect(fake.PolicyRejections).toEqual([])
        await expect(PortalSteps.Visible(page, PortalText.LastChangedBySelf)).toBeVisible()
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('Automation: turning the kill switch off then on saves the expected document each time', async ({ page }) =>
    {
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        await PortalSteps.OpenSection(page, RailEntry.Automation)
        const puts = (): Call[] => fake.Calls.filter(c => c.method === 'PUT' && c.path === FakeControlPlane.AutomationPolicyPath)
        await expect(PortalSteps.Visible(page, PortalText.TurnOffLabel)).toBeVisible()
        // Off: the kill switch is an emergency control, so confirming it persists immediately (no separate Save).
        await PortalSteps.RealClickLowest(page, PortalText.TurnOffLabel)
        await expect(page.getByText(PortalText.KillSwitchDialogStart).filter({ visible: true }).first()).toBeVisible()
        await PortalSteps.RealClickLowest(page, PortalText.TurnOffLabel)
        // The whole document, as the console's strict parser takes it (the audit fields travel too).
        await expect.poll(() => puts()[0]?.body).toEqual({ schema: 1, enabled: false, settings: [], ticketLifetimeMs: 86400000, pendingLifetimeMs: 604800000, updatedBy: null, updatedAt: null })
        await expect.poll(() => fake.Policy.enabled).toBe(false)
        // On again: no confirmation; the reloaded switch reads off, clicking it persists enabled true.
        await expect(PortalSteps.Visible(page, PortalText.TurnOnLabel)).toBeVisible()
        await PortalSteps.RealClick(page, PortalText.TurnOnLabel)
        await expect.poll(() => (puts().pop()?.body as { enabled?: boolean } | undefined)?.enabled).toBe(true)
        await expect.poll(() => fake.Policy.enabled).toBe(true)
        await expect(PortalSteps.Visible(page, PortalText.TurnOffLabel)).toBeVisible()
        expect(puts().length).toBe(2)
        expect(fake.PolicyRejections).toEqual([])
        await PortalSteps.ExpectNoBrokenText(page)
    })

    test('a read-only operator sees neither the Approvals nor the Automation section', async ({ page }) =>
    {
        fake.Role = FakeControlPlane.ReadOnlyAppRole
        await page.goto(base)
        await expect(PortalSteps.Text(page, PortalText.FleetSubtitle)).toBeVisible()
        // Neither operator-only section's page title can appear (the rail has no entry for it).
        await expect(PortalSteps.Text(page, PortalText.SectionTitles[RailEntry.Approvals]!)).toHaveCount(0)
        await expect(PortalSteps.Text(page, PortalText.AutomationTitle)).toHaveCount(0)
        // The rail is the shorter read-only set: the entry at the Approvals slot is now Settings.
        await page.mouse.click(24, 97 + 40 * (PortalText.ReadOnlySectionTitles.length - 1))
        await expect(PortalSteps.Visible(page, 'Settings')).toBeVisible()
    })
})
