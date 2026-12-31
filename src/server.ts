import { HiveNameBook } from './hive-names/hive-names.js'
import { TunnelAdmission } from './hive-names/tunnel-admission.js'
import { CloudflareDnsClient } from './dns/cloudflare-dns-client.js'
import { LedgerSettings } from './customer/ledger-settings.js'
import { LedgerTenantClient } from './customer/ledger-tenant-client.js'
import { HiveDnsPublisher } from './dns/hive-dns-publisher.js'
import { HiveDnsSettings } from './dns/hive-dns-settings.js'
import { DnsChallenges } from './dns/dns-challenge-handler.js'
import { CapabilityReconcilerRegistry } from './capabilities/capability-reconciler.js'
import { IngressDnsReconciler } from './capabilities/reconcilers/ingress-dns-reconciler.js'
import { CapabilityReconcileLoop } from './capabilities/capability-reconcile-loop.js'
import { RegistryAuthorizer } from './registry/registry-authorizer.js'
import { RegistryOperatorRoutes } from './registry/registry-operator-routes.js'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { isIP } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { TenantAccountIndex, UserSeeder, type IEnvironmentService, HiveOrchestratorFactory, ManifestRegistry, AdoptionLedgerRegistry, ConsoleFingerprintKeys, type ITenantEmailDomains, EnvironmentPlacement, BundleBuilderAdapter, UserSeederAdapter, EnvironmentRuntimeResolver, InClusterEnvironmentRuntime, EnvironmentRegistry, EnvironmentTagStore, EnvironmentService, GraphService, NetPortProbe, PortAllocator, type IIdpService, IdpAdminClient, TenantSessions, TenantPrincipalSessions, MasterKeyFile } from './tenant-plane/index.js'
import { SealedSecretStore } from './sealed-secret-store.js'
import { LocalDesktopDiscoveryBackend } from './desktop-discovery-backend.js'
import { DesktopDiscoveryEndpoint } from '@pragmatic-tech-ai/pragmatic-platform-link'
import { InternalHost } from './internal/internal-host.js'
import { HiveChannel } from './hive-channel/hive-channel.js'
import { IntentOutbox } from './intents/intent-outbox.js'
import { IntentPublisher } from './intents/intent-publisher.js'
import { IntentStore } from './intents/intent-record.js'
import { OperatorIntentRoutes } from './intents/operator-intent-routes.js'
import { RolloutIntents } from './intents/rollout-intents.js'
import { SqlIntentSequences } from './intents/sql-intent-sequences.js'
import { InternalSettings } from './internal/internal-settings.js'
import { ClientProjection } from './entitlements/client-projection.js'
import { SqlEntitlementSink } from './entitlements/sql-entitlement-sink.js'
import { OperatorEntitlementGate } from './entitlements/operator-entitlement-gate.js'
import { CentralLoginVerifiers } from './customer/central-login-verifiers.js'
import { ClientLock } from './customer/client-lock.js'
import { ClientUsage } from './customer/client-usage.js'
import { PlatformCustomerApiService } from './customer/platform-customer-api-service.js'
import { EnrolmentCodeIssuer } from './enrolment/enrolment-code-issuer.js'
import { EnrolmentCodeRegistry, SqlEnrolmentCodeLookup } from './enrolment/enrolment-code-record.js'
import { PlacementRegistry } from './placement/placement-registry.js'
import { PlacementStore } from './placement/placement-record.js'
import { InfraTargetMode, InfraTargetModes } from './infra-target-mode.js'
import { NoInfraTargetOrchestrators, NoTargetEnvironmentRuntime, NoTargetIdpDriver } from './no-infra-target.js'
import { RefusingEnvironmentAdmin } from './refusing-environment-admin.js'
import { ConsoleEnv } from './console-env.js'
import { HostedHiveOrchestratorFactory } from './hosted-hive-orchestrator-factory.js'
import type { IClusterCredentialSource } from './hosted-cluster-kube-transport.js'
import { HostChannel } from './hosts/host-channel.js'
import { HostStore } from './hosts/host-record.js'
import { ServiceAccountIssuers, ServiceAccountIssuerStore } from './hive-identity/service-account-issuers.js'
import { PlacementIssuerLabels } from './hive-identity/placement-issuer-labels.js'
import { TenantIdpTargetReader } from './tenant-plane/tenant-idp-target-reader.js'
import { HostRegistry } from './hosts/host-registry.js'
import { HostRoutes } from './hosts/host-routes.js'
import { PlatformSealingKey } from './hosts/platform-sealing-key.js'
import { CatalogueOfferedReleases } from './placement/offered-releases.js'
import { PlacementHiveLink } from './placement/placement-hive-link.js'
import { BrokerRedirectUpdater } from './parent-link/broker-redirect-updater.js'
import { PlacementQueueStore } from './placement/placement-queue.js'
import { fileURLToPath } from 'node:url'
import { ControlPlaneHost } from './control-plane-host.js'
import { PlatformHiveOrchestratorFactory } from './platform-hive-orchestrator-factory.js'
import { GatingRegistry } from './gating-record.js'
import { SelectionRegistry } from './selection-record.js'
import { HiveObservationRegistry } from './hive-observation-record.js'
import { ConsoleAdvertRegistry } from './console-advert-registry.js'
import { ConsoleAdvertReceiver } from './console-advert-receiver.js'
import { ConsoleDomainApprovals } from './console-domain-approvals.js'
import { PlatformEmailDomains } from './platform-email-domains.js'
import { DomainVerificationRechecker } from './domain-verification-rechecker.js'
import { DomainTxtVerifier, NodeTxtResolver } from './txt-resolver.js'
import { RolloutRegistrationRegistry } from './rollout-registration-record.js'
import { ReleasePolicyRegistry } from './release-policy-record.js'
import { PlatformDeploymentRegistry } from './platform-deployment-registry.js'
import { ClientRegistry } from './client-registry.js'
import { HiveTemplateCatalog, TemplateSourceRegistry, HiveTemplateLibrary } from './hive-template-library.js'
import { HiveRegistry } from './hive-registry.js'
import { PlatformDirectory } from './platform-directory.js'
import { PlatformObjectTagSource } from './platform-object-tag-source.js'
import { TenantRegistry } from './tenant-registry.js'
import { ReleaseApp, FileKeyStore, type IKeyStore, type IImageSigner, type IImageDigest, ImageSigner, type ISignatureStore } from '@pragmatic-tech-ai/pragmatic-release-toolkit'
import { KeyStores } from './key-stores.js'
import { PinnedKeyStore } from './pinned-key-store.js'
import { ManifestSigner, type IManifestSigner } from './manifest-signer.js'
import { PlatformImageSigner, PlatformSigningKey } from './platform-signing-key.js'
import { RegistryRefImageDigest } from './image-digest.js'
import { FileSignatureStore } from './signature-store.js'
import { PlatformAdminDatabase, PlatformAdminRegistry } from './platform-admin-database.js'
import { OperatorSessions } from './operator-sessions.js'
import { OperatorOidcSettings, OperatorOidcSettingsError } from './operator-sign-in/operator-oidc-settings.js'
import { OperatorServiceBearer, OperatorServiceBearerSettings } from './operator-service-bearer.js'
import { OperatorOidcSignIn } from './operator-sign-in/operator-oidc-sign-in.js'
import { PlatformAdminApprovalMail } from './platform-admin-approval-mail.js'
import { OperatorDirectory } from './operator-sign-in/operator-directory.js'
import { PlatformAdminImport } from './platform-admin-import.js'
import { OperatorIdentity } from './operator-identity.js'
import { IdpRegistry } from './idp-registry.js'
import { IdpService } from './idp-service.js'
import { TenantProvisioningService } from './tenant-provisioning-service.js'
import { ParentIdpSettings } from './parent-idp-settings.js'
import { ParentIdpTargets } from './parent-idp-target.js'
import { TenantRealmTargets } from './tenant-realm-target.js'
import { ParentIdpProvisioner, type IParentIdpProvisioner } from './parent-idp-provisioner.js'
import { PlatformParentLinks } from './parent-link/parent-links.js'
import { AuditTrail, AutomationGate, OidcRelyingParty } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ControlPlaneRoles, ControlPlaneStart, type IControlPlaneListenerStarts } from './control-plane-role.js'
import { ReleaseCatalogConfig, type IReleaseServices } from './release/release-catalog-config.js'
import { ControlPlaneUpgrades } from './control-plane/control-plane-upgrades.js'
import { ControlPlaneIntentStore } from './control-plane/control-plane-upgrade-intent.js'
import { ControlPlaneIntentSigner, ControlPlaneSigners } from './control-plane/control-plane-intent-signer.js'
import { EdgeRelayDiagnosticsClient } from './edge-relay-diagnostics-client.js'
import { RunningComponentVersions } from './control-plane/control-plane-component-sources.js'
import { PlatformAdminComponent } from './platform-admin-component.js'
import { PlatformReleaseCountersigner, type IReleaseCountersigner } from './release/release-countersigner.js'
import type { ReleasePoll } from './release/release-poll.js'

/** The operator side of the composed console. */
interface IOperatorSideStart
{
    host: ControlPlaneHost
    port: number
    bind: string
}

/** What ControlPlaneServer.Main composed for each listener, started in ControlPlaneStart's order. */
class ComposedListeners implements IControlPlaneListenerStarts
{
    private static readonly ListeningPrefix = 'Control plane listening on http://localhost:'
    private static readonly ListeningSuffix = '/'
    private static readonly InternalListeningPrefix = 'Internal API listening on '
    private static readonly LinksPrefix = ', links: '
    private static readonly LinkSeparator = ', '
    private static readonly HostPortSeparator = ':'

    public constructor(private readonly operator: IOperatorSideStart, private readonly internal?: InternalHost)
    {
    }

    public async StartInternalApi(): Promise<void>
    {
        const i = this.internal
        if (i === undefined)
        {
            return
        }
        await i.Listen()
        const address = i.Address()
        console.log(ComposedListeners.InternalListeningPrefix + address.address + ComposedListeners.HostPortSeparator + String(address.port) + ComposedListeners.LinksPrefix + i.Links.join(ComposedListeners.LinkSeparator))
    }

    /** No tenant route is mounted on the operator listener (the co-hosted tenant plane is retired). It binds PRAGMATIC_ADMIN_BIND (default loopback); a
     *  container publishes it on host loopback only. */
    public async StartOperatorHost(): Promise<void>
    {
        await this.operator.host.Listen(this.operator.port, this.operator.bind)
        console.log(ComposedListeners.ListeningPrefix + String(this.operator.port) + ComposedListeners.ListeningSuffix)
    }

}

/** Operator sign-in through the realm, composed: the sign-in routes and the operator directory they record into. */
export class StaffSignIn
{
    public constructor(public readonly SignIn: OperatorOidcSignIn, public readonly Directory: OperatorDirectory)
    {
    }
}

export class ControlPlaneServer
{
    private static readonly StaffSignInOffPrefix = '[control-plane] staff sign-in is off (break-glass only): '
    private static readonly PortEnvVar = 'PRAGMATIC_ADMIN_PORT'
    private static readonly AdminBindEnvVar = 'PRAGMATIC_ADMIN_BIND'
    private static readonly DefaultAdminBind = '127.0.0.1'
    private static readonly LocalhostName = 'localhost'
    private static readonly BadAdminBindPrefix = 'Invalid PRAGMATIC_ADMIN_BIND (expected an IP address or localhost): '
    private static readonly ExitEvent = 'exit'
    private static readonly DefaultPort = 7000
    private static readonly MaxPort = ConsoleEnv.MaxPort
    private static readonly BadPortPrefix = 'Invalid PRAGMATIC_ADMIN_PORT: '
    private static readonly DataDir = 'data'
    private static readonly DataRootEnvVar = 'PRAGMATIC_ADMIN_DATA_ROOT'
    private static readonly KeysDirName = PlatformHiveOrchestratorFactory.KeysDirName
    private static readonly SigningKeyRefEnvVar = 'PRAGMATIC_ADMIN_SIGNING_KEY_REF'
    /** The frontdoor host executor the control-plane upgrade order addresses; the action is absent until it is set. */
    private static readonly ControlPlaneHostIdEnvVar = 'PRAGMATIC_ADMIN_CONTROL_PLANE_HOST_ID'
    private static readonly ControlPlaneHiveHostIdEnvVar = 'PRAGMATIC_ADMIN_CONTROL_PLANE_HIVE_HOST_ID'
    private static readonly EdgeUrlEnvVar = 'PRAGMATIC_ADMIN_EDGE_URL'
    private static readonly BadEdgeUrl = 'PRAGMATIC_ADMIN_EDGE_URL must be the http(s) URL of the co-located edge\'s listener'
    private static readonly TempSuffix = '.tmp'
    private static readonly PublicKeyMode = 0o644
    private static readonly SignaturesFileName = PlatformHiveOrchestratorFactory.SignaturesFileName
    private static readonly TrustAdoptedPrefix = 'Platform signing key '
    private static readonly TrustAdoptedInfix = ' set as the trust root of hives: '
    private static readonly HiveIdSeparator = ', '
    /** The operator portal SPA is served from PRAGMATIC_ADMIN_PORTAL_DIR, by default `<compiled control plane>/../portal/dist`. */
    public static readonly PortalSegment = 'portal'
    private static readonly PortalDirEnvVar = 'PRAGMATIC_ADMIN_PORTAL_DIR'
    private static readonly PortalIndexFile = 'index.html'
    private static readonly PortalMissingWarning = '[control-plane] no operator portal bundle (index.html) in the portal folder; the console serves its API only: '
    private static readonly MasterKeyEnvVar = 'PRAGMATIC_ADMIN_MASTER_KEY_FILE'
    private static readonly OperatorEmailEnvVar = 'PRAGMATIC_ADMIN_OPERATOR_EMAIL'
    private static readonly OperatorPasswordEnvVar = 'PRAGMATIC_ADMIN_OPERATOR_PASSWORD'
    private static readonly InfraTargetLogPrefix = 'Infrastructure target: '
    private static readonly OperatorPasswordFileEnvVar = 'PRAGMATIC_ADMIN_OPERATOR_PASSWORD_FILE'
    private static readonly PasswordBothSetMessage = 'Set either PRAGMATIC_ADMIN_OPERATOR_PASSWORD or PRAGMATIC_ADMIN_OPERATOR_PASSWORD_FILE, not both'
    private static readonly PasswordFileUnreadableMessage = 'PRAGMATIC_ADMIN_OPERATOR_PASSWORD_FILE must name a readable file'
    private static readonly PasswordFileNotOneLineMessage = 'PRAGMATIC_ADMIN_OPERATOR_PASSWORD_FILE must hold one non-blank line (a password that can be typed)'
    private static readonly LineBreak = /[\r\n]/
    private static readonly Utf8 = 'utf8'
    private static readonly TrailingNewline = /\r?\n$/
    private static readonly SecureCookieEnvVar = 'PRAGMATIC_ADMIN_SECURE_COOKIE'
    private static readonly DefaultOperatorEmail = 'admin@control-plane.test'
    private static readonly TrustedProxyEnvVar = 'PRAGMATIC_ADMIN_TRUSTED_PROXY'
    private static readonly AllowedHostsEnvVar = 'PRAGMATIC_ADMIN_ALLOWED_HOSTS'
    private static readonly ListSeparator = ','
    /** Sentinel returned by ParseAgentChannelPort when the agent channel is not configured (or the port is invalid). */
    public static readonly AgentChannelDisabled = 0
    private static readonly AgentChannelPortEnvVar = 'PRAGMATIC_AGENT_CHANNEL_PORT'
    private static readonly AgentChannelUrlEnvVar = 'PRAGMATIC_AGENT_CHANNEL_URL'
    private static readonly HttpProtocols: ReadonlySet<string> = new Set(['http:', 'https:'])
    private static readonly AgentChannelUrlInvalidWarning = 'Ignoring invalid PRAGMATIC_AGENT_CHANNEL_URL (expected an absolute http(s) URL); hive install bundles are unavailable: '
    private static readonly BrokerRedirectDeferredWarning = '[control-plane] could not set the parent broker redirect for the enrolled hive of tenant; will retry on a later tick: '
    // How a pod in Docker Desktop's Kubernetes reaches this machine; override with PRAGMATIC_AGENT_CHANNEL_URL elsewhere.
    private static readonly DefaultAgentChannelUrlPrefix = 'http://host.docker.internal:'
    private static readonly RetiredTenantPlaneSettings: readonly string[] = [
        'PRAGMATIC_TENANT_ADMIN_PORT', 'PRAGMATIC_TENANT_ADMIN_BIND', 'PRAGMATIC_TENANT_ADMIN_BASE_DOMAIN',
        'PRAGMATIC_TENANT_ADMIN_EXTERNAL_SCHEME', 'PRAGMATIC_TENANT_ADMIN_EXTERNAL_PORT', 'PRAGMATIC_TENANT_ADMIN_SECRET_TTL_HOURS',
        'PRAGMATIC_TENANT_ADMIN_HEALTH_PROBE_MS', 'PRAGMATIC_TENANT_ADMIN_HEALTH_PROBE_TIMEOUT_MS', 'PRAGMATIC_DESKTOP_TENANT_PLANE_URL'
    ]
    private static readonly RetiredSettingPrefix = 'The co-hosted tenant plane is retired, so '
    private static readonly RetiredSettingSuffix = ' no longer does anything: remove it from the environment. Tenants sign in at the console that runs in their own hive (the in-hive console).'

    public static async Main(): Promise<void>
    {
        // The role is read first, so an unknown role, `edge` (it has its own entry) or the retired `all` fails before any
        // state is touched. The agent-channel port only names the edge's channel in hive bundles: the console never listens on it.
        ControlPlaneRoles.RequireConsole(ControlPlaneRoles.Of(process.env))
        ControlPlaneServer.RequireNoRetiredTenantPlaneSettings(process.env)
        // Read before any state is touched: the retired `local` refuses the start, naming its replacement.
        const infra = InfraTargetModes.Parse(process.env)
        const agentChannelPort = ControlPlaneServer.ParseAgentChannelPort(process.env[ControlPlaneServer.AgentChannelPortEnvVar])
        const here = dirname(fileURLToPath(import.meta.url))
        const dataRoot = ControlPlaneServer.DataRootOf(process.env, here)
        mkdirSync(dataRoot, { recursive: true })
        const opts = ControlPlaneServer.ReadOperatorOptions(process.env, dataRoot)
        // Read before anything is opened. A flawed option turns staff sign-in off (logged by setting name) instead of
        // stopping the console: break-glass must stay reachable exactly when the realm side is broken.
        const operatorOidc = ControlPlaneServer.OperatorOidcOf(process.env)
        // Approval email (Lane F2): read before anything is opened, so a part of the SMTP group (or a bad value) refuses the
        // start. Off (no SMTP settings) is one line; the Approvals badge and page stay the signal either way.
        const approvalMail = ControlPlaneServer.ApprovalMailOf(process.env)
        // Every record of the console lives in its own Postgres database (A5); only keys and public material stay on files.
        const database = await PlatformAdminDatabase.Open(process.env)
        await PlatformAdminImport.RequireImported(dataRoot, database)
        const sessions = new OperatorSessions(await database.SessionRepositories(), opts.secureCookie)
        const operator = await OperatorIdentity.Compose({ session: database.Session, masterKeyFile: opts.masterKeyFile, operatorEmail: opts.operatorEmail, initialPassword: opts.initialPassword, sessions: sessions.Store })
        const staffSignIn = await ControlPlaneServer.StaffSignInOf(operatorOidc, database, sessions, new AuditTrail(await database.Audit(), { MaxTargetLength: ControlPlaneHost.MaxAuditTargetLength }))
        // The console's automation bearer: a realm-issued service access token becomes an audited `agent:<id>` session.
        // Off unless the operator sign-in realm is configured (the realm that issues the coordinator's service account).
        const serviceBearerSettings = OperatorServiceBearerSettings.Of(process.env, operatorOidc)
        const serviceBearer = serviceBearerSettings === undefined ? undefined : new OperatorServiceBearer(serviceBearerSettings)
        // The automation gate (Lane C2) is always wired: it governs every service-principal request on a catalogued route
        // (run / refuse-and-point / queue / redeem) and is inert for human sessions. When no service bearer is configured no
        // service session can exist, so it simply never fires. Its policy + approval stores are this console's own database.
        // A queued approval carries its console link (<publicUrl>/?approval=<id>, when operator sign-in names the public URL)
        // and, with approval email on, mails the configured recipients after the 202 (best effort, never the request's fate).
        // The gate is built just below, after the directory and environment registry exist: it also reads a target object's
        // automation tags (object-tag ceilings, B-tag-2) through PlatformObjectTagSource, which those two back.
        const masterKey = MasterKeyFile.Load(opts.masterKeyFile)
        const signatures = await database.Signatures()
        // Secrets sealed under the master key: console keys, the dev CA, and the hosted clusters' credentials (C5.1), which the
        // hosted orchestrators read per call.
        const sealed = await SealedSecretStore.Open(await database.Map(PlatformAdminRegistry.SealedSecrets), masterKey)
        // Read before any listener starts: a set but unusable file stops the start.
        const sealingKey = PlatformSealingKey.Of(process.env)
        // `none` (no target) wires every container seam to a refusing stand-in (environments, IdP) and drives no hive; `hosted`
        // (registered clusters on our machines, pushed over the mesh) drives them by their own credential. Image digests are
        // read from registry references only, and tenants are records whose sign-in lives in their home hive.
        console.log(ControlPlaneServer.InfraTargetLogPrefix + infra)
        const hostRuntime = new NoTargetEnvironmentRuntime()
        const registry = new EnvironmentRegistry(await database.Map(PlatformAdminRegistry.Environments), hostRuntime)
        const digests: IImageDigest = new RegistryRefImageDigest()
        await registry.Load()
        await registry.Reconcile()
        const clients = new ClientRegistry(await database.Map(PlatformAdminRegistry.Clients))
        const directory = new PlatformDirectory(
            clients,
            new TenantRegistry(await database.Map(PlatformAdminRegistry.Tenants)),
            new HiveRegistry(await database.Map(PlatformAdminRegistry.Hives)),
            registry)
        await directory.Load()
        // The gate's object-tag source (B-tag-2): a tag-governed action's effective level is folded with its target
        // object's tags, read here (tenant/hive from the directory, environment from its registry). An untagged or unknown
        // object reads as production, so tags only ever lower autonomy below the code ceiling and never above it.
        const environmentTags = new EnvironmentTagStore(registry)
        const objectTags = new PlatformObjectTagSource(directory, environmentTags)
        const automation = new AutomationGate(
            await database.AutomationPolicies(),
            await database.Approvals(),
            undefined,
            { ...approvalMail.GateOptions(operatorOidc?.PublicUrl), TagSource: objectTags })
        // The ledger's entitlement statements (newest per client); opening re-projects them onto the client records.
        const entitlements = await SqlEntitlementSink.Open(database, new ClientProjection(clients))
        // The deployment registry the agent channel serves (through the edge) is built over the manifest signer, which needs
        // the platform key (the trust-root back-fill this runs is idempotent).
        // One key store for every signer: the signing-key file (if any) is read once, here.
        const keys = KeyStores.Of(dataRoot, process.env, ControlPlaneServer.SigningKeyRefOf(process.env))
        const signing = await ControlPlaneServer.PlatformSigningOf(process.env, dataRoot, directory, signatures, keys, digests)
        const allocator = new PortAllocator(ConsoleEnv.EnvPortFloor, new NetPortProbe())
        const bundle = new BundleBuilderAdapter()
        const seeder = new UserSeederAdapter(new UserSeeder())
        const proxy = new RefusingEnvironmentAdmin()
        const manifests = new ManifestRegistry(await database.Map(PlatformAdminRegistry.Manifests))
        const idpService = new IdpService(new IdpRegistry(await database.Map(PlatformAdminRegistry.Idps)), new NoTargetIdpDriver())
        const orchestrators = ControlPlaneServer.OrchestratorsOf(infra, dataRoot, digests, signatures, sealed)
        const placement = new EnvironmentPlacement(directory)
        // The platform never acts as an environment's Owner: no tunnel pool, no admin connection (an environment's accounts and
        // graphs are administered from its own hive's console), so an in-cluster environment has no reach from here.
        const service = new EnvironmentService(registry, allocator, new EnvironmentRuntimeResolver(hostRuntime, new InClusterEnvironmentRuntime(orchestrators, placement, directory, bundle, signing.PlatformSigner), directory, orchestrators), seeder, dataRoot, proxy, directory, idpService, conn => new IdpAdminClient(conn))
        const graphService = new GraphService(registry, proxy, service)
        const portalRoot = ControlPlaneServer.PortalRootOf(process.env, here)
        const audit = await database.Audit()
        const gating = new GatingRegistry(await database.Map(PlatformAdminRegistry.Gating))
        const selections = new SelectionRegistry(await database.Map(PlatformAdminRegistry.Selections))
        const observations = new HiveObservationRegistry(await database.Map(PlatformAdminRegistry.HiveObservations))
        const registrations = new RolloutRegistrationRegistry(await database.Map(PlatformAdminRegistry.RolloutRegistrations))
        const policies = new ReleasePolicyRegistry(await database.Map(PlatformAdminRegistry.ReleasePolicies))
        const ledger = new AdoptionLedgerRegistry(await database.Map(PlatformAdminRegistry.AdoptionLedger))
        const accountIndex = new TenantAccountIndex(await database.Map(PlatformAdminRegistry.TenantAccounts))
        const adverts = new ConsoleAdvertRegistry(await database.Map(PlatformAdminRegistry.ConsoleAdverts))
        const approvals = new ConsoleDomainApprovals(await database.Map(PlatformAdminRegistry.ConsoleDomainApprovals))
        await Promise.all([manifests.Load(), gating.Load(), selections.Load(), observations.Load(), registrations.Load(), policies.Load(), ledger.Load(), accountIndex.Load(), adverts.Load(), approvals.Load()])
        await accountIndex.BackfillFrom(directory)
        // The hive template library (templatized hives): the org's local template catalog and its configured sources,
        // both the console's own database tables. Always wired (no external config), so its routes are always mounted.
        const templateLibrary = new HiveTemplateLibrary(
            new HiveTemplateCatalog(await database.Map(PlatformAdminRegistry.HiveTemplates)),
            new TemplateSourceRegistry(await database.Map(PlatformAdminRegistry.TemplateSources)))
        await templateLibrary.Load()
        // Each pulling hive's signed intents (C3.4), signed under the platform signing key (the trust root hives adopted).
        const intentStore = new IntentStore(await database.Map(PlatformAdminRegistry.HiveIntents))
        await intentStore.Load()
        const intents = new IntentOutbox(intentStore)
        const intentSequences = await SqlIntentSequences.Open(database.Session)
        const intentPublisher = new IntentPublisher(intents, directory, await HiveChannel.SignerOf(keys, signing.PlatformSigner.KeyRef), intentSequences)
        const deployments = new PlatformDeploymentRegistry(manifests, gating, selections, registrations, directory, orchestrators, registry, placement, observations, ControlPlaneServer.ManifestSignerOf(signing.PlatformSigner.KeyRef, signing.ImageSigner, digests, signatures), policies, ledger, new RolloutIntents(intentPublisher, intents))
        // The release catalogue and its poll are operator-side: composed (and their settings validated) before any listener
        // starts, and never by the edge.
        // Release images are countersigned by their registry digest (never a local docker id), into the same signature store.
        const countersigner = new PlatformReleaseCountersigner(ControlPlaneServer.ImageSignerOf(keys, new RegistryRefImageDigest(), signatures), signing.PlatformSigner.KeyRef, signatures)
        // The repository root (src/ or dist/ sits directly under it): the shipped release-keys/ trust folder lives there.
        const releases = ControlPlaneServer.ReleasesOf(process.env, join(here, ConsoleEnv.ParentSegment), deployments, countersigner)
        const agentChannelUrlRaw = process.env[ControlPlaneServer.AgentChannelUrlEnvVar]
        const agentChannelUrl = ControlPlaneServer.AgentChannelUrl(agentChannelPort, agentChannelUrlRaw)
        const agentChannelUrlSet = agentChannelUrlRaw !== undefined && agentChannelUrlRaw !== ''
        if (agentChannelUrl === undefined && (agentChannelUrlSet || agentChannelPort !== ControlPlaneServer.AgentChannelDisabled))
        {
            console.warn(ControlPlaneServer.AgentChannelUrlInvalidWarning + String(agentChannelUrlRaw))
        }
        // One email-domain service for the operator routes, the control-plane tenant plane and the console adverts the agent
        // channel receives, over the shared adverts and approvals.
        const domainVerifier = new DomainTxtVerifier(new NodeTxtResolver())
        const emailDomains = new PlatformEmailDomains(directory, adverts, approvals, domainVerifier)
        // The customer API's records (one-time enrolment codes, hosted placements) and the per-client decisions it shares
        // with the operator side: one usage count and one lock, so an operator's create and a customer's are decided in turn.
        // A code issued by the admin image's host-code command (another process) is read row by row on a miss.
        const enrolmentCodes = new EnrolmentCodeRegistry(await database.Map(PlatformAdminRegistry.EnrolmentCodes),
            await SqlEnrolmentCodeLookup.Open(database.Session, PlatformAdminRegistry.EnrolmentCodes))
        const placementStore = new PlacementStore(await database.Map(PlatformAdminRegistry.Placements))
        const hostStore = new HostStore(await database.Map(PlatformAdminRegistry.Hosts))
        const placementQueue = new PlacementQueueStore(await database.Map(PlatformAdminRegistry.PlacementQueue))
        const issuerStore = new ServiceAccountIssuerStore(await database.Map(PlatformAdminRegistry.ServiceAccountIssuers))
        await Promise.all([enrolmentCodes.Load(), placementStore.Load(), hostStore.Load(), placementQueue.Load(), issuerStore.Load()])
        const codes = new EnrolmentCodeIssuer(enrolmentCodes)
        const hostedPlacements = new PlacementRegistry(placementStore)
        // A Hosted hive's issuer path is the label of the placement it enrolled from (the platform's own record, never the hive's say-so), for as long as the hive serves.
        const issuers = new ServiceAccountIssuers(issuerStore, new PlacementIssuerLabels(hostedPlacements, directory))
        // Hosts and hosted placements (C5.1): host agents enrol, report and pull their placements over the signed exchange; the
        // scheduler fills their queues with the release the platform offers each tenant.
        // The parent-IdP provisioning seam (federated-parent IdP): built once and shared by the customer API (connect-your-IdP,
        // T-B4), the control-plane host (signup/enrolment), and the broker-redirect updater below. Undefined when the seam is unconfigured.
        const parentIdp = ControlPlaneServer.ParentIdpOf(process.env)
        // Corrects a federated tenant's parent broker redirect to the hive that actually serves it, once that hive has enrolled
        // (padmin #32): the placed-hive serving-host listener, driving the configured parent. Undefined (no-op) when the seam is off.
        const brokerRedirect = parentIdp === undefined ? undefined : new BrokerRedirectUpdater(directory, sealed, parentIdp,
            (tenantId, error) => console.warn(ControlPlaneServer.BrokerRedirectDeferredWarning + tenantId, error instanceof Error ? error.name : error))
        const hostRegistry = new HostRegistry(hostStore)
        const hostChannel = new HostChannel({
            Hosts: hostRegistry, Placements: hostedPlacements, QueueStore: placementQueue, Codes: codes, Releases: new CatalogueOfferedReleases(deployments),
            Link: new PlacementHiveLink(hostedPlacements, directory, brokerRedirect), Credentials: sealed, SealingKey: sealingKey, Hives: directory,
        })
        const usage = new ClientUsage(directory, emailDomains, [codes, hostedPlacements])
        const clientLock = new ClientLock()
        // Who holds which hive names (C5.2): the customer API suggests and checks relayed labels against it.
        const hiveNames = new HiveNameBook(directory, hostedPlacements)
        // D1: the console registers each created tenant's commercial record in the clients ledger. Off (no link
        // configured) a created tenant is not registered, as before; a start warning says so.
        const ledgerSettings = LedgerSettings.Of(process.env)
        const ledgerTenants = ledgerSettings === undefined ? undefined : LedgerTenantClient.Of(ledgerSettings.BaseUrl, ledgerSettings.SecretFile)
        if (ledgerSettings === undefined)
        {
            console.warn(LedgerTenantClient.OffWarning)
        }
        const customerApi = new PlatformCustomerApiService({
            Statements: entitlements, Directory: directory, Domains: emailDomains, Usage: usage, Lock: clientLock, Codes: codes, Placements: hostedPlacements,
            Releases: deployments, Registrations: deployments, Reports: observations, Adverts: adverts, Intents: intentPublisher, Names: hiveNames,
            Activity: new AuditTrail(audit, { MaxTargetLength: ControlPlaneHost.MaxAuditTargetLength }), Ledger: ledgerTenants, ParentIdp: parentIdp,
        })
        // One tenant session layer for the Owner password reset (which ends the Owner's sessions), over the console's own session tables.
        const tenantSessions = new TenantSessions(await database.SessionRepositories(), opts.secureCookie)
        const principalSessions = new TenantPrincipalSessions(tenantSessions.Store)
        const provisioning = new TenantProvisioningService(idpService, directory, conn => new IdpAdminClient(conn), principalSessions, accountIndex, true)
        // Console keys are sealed under the master key; discovery reads them through one fingerprint-key source.
        const fingerprintKeys = new ConsoleFingerprintKeys(sealed)
        const discoveryBackend = new LocalDesktopDiscoveryBackend(accountIndex, directory,
            adverts, fingerprintKeys, approvals, registry)
        const discovery = new DesktopDiscoveryEndpoint(discoveryBackend, DesktopDiscoveryEndpoint.NewThrottle())
        const internalSettings = InternalSettings.Of(process.env)
        // The signed agent exchange (C3.3): enrolment by one-time code and signed reports, answered under the platform
        // signing key (the trust root every enrolled hive adopts).
        // Hive subdomains (C5.2): who holds which names, their DNS records and the ACME DNS-01 answers (the last two need the
        // zone's token; without it a start warning says hive DNS is off).
        const hiveDnsSettings = HiveDnsSettings.Of(process.env)
        const dnsApi = hiveDnsSettings === undefined ? undefined : new CloudflareDnsClient(hiveDnsSettings.TokenFile, hiveDnsSettings.ZoneId)
        if (hiveDnsSettings === undefined)
        {
            console.warn(HiveDnsSettings.OffWarning)
        }
        const hiveDns = hiveDnsSettings === undefined || dnsApi === undefined ? undefined : new HiveDnsPublisher(dnsApi, hiveDnsSettings.RelayAddress, directory, hostedPlacements)
        const dnsChallenges = dnsApi === undefined ? undefined : new DnsChallenges(dnsApi, directory)
        // The capability reconcile loop (north-star phase 1b): the generalised periodic driver over the capability
        // reconciler registry. The hive-DNS publisher is folded in as the Ingress reconciler, so the loop (not the
        // publisher's own timer) runs its periodic pass; the publisher's fast on-change path stays wired through the
        // hive channel below. Future kinds (persistence, identity) join by registering here — one driver, no per-
        // capability timers. The registry is held even when empty (no DNS configured) for the operations surface; the
        // loop is only started when something is registered.
        const capabilityReconcilers = new CapabilityReconcilerRegistry(hiveDns === undefined ? [] : [new IngressDnsReconciler(hiveDns)])
        const capabilityReconcileLoop = new CapabilityReconcileLoop(capabilityReconcilers)
        const exchange = internalSettings === undefined ? undefined : await HiveChannel.Compose({
            Session: database.Session, Hives: directory, Intents: intents, Sequences: intentSequences, Codes: codes, Observations: observations, Keys: keys, KeyRef: signing.PlatformSigner.KeyRef, ChannelUrl: agentChannelUrl,
            Hosts: hostChannel, Issuers: issuers, Names: hiveNames, ...(hiveDns === undefined ? {} : { Dns: hiveDns }), ...(dnsChallenges === undefined ? {} : { Challenges: dnsChallenges }), RegistryGrants: true, ParentLinks: new PlatformParentLinks(directory, sealed),
            Adverts: new ConsoleAdvertReceiver(directory, adverts, undefined, undefined, emailDomains),
            // The tenant IdP-target handover (read-target fix B): a serving hive hands its tenant's IdP admin token + CA
            // sealed to the platform key; it lands in the sealed store for read-target to read. The platform's sealing key
            // also goes in the hive enrolment answer so a Hosted hive can seal. Absent when no sealing key is configured.
            ...(sealingKey === undefined ? {} : { SealingKey: sealingKey }), IdpTargets: sealed, ServingLabels: new PlacementIssuerLabels(hostedPlacements, directory),
        })
        // The frontdoor control-plane self-upgrade action (Option A, in-process half): composed over the GHCR read
        // credential + the platform signing key. Undefined when no release credential is configured (its routes are
        // then absent, exactly as the release-refresh route is). Gated off: nothing pulls or acts on the signed intent
        // until a host executor is enrolled. Composed before the internal listener so it can hand the executor its link.
        const controlPlane = await ControlPlaneServer.ControlPlaneUpgradesOf(process.env, database, keys, signing.PlatformSigner.KeyRef)
        // The governed read of the co-located edge's relay flight recorder: a client over the same shared internal-API
        // secret (the default link bearer). Undefined when no edge URL is configured (its routes are then absent).
        const edgeRelayDiagnostics = ControlPlaneServer.EdgeRelayDiagnosticsOf(process.env, internalSettings)
        const internalStart = internalSettings === undefined ? undefined
            : new InternalHost(internalSettings, {
                Discovery: discoveryBackend, Sink: entitlements, Customer: customerApi, Exchange: exchange, Issuers: issuers, ...(exchange === undefined ? {} : { Tunnels: new TunnelAdmission(exchange, hiveNames) }), Registry: new RegistryAuthorizer(directory, deployments, observations),
                Verifier: internalSettings.Central === undefined ? undefined : CentralLoginVerifiers.Create(internalSettings.Central),
                ...(controlPlane === undefined ? {} : { ControlPlaneExecutor: controlPlane, Hosts: hostRegistry }),
            })
        // Daily DNS re-check of verified domains (after approvals.Load; its interval timer is unref'd, so no shutdown hook).
        new DomainVerificationRechecker(approvals, domainVerifier).Start()
        // Read-back of a disposable tenant's IdP admin target+credential: the serving label (placement) + the hive-IdP DNS
        // zone give the external host, and the sealed store gives the admin token + CA that the serving hive handed over
        // (no cluster-admin kube call over the hive mesh). Zone read directly (with the production default) so it works
        // whether or not the parent-IdP seam is configured.
        const tenantRealmTargets = new TenantIdpTargetReader(
            sealed,
            new PlacementIssuerLabels(hostedPlacements, directory),
            process.env[ParentIdpSettings.HiveIdpZoneEnvVar] ?? ParentIdpSettings.DefaultHiveIdpZone,
        )
        const host = new ControlPlaneHost({
            Service: service, Graphs: graphService, PortalRoot: portalRoot, Operator: operator, Sessions: sessions,
            Directory: directory, Deployments: deployments, Provisioning: provisioning, Observations: observations,
            TrustedProxy: opts.trustedProxy, AllowedHosts: opts.allowedHosts, Audit: audit, Idp: idpService,
            Discovery: discovery,
            Adverts: adverts, Approvals: approvals, EmailDomains: emailDomains, Releases: releases?.Refresher,
            OperatorSignIn: staffSignIn?.SignIn, StaffOperators: staffSignIn?.Directory,
            ServiceBearer: serviceBearer, Automation: automation,
            Entitlements: new OperatorEntitlementGate(entitlements, entitlements, usage, clientLock),
            Placements: hostedPlacements,
            Hosts: new HostRoutes(hostRegistry, hostedPlacements, codes),
            Intents: new OperatorIntentRoutes(intentPublisher, intents, deployments), Registry: new RegistryOperatorRoutes(directory),
            Ledger: ledgerTenants,
            ParentIdp: parentIdp,
            // The per-call parent target (a throwaway parent supplied with one governed request, temporary+teardown tenants only).
            ParentTargets: ParentIdpTargets.FromEnvironment(process.env),
            TenantRealms: TenantRealmTargets.FromEnvironment(process.env),
            TenantRealmTargets: tenantRealmTargets,
            Credentials: sealed,
            EnvironmentTags: environmentTags,
            ControlPlane: controlPlane,
            EdgeRelayDiagnostics: edgeRelayDiagnostics,
            Templates: templateLibrary,
            Capabilities: capabilityReconcileLoop,
        })
        const port = ControlPlaneServer.ResolvePort(process.env[ControlPlaneServer.PortEnvVar])
        // The channel URL derived above points hive bundles at the edge; the console answers the edge over the internal API.
        await new ControlPlaneStart().Run(new ComposedListeners({ host, port, bind: ControlPlaneServer.AdminBindOf(process.env) }, internalStart))
        // The poll's timer is unref'd, so it never holds the process open; it is also stopped on shutdown, beside the tunnels.
        if (releases?.Poll !== undefined)
        {
            releases.Poll.Start()
            ControlPlaneServer.StopOnShutdown(releases.Poll)
        }
        // The hive-DNS periodic pass runs through the capability reconcile loop now; the publisher is no longer
        // self-driven (its `Start()` is not called), but its on-change `Changed()` path stays live via the hive
        // channel, and `Stop()` is still called on exit to cancel any pending on-change reconcile.
        if (capabilityReconcilers.All().length > 0)
        {
            capabilityReconcileLoop.Start()
        }
        dnsChallenges?.Start()
        process.once(ControlPlaneServer.ExitEvent, () =>
        {
            capabilityReconcileLoop.Stop()
            hiveDns?.Stop()
            dnsChallenges?.Stop()
        })
        // The placement scheduler (composed with the exchange when hosts are on); its timer is unref'd too.
        const scheduler = hostChannel.Scheduler
        if (scheduler !== undefined)
        {
            scheduler.Start()
            process.once(ControlPlaneServer.ExitEvent, () => scheduler.Stop())
        }
    }

    /**
     * Operator sign-in through the operators' realm, when its option is set: the relying party (flow state in the
     * console's database, the realm's CA bundle when given) and the operator directory it records staff operators in.
     * Undefined when the option is off: only the break-glass password signs operators in.
     */
    public static async StaffSignInOf(settings: OperatorOidcSettings | undefined, database: PlatformAdminDatabase, sessions: OperatorSessions, audit: AuditTrail): Promise<StaffSignIn | undefined>
    {
        if (settings === undefined)
        {
            return undefined
        }
        const directory = new OperatorDirectory(await database.Map(PlatformAdminRegistry.OperatorDirectory))
        const rp = new OidcRelyingParty(await database.FlowStates(), settings.CaBundleFile === undefined ? {} : { CaBundleFile: settings.CaBundleFile })
        return new StaffSignIn(new OperatorOidcSignIn(settings, rp, directory, sessions, audit), directory)
    }

    /**
     * The approval email option (the SMTP settings group), read at the start before anything is opened: logs its one
     * startup line (off, or on with the relay and the recipient count; never the password, user or addresses). A part
     * of the group, or a malformed value, throws ApprovalMailSettingsError and refuses the start.
     */
    public static ApprovalMailOf(env: NodeJS.ProcessEnv, log: (line: string) => void = console.log): PlatformAdminApprovalMail
    {
        const mail = PlatformAdminApprovalMail.Of(env)
        log(mail.StartupLine)
        return mail
    }

    /** The operator sign-in option, or undefined when it is off or flawed (a flaw is logged by setting name, never a value). */
    public static OperatorOidcOf(env: NodeJS.ProcessEnv): OperatorOidcSettings | undefined
    {
        try
        {
            return OperatorOidcSettings.Of(env)
        }
        catch (err)
        {
            if (!(err instanceof OperatorOidcSettingsError))
            {
                throw err
            }
            console.error(ControlPlaneServer.StaffSignInOffPrefix + err.message)
            return undefined
        }
    }

    /**
     * Stops the release poll when the process ends. The SIGINT/SIGTERM handlers CloseOnShutdown installs exit the process,
     * which runs this 'exit' hook too.
     */
    public static StopOnShutdown(poll: ReleasePoll): void
    {
        process.once(ControlPlaneServer.ExitEvent, () => poll.Stop())
    }

    /** The hive drivers for the infra mode: none drives nothing, hosted drives registered clusters (by their own credential, or by
     *  context for legacy records). */
    public static OrchestratorsOf(infra: InfraTargetMode, dataRoot: string, digests: IImageDigest, signatures: ISignatureStore, credentials?: IClusterCredentialSource): HiveOrchestratorFactory
    {
        if (infra === InfraTargetMode.Hosted)
        {
            return new HostedHiveOrchestratorFactory(undefined, dataRoot, digests, signatures, credentials)
        }
        return new NoInfraTargetOrchestrators()
    }

    /**
     * The release catalogue (POST /api/releases/refresh) and its periodic poll, for roles that serve operators only: the edge
     * never reads the release settings. Undefined there, and when no credential file is configured.
     */
    public static ReleasesOf(env: NodeJS.ProcessEnv, repoRoot: string, deployments: PlatformDeploymentRegistry, countersigner?: IReleaseCountersigner): IReleaseServices | undefined
    {
        return ReleaseCatalogConfig.Compose(env, repoRoot, deployments, undefined, countersigner)
    }

    /**
     * The governed edge-relay-diagnostics reader: a client to the co-located edge's one HTTP listener (loopback),
     * authenticated with the same shared internal-API secret the edge uses toward the console (the default link bearer,
     * from the internal settings). Undefined when no edge URL is configured, or the internal listener is off (no
     * credential) — the edge-relay-diagnostics routes are then absent. A non-URL value refuses the start, naming the setting.
     */
    public static EdgeRelayDiagnosticsOf(env: NodeJS.ProcessEnv, internalSettings: InternalSettings | undefined): EdgeRelayDiagnosticsClient | undefined
    {
        const raw = env[ControlPlaneServer.EdgeUrlEnvVar]?.trim()
        if (raw === undefined || raw.length === 0 || internalSettings === undefined)
        {
            return undefined
        }
        let url: URL
        try
        {
            url = new URL(raw)
        }
        catch
        {
            throw new Error(ControlPlaneServer.BadEdgeUrl)
        }
        if (url.protocol !== 'http:' && url.protocol !== 'https:')
        {
            throw new Error(ControlPlaneServer.BadEdgeUrl)
        }
        return new EdgeRelayDiagnosticsClient(raw, internalSettings.InternalCredential())
    }

    /**
     * The frontdoor control-plane self-upgrade action (Option A, in-process half): the signed-intent store over the
     * console database, the signer under the platform signing key, and the GHCR digest resolver (read credential).
     * Undefined when no release credential is configured — the action's routes are then absent, exactly as the
     * release-refresh route is. The running version of platform-admin is this image's own descriptor version.
     */
    public static async ControlPlaneUpgradesOf(env: NodeJS.ProcessEnv, database: PlatformAdminDatabase, keys: IKeyStore, signingKeyRef: string): Promise<ControlPlaneUpgrades | undefined>
    {
        const digests = ReleaseCatalogConfig.GhcrDigestsOf(env)
        const hostId = env[ControlPlaneServer.ControlPlaneHostIdEnvVar]?.trim()
        if (digests === undefined || hostId === undefined || hostId.length === 0)
        {
            // Gated off until both the registry read credential and the host executor's id are configured: with no
            // executor to address and verify the order, the action's routes stay absent (as the release-refresh route is).
            return undefined
        }
        const store = new ControlPlaneIntentStore(await database.Map(PlatformAdminRegistry.ControlPlaneIntents))
        await store.Load()
        const signingPem = await keys.PrivateKey(signingKeyRef)
        // The frontdoor components share the frontdoor executor's audience; host-agent, rolled by the hive executor on
        // another machine, is signed for its own audience when a hive host id is configured (and sits pending, inert,
        // until that hive executor is enrolled). One signing key underlies both — only the audience differs.
        const frontdoor = ControlPlaneIntentSigner.FromPrivatePem(signingPem, hostId)
        const hiveHostId = env[ControlPlaneServer.ControlPlaneHiveHostIdEnvVar]?.trim()
        const overrides = new Map<string, ControlPlaneIntentSigner>()
        if (hiveHostId !== undefined && hiveHostId.length > 0)
        {
            overrides.set(ControlPlaneUpgrades.HostAgentComponent, ControlPlaneIntentSigner.FromPrivatePem(signingPem, hiveHostId))
        }
        // host-agent is rolled by the hive executor and must carry the hive audience; without the hive host id its
        // override is absent, so minting an order for it is refused (AudienceUnconfigured) rather than signed for the
        // frontdoor audience the hive executor would reject — the quiet-failure guard behind the #25/#26 re-mint.
        const signers = new ControlPlaneSigners(frontdoor, overrides, new Set([ControlPlaneUpgrades.HostAgentComponent]))
        const running = new RunningComponentVersions(new Map([[ControlPlaneUpgrades.PlatformAdminComponent, PlatformAdminComponent.Version]]))
        return new ControlPlaneUpgrades({ Store: store, Signers: signers, Digests: digests, RunningVersions: running })
    }

    /** Derives the operator bootstrap settings and cookie policy from the environment (reads the password file, if one is named). */
    public static ReadOperatorOptions(env: NodeJS.ProcessEnv, dataRoot: string): { masterKeyFile: string; operatorEmail: string; initialPassword?: string; secureCookie: boolean; trustedProxy: boolean; allowedHosts: readonly string[] }
    {
        const password = ControlPlaneServer.InitialPasswordOf(env)
        const secure = env[ControlPlaneServer.SecureCookieEnvVar]
        const proxied = env[ControlPlaneServer.TrustedProxyEnvVar]
        return {
            masterKeyFile: env[ControlPlaneServer.MasterKeyEnvVar] ?? join(dataRoot, ConsoleEnv.MasterKeyFileName),
            operatorEmail: env[ControlPlaneServer.OperatorEmailEnvVar] ?? ControlPlaneServer.DefaultOperatorEmail,
            initialPassword: password === undefined || password === '' ? undefined : password,
            secureCookie: ConsoleEnv.ReadsTrue(secure),
            trustedProxy: ConsoleEnv.ReadsTrue(proxied),
            allowedHosts: ControlPlaneServer.ParseHostList(env[ControlPlaneServer.AllowedHostsEnvVar]),
        }
    }

    /**
     * The first-start operator password: PRAGMATIC_ADMIN_OPERATOR_PASSWORD_FILE (one trailing newline stripped) or the
     * PRAGMATIC_ADMIN_OPERATOR_PASSWORD value, never both. Errors name the settings only, never a value or a path.
     */
    private static InitialPasswordOf(env: NodeJS.ProcessEnv): string | undefined
    {
        const value = env[ControlPlaneServer.OperatorPasswordEnvVar]
        const file = env[ControlPlaneServer.OperatorPasswordFileEnvVar]?.trim() ?? ''
        if (file === '')
        {
            return value
        }
        if (value !== undefined && value !== '')
        {
            throw new Error(ControlPlaneServer.PasswordBothSetMessage)
        }
        let content: string
        try
        {
            content = readFileSync(file, ControlPlaneServer.Utf8)
        }
        catch
        {
            throw new Error(ControlPlaneServer.PasswordFileUnreadableMessage)
        }
        const password = content.replace(ControlPlaneServer.TrailingNewline, '')
        // A blank or multi-line seed could never be typed at the sign-in form: refuse it at start, not at first sign-in.
        if (password.trim() === '' || ControlPlaneServer.LineBreak.test(password))
        {
            throw new Error(ControlPlaneServer.PasswordFileNotOneLineMessage)
        }
        return password
    }

    /**
     * The parent-IdP provisioning seam (federated-parent IdP): a provisioner reaching the parent's mesh-only `/_admin` over
     * a CA-pinned, bearer-authenticated `IdpAdminClient` to ensure org parent realms and register broker clients. Undefined
     * when the seam is unconfigured, so provisioning touches the parent IdP not at all and behaves exactly as before. A
     * partial configuration refuses the start.
     */
    private static ParentIdpOf(env: NodeJS.ProcessEnv): IParentIdpProvisioner | undefined
    {
        const settings = ParentIdpSettings.Of(env)
        if (settings === undefined)
        {
            return undefined
        }
        const adminToken = readFileSync(settings.AdminTokenFile, ControlPlaneServer.Utf8).replace(ControlPlaneServer.TrailingNewline, '')
        const ca = readFileSync(settings.CaFile)
        const client = new IdpAdminClient({ baseUrl: settings.AdminUrl, adminToken, ca })
        return new ParentIdpProvisioner(client, settings.HiveIdpZone, settings.PublicIssuerBase, settings.OperatorGroup, settings.TenantGroupPrefix, settings.GroupsClaim)
    }

    /** Pure: splits a comma-separated host list, trimming blanks and dropping empties. */
    public static ParseHostList(raw: string | undefined): string[]
    {
        return (raw ?? '').split(ControlPlaneServer.ListSeparator).map(h => h.trim()).filter(h => h.length > 0)
    }

    /** PRAGMATIC_ADMIN_BIND: the operator listener's address. Blank or unset = loopback (the laptop's default). */
    public static AdminBindOf(env: NodeJS.ProcessEnv): string
    {
        const raw = env[ControlPlaneServer.AdminBindEnvVar]?.trim() ?? ''
        if (raw === '')
        {
            return ControlPlaneServer.DefaultAdminBind
        }
        if (isIP(raw) === 0 && raw !== ControlPlaneServer.LocalhostName)
        {
            throw new Error(ControlPlaneServer.BadAdminBindPrefix + raw)
        }
        return raw
    }

    /**
     * The operator portal bundle folder: PRAGMATIC_ADMIN_PORTAL_DIR (resolved) when set, else the shipped
     * `<compiled control plane>/../portal/dist`. A folder without an index.html is reported once: the console then serves
     * its API only.
     */
    public static PortalRootOf(env: NodeJS.ProcessEnv, here: string): string
    {
        const C = ControlPlaneServer
        const raw = env[C.PortalDirEnvVar]?.trim() ?? ''
        const root = raw !== '' ? resolve(raw) : join(here, ConsoleEnv.ParentSegment, C.PortalSegment, ConsoleEnv.DistSegment)
        if (!existsSync(join(root, C.PortalIndexFile)))
        {
            console.warn(C.PortalMissingWarning + root)
        }
        return root
    }

    /** Pure: the state folder; PRAGMATIC_ADMIN_DATA_ROOT (resolved) when set, so a test stack never shares the developer's `data` folder beside the server. */
    public static DataRootOf(env: NodeJS.ProcessEnv, here: string): string
    {
        const raw = env[ControlPlaneServer.DataRootEnvVar]
        return raw !== undefined && raw !== '' ? resolve(raw) : join(here, ControlPlaneServer.DataDir)
    }

    /** Pure: the agent-channel port, or AgentChannelDisabled when unset, blank, or not an integer in 1..65535. */
    public static ParseAgentChannelPort(raw: string | undefined): number
    {
        const port = Number(raw)
        if (raw === undefined || raw === '' || !Number.isInteger(port) || port < 1 || port > ControlPlaneServer.MaxPort)
        {
            return ControlPlaneServer.AgentChannelDisabled
        }
        return port
    }

    /**
     * Pure: the pod-visible agent-channel URL hive bootstraps point at; undefined while the channel is disabled or when the
     * override is not an absolute http(s) URL (hive pages then say the channel is not configured, rather than handing
     * clients a bundle whose agent cannot dial).
     */
    public static AgentChannelUrl(port: number, raw: string | undefined): string | undefined
    {
        // A set override names where hives dial in, whether or not this process serves the channel itself (the edge does).
        if (raw !== undefined && raw !== '')
        {
            return ControlPlaneServer.IsHttpUrl(raw) ? raw : undefined
        }
        if (port === ControlPlaneServer.AgentChannelDisabled)
        {
            return undefined
        }
        return ControlPlaneServer.DefaultAgentChannelUrlPrefix + String(port)
    }

    private static IsHttpUrl(raw: string): boolean
    {
        try
        {
            return ControlPlaneServer.HttpProtocols.has(new URL(raw).protocol)
        }
        catch
        {
            return false
        }
    }

    /**
     * Refuses the start when a setting of the retired co-hosted tenant plane is still set: a silent ignore would leave an
     * operator believing the plane is up. The message names the variable and points at the in-hive console.
     */
    public static RequireNoRetiredTenantPlaneSettings(env: NodeJS.ProcessEnv): void
    {
        const C = ControlPlaneServer
        for (const name of C.RetiredTenantPlaneSettings)
        {
            const value = env[name]
            if (value !== undefined && value !== '')
            {
                throw new Error(C.RetiredSettingPrefix + name + C.RetiredSettingSuffix)
            }
        }
    }


    /** The platform signing key ref: the operator's own (PRAGMATIC_ADMIN_SIGNING_KEY_REF, trimmed) or the generated platform key. */
    public static SigningKeyRefOf(env: NodeJS.ProcessEnv): string
    {
        const ref = env[ControlPlaneServer.SigningKeyRefEnvVar]
        return typeof ref === 'string' && ref.trim() !== '' ? ref.trim() : PlatformSigningKey.DefaultRef
    }

    /**
     * The platform signing key, ready to use: generated on first start unless an operator named their own (which must
     * then be in the key store - checked here, so a typo fails the start instead of every later deploy). It becomes the
     * trust root of every hive that has none; that back-fill is permanent, so hives keep the key they were given even if
     * the operator later names another one. Returns one shared image signer and the platform signer built over it.
     */
    public static async PlatformSigningOf(env: NodeJS.ProcessEnv, dataRoot: string, directory: PlatformDirectory, signatures: ISignatureStore,
        keys: IKeyStore = KeyStores.Of(dataRoot, env, ControlPlaneServer.SigningKeyRefOf(env)), digests: IImageDigest = new RegistryRefImageDigest()): Promise<{ ImageSigner: IImageSigner; PlatformSigner: PlatformImageSigner }>
    {
        const C = ControlPlaneServer
        const keysDir = join(dataRoot, C.KeysDirName)
        const ref = C.SigningKeyRefOf(env)
        if (keys instanceof PinnedKeyStore)
        {
            // The private key stays in memory; only its public half goes to disk, where every verifier reads it.
            await C.WritePublicKey(keysDir, ref, keys.PublicPem)
        }
        else if (ref === PlatformSigningKey.DefaultRef)
        {
            await PlatformSigningKey.Ensure(keysDir, ref)
        }
        else
        {
            PlatformSigningKey.Require(keysDir, ref)
        }
        const adopted = await directory.UseDefaultTrustRoot(ref)
        if (adopted.length > 0)
        {
            console.log(C.TrustAdoptedPrefix + ref + C.TrustAdoptedInfix + adopted.join(C.HiveIdSeparator))
        }
        const imageSigner = C.ImageSignerOf(keys, digests, signatures)
        return { ImageSigner: imageSigner, PlatformSigner: new PlatformImageSigner(imageSigner, ref) }
    }

    /** Writes `<ref>.pub` atomically (temp file + rename), replacing a stale one. Public material only. */
    private static async WritePublicKey(keysDir: string, ref: string, publicPem: string): Promise<void>
    {
        const C = ControlPlaneServer
        await mkdir(keysDir, { recursive: true })
        const path = join(keysDir, ref + FileKeyStore.PublicSuffix)
        const temp = path + C.TempSuffix
        await writeFile(temp, publicPem, { mode: C.PublicKeyMode })
        await rename(temp, path)
    }

    /** The registry manifest signer: publishes are signed with the platform signing key `ref`, through the shared image signer,
     *  into `signatures` (the console's Postgres store). */
    public static ManifestSignerOf(ref: string, signer: IImageSigner, digests: IImageDigest, signatures: ISignatureStore): IManifestSigner
    {
        return new ManifestSigner(digests, signer, signatures, ref)
    }

    /** Signs images into the same signature store the hive orchestrators verify against, with keys from the key store. */
    public static ImageSignerOf(keys: IKeyStore, digests: IImageDigest, signatures: ISignatureStore): ImageSigner
    {
        return new ImageSigner(digests, signatures, keys)
    }

    /** The data root's signature file: development tools and tests that keep no database. */
    public static FileSignaturesOf(dataRoot: string): FileSignatureStore
    {
        return new FileSignatureStore(join(dataRoot, ControlPlaneServer.SignaturesFileName))
    }

    private static ResolvePort(raw: string | undefined): number
    {
        if (raw === undefined || raw === '')
        {
            return ControlPlaneServer.DefaultPort
        }
        const port = Number(raw)
        if (!Number.isInteger(port) || port < 1 || port > ControlPlaneServer.MaxPort)
        {
            throw new Error(ControlPlaneServer.BadPortPrefix + raw)
        }
        return port
    }

    /** True when this module is the process entry point (not when imported by tests). */
    public static IsEntryPoint(): boolean
    {
        return process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]
    }
}

if (ControlPlaneServer.IsEntryPoint())
{
    await ControlPlaneServer.Main()
}
