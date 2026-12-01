import { HiveNameBook } from './hive-names/hive-names.js'
import { TunnelAdmission } from './hive-names/tunnel-admission.js'
import { CloudflareDnsClient } from './dns/cloudflare-dns-client.js'
import { HiveDnsPublisher } from './dns/hive-dns-publisher.js'
import { HiveDnsSettings } from './dns/hive-dns-settings.js'
import { DnsChallenges } from './dns/dns-challenge-handler.js'
import { RegistryAuthorizer } from './registry/registry-authorizer.js'
import { RegistryOperatorRoutes } from './registry/registry-operator-routes.js'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { isIP } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { AuditRegistry, TenantIdpMode, TenantAccountIndex, UserSeeder, AdminProxy, WsAdminConnector, type IEnvironmentService, HiveOrchestratorFactory, ClusterTunnelPool, EnvironmentEndpoints, ManifestRegistry, AdoptionLedgerRegistry, ConsoleFingerprintKeys, type ITenantEmailDomains, EnvironmentPlacement, BundleBuilderAdapter, UserSeederAdapter, DockerEnvironmentRuntime, EnvironmentRuntimeResolver, InClusterEnvironmentRuntime, EnvironmentRegistry, InClusterRegistry, K8sManifestBuilder, EnvironmentService, GraphService, NetPortProbe, PortAllocator, type IIdpService, IdpAdminClient, TenantSessions, TenantPrincipalSessions, TenantAdminClientRegistry, MasterKeyFile, TenantAdminEnv, TenantHostResolver, TenantGraphAccess, TenantPlaneComposer, type TenantPlaneParts, TenantConsoleHost, TenantHealthMonitor, type IEnvStatusReconciler, type IHiveLister, HiveHealthProducer, type TenantPlane, type ITenantDirectory, type IRolloutClient } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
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
import { NoTargetEnvironmentRuntime, NoTargetHiveOrchestratorFactory, NoTargetIdpDriver } from './no-infra-target.js'
import { HostedHiveOrchestratorFactory } from './hosted-hive-orchestrator-factory.js'
import { HostedKubeconfig } from './hosted-kubeconfig.js'
import { PrivateKubeconfig, type IClusterCredentialSource } from './hosted-cluster-kubectl.js'
import { HostChannel } from './hosts/host-channel.js'
import { HostStore } from './hosts/host-record.js'
import { ServiceAccountIssuers, ServiceAccountIssuerStore } from './hive-identity/service-account-issuers.js'
import { PlacementIssuerLabels } from './hive-identity/placement-issuer-labels.js'
import { HostRegistry } from './hosts/host-registry.js'
import { HostRoutes } from './hosts/host-routes.js'
import { PlatformSealingKey } from './hosts/platform-sealing-key.js'
import { CatalogueOfferedReleases } from './placement/offered-releases.js'
import { PlacementHiveLink } from './placement/placement-hive-link.js'
import { PlacementQueueStore } from './placement/placement-queue.js'
import { DevPlatformImages, PlatformImages, ReleasePlatformImages, type IPlatformImages } from './platform-images.js'
import { fileURLToPath } from 'node:url'
import { DockerEnv } from './environments/seed/docker.js'
import { ControlPlaneHost } from './control-plane-host.js'
import { PlatformHiveOrchestratorFactory } from './platform-hive-orchestrator-factory.js'
import { constants as osConstants } from 'node:os'
import { NodeProcessSpawner, SystemInstallClock } from '@pragmatic-tech-ai/pragmatic-kube'
import { GatingRegistry } from './gating-record.js'
import { SelectionRegistry } from './selection-record.js'
import { LocalAgentChannelBackend } from './local-agent-channel-backend.js'
import { HiveObservationRegistry } from './hive-observation-record.js'
import { HiveAgentInstaller } from './hive-agent-installer.js'
import { HiveAgentUninstaller } from './hive-agent-uninstaller.js'
import { ConsoleAdvertRegistry } from './console-advert-registry.js'
import { ConsoleAdvertReceiver } from './console-advert-receiver.js'
import { ConsoleOwnerResets } from './console-owner-resets.js'
import { ConsoleDomainApprovals } from './console-domain-approvals.js'
import { PlatformEmailDomains } from './platform-email-domains.js'
import { DomainVerificationRechecker } from './domain-verification-rechecker.js'
import { DomainTxtVerifier, NodeTxtResolver } from './txt-resolver.js'
import { DevCertificateAuthority } from './dev-certificate-authority.js'
import { InHiveIdpAdmin } from './in-hive-idp-admin.js'
import { TenantAdminBootstrap } from './tenant-admin-bootstrap.js'
import { PlatformConsoleImageApproval, TenantConsoleInstaller } from './tenant-console-installer.js'
import { RolloutRegistrationRegistry } from './rollout-registration-record.js'
import { ReleasePolicyRegistry } from './release-policy-record.js'
import { PlatformDeploymentRegistry } from './platform-deployment-registry.js'
import { DockerEnvAdapter } from './docker-env-port.js'
import { ClientRegistry } from './client-registry.js'
import { HiveRegistry } from './hive-registry.js'
import { PlatformDirectory } from './platform-directory.js'
import { TenantRegistry } from './tenant-registry.js'
import { UiDeployActuator } from './ui-deploy-actuator.js'
import { OciRegistryClient, ReleaseApp, UiArtifactSigner, FileKeyStore, type IKeyStore, type IImageSigner, type IImageDigest, ImageSigner, type ISignatureStore } from '@pragmatic-tech-ai/pragmatic-release-toolkit'
import { KeyStores } from './key-stores.js'
import { PinnedKeyStore } from './pinned-key-store.js'
import { ManifestSigner, type IManifestSigner } from './manifest-signer.js'
import { PlatformImageSigner, PlatformSigningKey } from './platform-signing-key.js'
import { DockerImageDigest, RegistryRefImageDigest } from './image-digest.js'
import { FileSignatureStore } from './signature-store.js'
import { PlatformAdminDatabase, PlatformAdminRegistry } from './platform-admin-database.js'
import { OperatorSessions } from './operator-sessions.js'
import { OperatorOidcSettings, OperatorOidcSettingsError } from './operator-sign-in/operator-oidc-settings.js'
import { OperatorOidcSignIn } from './operator-sign-in/operator-oidc-sign-in.js'
import { OperatorDirectory } from './operator-sign-in/operator-directory.js'
import { PlatformAdminImport } from './platform-admin-import.js'
import { OperatorIdentity } from './operator-identity.js'
import { ExecFileDockerExec, IdpContainerEnv } from './idp-container-env.js'
import { IdpRegistry } from './idp-registry.js'
import { DockerIdpDriver } from './docker-idp-driver.js'
import { IdpService } from './idp-service.js'
import { TenantProvisioningService } from './tenant-provisioning-service.js'
import { AuditTrail, OidcRelyingParty, type IAuditRepository } from '@pragmatic-tech-ai/pragmatic-app-host'
import { InProcessRolloutClient } from './tenant-api/in-process-rollout-client.js'
import { ControlPlaneRoles, ControlPlaneStart, type IControlPlaneListenerStarts } from './control-plane-role.js'
import { ReleaseCatalogConfig, type IReleaseServices } from './release/release-catalog-config.js'
import { ConsoleReleaseDescriptors } from './console-release-descriptors.js'
import { PlatformReleaseCountersigner, type IReleaseCountersigner } from './release/release-countersigner.js'
import type { ReleasePoll } from './release/release-poll.js'

/** The composed tenant listener, its port/bind already validated (so a bad tenant port fails before any socket binds). */
interface ITenantPlaneStart
{
    host: TenantConsoleHost
    port: number
    bind: string
    scheme: string
    baseDomain: string
}

/** The operator side of the composed console. */
interface IOperatorSideStart
{
    host: ControlPlaneHost
    port: number
    bind: string
    tenant: ITenantPlaneStart | undefined
}

/** What ControlPlaneServer.Main composed for each listener, started in ControlPlaneStart's order. */
class ComposedListeners implements IControlPlaneListenerStarts
{
    private static readonly ListeningPrefix = 'Control plane listening on http://localhost:'
    private static readonly ListeningSuffix = '/'
    private static readonly TenantListeningPrefix = 'Tenant plane listening on '
    private static readonly InternalListeningPrefix = 'Internal API listening on '
    private static readonly LinksPrefix = ', links: '
    private static readonly LinkSeparator = ', '
    private static readonly SchemeHostSeparator = '://'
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

    /** No tenant route is mounted on the operator listener. It binds PRAGMATIC_ADMIN_BIND (default loopback); a
     *  container publishes it on host loopback only. */
    public async StartOperatorHost(): Promise<void>
    {
        await this.operator.host.Listen(this.operator.port, this.operator.bind)
        console.log(ComposedListeners.ListeningPrefix + String(this.operator.port) + ComposedListeners.ListeningSuffix)
    }

    public async StartTenantPlane(): Promise<void>
    {
        const L = ComposedListeners
        const t = this.operator.tenant
        if (t === undefined)
        {
            return
        }
        await t.host.Listen(t.port, t.bind)
        console.log(L.TenantListeningPrefix + t.scheme + L.SchemeHostSeparator + t.baseDomain + L.HostPortSeparator + String(t.port) + L.ListeningSuffix)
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
    private static readonly ShutdownSignals: readonly NodeJS.Signals[] = ['SIGINT', 'SIGTERM']
    private static readonly SignalExitBase = 128
    private static readonly DefaultPort = 7000
    public static readonly IdpPortFloor = 12100
    private static readonly MaxPort = TenantPlaneComposer.MaxPort
    private static readonly BadPortPrefix = 'Invalid PRAGMATIC_ADMIN_PORT: '
    private static readonly DataDir = 'data'
    private static readonly DataRootEnvVar = 'PRAGMATIC_ADMIN_DATA_ROOT'
    private static readonly KeysDirName = PlatformHiveOrchestratorFactory.KeysDirName
    private static readonly SigningKeyRefEnvVar = 'PRAGMATIC_ADMIN_SIGNING_KEY_REF'
    private static readonly TempSuffix = '.tmp'
    private static readonly PublicKeyMode = 0o644
    private static readonly SignaturesFileName = PlatformHiveOrchestratorFactory.SignaturesFileName
    private static readonly TrustAdoptedPrefix = 'Platform signing key '
    private static readonly TrustAdoptedInfix = ' set as the trust root of hives: '
    private static readonly HiveIdSeparator = ', '
    private static readonly HttpScheme = 'http://'
    /** The operator portal SPA is served from PRAGMATIC_ADMIN_PORTAL_DIR, by default `<compiled control plane>/../portal/dist`. */
    public static readonly PortalSegment = 'portal'
    private static readonly PortalDirEnvVar = 'PRAGMATIC_ADMIN_PORTAL_DIR'
    private static readonly TenantPortalDirEnvVar = 'PRAGMATIC_TENANT_PORTAL_DIR'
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
    private static readonly TenantPortEnvVar = 'PRAGMATIC_TENANT_ADMIN_PORT'
    private static readonly TenantBindEnvVar = 'PRAGMATIC_TENANT_ADMIN_BIND'
    private static readonly TenantBaseDomainEnvVar = 'PRAGMATIC_TENANT_ADMIN_BASE_DOMAIN'
    private static readonly TenantSchemeEnvVar = 'PRAGMATIC_TENANT_ADMIN_EXTERNAL_SCHEME'
    private static readonly TenantExternalPortEnvVar = 'PRAGMATIC_TENANT_ADMIN_EXTERNAL_PORT'
    private static readonly ExternalPortWarningPrefix = '[control-plane] tenant listener on port '
    private static readonly ExternalPortWarningSuffix = ' with PRAGMATIC_TENANT_ADMIN_EXTERNAL_PORT unset: without a proxy on 80/443, the OIDC callback and the Origin checks need PRAGMATIC_TENANT_ADMIN_EXTERNAL_PORT set to the port browsers use.'
    private static readonly ProxyPorts: ReadonlySet<number> = new Set([80, 443])
    /** Sentinel returned by ParseAgentChannelPort when the agent channel is not configured (or the port is invalid). */
    public static readonly AgentChannelDisabled = 0
    private static readonly AgentChannelPortEnvVar = 'PRAGMATIC_AGENT_CHANNEL_PORT'
    private static readonly AgentChannelUrlEnvVar = 'PRAGMATIC_AGENT_CHANNEL_URL'
    private static readonly HttpProtocols: ReadonlySet<string> = new Set(['http:', 'https:'])
    private static readonly AgentChannelUrlInvalidWarning = 'Ignoring invalid PRAGMATIC_AGENT_CHANNEL_URL (expected an absolute http(s) URL); hive install bundles are unavailable: '
    // How a pod in Docker Desktop's Kubernetes reaches this machine; override with PRAGMATIC_AGENT_CHANNEL_URL elsewhere.
    private static readonly DefaultAgentChannelUrlPrefix = 'http://host.docker.internal:'
    private static readonly SecretTtlEnvVar = 'PRAGMATIC_TENANT_ADMIN_SECRET_TTL_HOURS'
    private static readonly HealthProbeMsEnvVar = 'PRAGMATIC_TENANT_ADMIN_HEALTH_PROBE_MS'
    private static readonly HealthProbeTimeoutMsEnvVar = 'PRAGMATIC_TENANT_ADMIN_HEALTH_PROBE_TIMEOUT_MS'
    public static readonly DesktopTenantPlaneUrlEnvVar = 'PRAGMATIC_DESKTOP_TENANT_PLANE_URL'
    private static readonly LoopbackHttpPrefix = 'http://127.0.0.1:'

    public static async Main(): Promise<void>
    {
        // The role is read first, so an unknown role, `edge` (it has its own entry) or the retired `all` fails before any
        // state is touched. The agent-channel port only names the edge's channel in hive bundles: the console never listens on it.
        ControlPlaneRoles.RequireConsole(ControlPlaneRoles.Of(process.env))
        const agentChannelPort = ControlPlaneServer.ParseAgentChannelPort(process.env[ControlPlaneServer.AgentChannelPortEnvVar])
        const here = dirname(fileURLToPath(import.meta.url))
        const dataRoot = ControlPlaneServer.DataRootOf(process.env, here)
        mkdirSync(dataRoot, { recursive: true })
        const opts = ControlPlaneServer.ReadOperatorOptions(process.env, dataRoot)
        // Read before anything is opened. A flawed option turns staff sign-in off (logged by setting name) instead of
        // stopping the console: break-glass must stay reachable exactly when the realm side is broken.
        const operatorOidc = ControlPlaneServer.OperatorOidcOf(process.env)
        // Every record of the console lives in its own Postgres database (A5); only keys and public material stay on files.
        const database = await PlatformAdminDatabase.Open(process.env)
        await PlatformAdminImport.RequireImported(dataRoot, database)
        const sessions = new OperatorSessions(await database.SessionRepositories(), opts.secureCookie)
        const operator = await OperatorIdentity.Compose({ session: database.Session, masterKeyFile: opts.masterKeyFile, operatorEmail: opts.operatorEmail, initialPassword: opts.initialPassword, sessions: sessions.Store })
        const staffSignIn = await ControlPlaneServer.StaffSignInOf(operatorOidc, database, sessions, new AuditTrail(await database.Audit(), { MaxTargetLength: ControlPlaneHost.MaxAuditTargetLength }))
        const masterKey = MasterKeyFile.Load(opts.masterKeyFile)
        const signatures = await database.Signatures()
        // Secrets sealed under the master key: console keys, the dev CA, and the hosted clusters' credentials (C5.1), which the
        // hosted orchestrators read per call.
        const sealed = await SealedSecretStore.Open(await database.Map(PlatformAdminRegistry.SealedSecrets), masterKey)
        // Read before any listener starts: a set but unusable file stops the start.
        const sealingKey = PlatformSealingKey.Of(process.env)
        // No per-call kubeconfig of a previous process survives it (one that died mid-call left its directory).
        await PrivateKubeconfig.Sweep()
        // Only `local` has a Docker engine. `none` (no target) and `hosted` (registered clusters on our machines, pushed over
        // the mesh) wire every docker/kind seam to a refusing stand-in (environments, IdP), read image digests from registry
        // references only, and keep tenants as records whose sign-in lives in their home hive.
        const infra = InfraTargetModes.Parse(process.env)
        console.log(ControlPlaneServer.InfraTargetLogPrefix + infra)
        const hosted = infra === InfraTargetMode.Hosted
        const noDocker = infra !== InfraTargetMode.Local
        if (hosted)
        {
            // Before anything spawns kubectl: every child inherits KUBECONFIG from here.
            HostedKubeconfig.Apply(process.env)
        }
        const tenantIdpMode = noDocker ? TenantIdpMode.InHive : TenantIdpMode.Central
        const docker = new DockerEnvAdapter(new DockerEnv())
        const hostRuntime = noDocker ? new NoTargetEnvironmentRuntime() : undefined
        const registry = new EnvironmentRegistry(await database.Map(PlatformAdminRegistry.Environments), hostRuntime ?? docker)
        const digests: IImageDigest = noDocker ? new RegistryRefImageDigest() : new DockerImageDigest()
        await registry.Load()
        await registry.Reconcile()
        const clients = new ClientRegistry(await database.Map(PlatformAdminRegistry.Clients))
        const directory = new PlatformDirectory(
            clients,
            new TenantRegistry(await database.Map(PlatformAdminRegistry.Tenants)),
            new HiveRegistry(await database.Map(PlatformAdminRegistry.Hives)),
            registry)
        await directory.Load()
        // The ledger's entitlement statements (newest per client); opening re-projects them onto the client records.
        const entitlements = await SqlEntitlementSink.Open(database, new ClientProjection(clients))
        // The deployment registry the agent channel serves (through the edge) is built over the manifest signer, which needs
        // the platform key (the trust-root back-fill this runs is idempotent).
        // One key store for every signer: the signing-key file (if any) is read once, here.
        const keys = KeyStores.Of(dataRoot, process.env, ControlPlaneServer.SigningKeyRefOf(process.env))
        const signing = await ControlPlaneServer.PlatformSigningOf(process.env, dataRoot, directory, signatures, keys, digests)
        const allocator = new PortAllocator(TenantPlaneComposer.EnvPortFloor, new NetPortProbe())
        const bundle = new BundleBuilderAdapter()
        const seeder = new UserSeederAdapter(new UserSeeder())
        const proxy = new AdminProxy(new WsAdminConnector())
        const manifests = new ManifestRegistry(await database.Map(PlatformAdminRegistry.Manifests))
        const platformImages = ControlPlaneServer.PlatformImagesOf(infra, manifests, process.env)
        const idpService = new IdpService(new IdpRegistry(await database.Map(PlatformAdminRegistry.Idps)), noDocker
            ? new NoTargetIdpDriver()
            : new DockerIdpDriver(new PortAllocator(ControlPlaneServer.IdpPortFloor, new NetPortProbe()), new IdpContainerEnv(new ExecFileDockerExec()), dataRoot, ControlPlaneServer.DockerIdpImageOf(platformImages)))
        const orchestrators = ControlPlaneServer.OrchestratorsOf(infra, dataRoot, digests, signatures, sealed)
        const placement = new EnvironmentPlacement(directory)
        // In-cluster environments are reached through pooled kubectl port-forwards; every tunnel dies with the process.
        const tunnels = new ClusterTunnelPool()
        ControlPlaneServer.CloseOnShutdown(tunnels)
        const endpoints = new EnvironmentEndpoints(orchestrators, directory, tunnels, new NodeProcessSpawner())
        const service = new EnvironmentService(registry, allocator, new EnvironmentRuntimeResolver(hostRuntime ?? new DockerEnvironmentRuntime(docker, bundle), new InClusterEnvironmentRuntime(orchestrators, placement, directory, bundle, signing.PlatformSigner), directory, orchestrators), seeder, dataRoot, proxy, directory, idpService, conn => new IdpAdminClient(conn), ControlPlaneServer.UiDeployerOf(orchestrators, registry, keys), endpoints, tenantIdpMode)
        const graphService = new GraphService(registry, proxy, service)
        const portalRoot = ControlPlaneServer.PortalRootOf(process.env, here)
        const audit = await database.Audit()
        const desktopAudit = new AuditRegistry(await database.Map(PlatformAdminRegistry.DesktopAudit))
        const graphAudit = new AuditRegistry(await database.Map(PlatformAdminRegistry.GraphAudit))
        const gating = new GatingRegistry(await database.Map(PlatformAdminRegistry.Gating))
        const selections = new SelectionRegistry(await database.Map(PlatformAdminRegistry.Selections))
        const observations = new HiveObservationRegistry(await database.Map(PlatformAdminRegistry.HiveObservations))
        const registrations = new RolloutRegistrationRegistry(await database.Map(PlatformAdminRegistry.RolloutRegistrations))
        const policies = new ReleasePolicyRegistry(await database.Map(PlatformAdminRegistry.ReleasePolicies))
        const ledger = new AdoptionLedgerRegistry(await database.Map(PlatformAdminRegistry.AdoptionLedger))
        const adminClientRegistry = new TenantAdminClientRegistry(await database.Map(PlatformAdminRegistry.TenantAdminClients))
        const accountIndex = new TenantAccountIndex(await database.Map(PlatformAdminRegistry.TenantAccounts))
        const adverts = new ConsoleAdvertRegistry(await database.Map(PlatformAdminRegistry.ConsoleAdverts))
        const approvals = new ConsoleDomainApprovals(await database.Map(PlatformAdminRegistry.ConsoleDomainApprovals))
        // Operator Owner resets of in-hive consoles: recorded by the console installer, answered to the console in its advert.
        const ownerResets = new ConsoleOwnerResets(await database.Map(PlatformAdminRegistry.ConsoleOwnerResets))
        await Promise.all([manifests.Load(), desktopAudit.Load(), graphAudit.Load(), gating.Load(), selections.Load(), observations.Load(), registrations.Load(), policies.Load(), ledger.Load(), adminClientRegistry.Load(), accountIndex.Load(), adverts.Load(), approvals.Load(), ownerResets.Load()])
        await accountIndex.BackfillFrom(directory)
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
        const releases = ControlPlaneServer.ReleasesOf(process.env, join(here, TenantPlaneComposer.ParentSegment), deployments, countersigner)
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
        const hostRegistry = new HostRegistry(hostStore)
        const hostChannel = new HostChannel({
            Hosts: hostRegistry, Placements: hostedPlacements, QueueStore: placementQueue, Codes: codes, Releases: new CatalogueOfferedReleases(deployments),
            Link: new PlacementHiveLink(hostedPlacements, directory), Credentials: sealed, SealingKey: sealingKey, Hives: directory,
        })
        const usage = new ClientUsage(directory, emailDomains, [codes, hostedPlacements])
        const clientLock = new ClientLock()
        const customerApi = new PlatformCustomerApiService({
            Statements: entitlements, Directory: directory, Domains: emailDomains, Usage: usage, Lock: clientLock, Codes: codes, Placements: hostedPlacements,
            Releases: deployments, Registrations: deployments, Reports: observations, Adverts: adverts, Intents: intentPublisher,
            Activity: new AuditTrail(audit, { MaxTargetLength: ControlPlaneHost.MaxAuditTargetLength }),
        })
        const agentBackend = ControlPlaneServer.AgentChannelBackendOf(deployments, directory, adverts, ownerResets, emailDomains)
        // One tenant session layer for the tenant plane and the Owner password reset (which ends the Owner's sessions), over the
        // console's own session tables (each plane's gate refuses the other's sessions).
        const tenantSessions = new TenantSessions(await database.SessionRepositories(), opts.secureCookie)
        const principalSessions = new TenantPrincipalSessions(tenantSessions.Store)
        const provisioning = new TenantProvisioningService(idpService, directory, conn => new IdpAdminClient(conn), principalSessions, accountIndex, tenantIdpMode)
        // Installs a Local hive's agent through the same cluster access the orchestrators already hold; off with the channel.
        const agentInstaller = new HiveAgentInstaller(directory, orchestrators, deployments, observations, agentChannelUrl, new SystemInstallClock(), HiveAgentInstaller.DefaultTiming, platformImages)
        // Console keys and the dev CA are sealed under the master key; discovery and the console installer share one fingerprint-key source.
        const fingerprintKeys = new ConsoleFingerprintKeys(sealed)
        const discoveryBackend = new LocalDesktopDiscoveryBackend(accountIndex, directory, ControlPlaneServer.DesktopTenantPlaneUrlOf(process.env),
            adverts, fingerprintKeys, approvals, registry)
        const discovery = new DesktopDiscoveryEndpoint(discoveryBackend, DesktopDiscoveryEndpoint.NewThrottle())
        const internalSettings = InternalSettings.Of(process.env)
        // The signed agent exchange (C3.3): enrolment by one-time code and signed reports, answered under the platform
        // signing key (the trust root every enrolled hive adopts).
        // Hive subdomains (C5.2): who holds which names, their DNS records and the ACME DNS-01 answers (the last two need the
        // zone's token; without it a start warning says hive DNS is off).
        const hiveNames = new HiveNameBook(directory, hostedPlacements)
        const hiveDnsSettings = HiveDnsSettings.Of(process.env)
        const dnsApi = hiveDnsSettings === undefined ? undefined : new CloudflareDnsClient(hiveDnsSettings.TokenFile, hiveDnsSettings.ZoneId)
        if (hiveDnsSettings === undefined)
        {
            console.warn(HiveDnsSettings.OffWarning)
        }
        const hiveDns = hiveDnsSettings === undefined || dnsApi === undefined ? undefined : new HiveDnsPublisher(dnsApi, hiveDnsSettings.RelayAddress, directory, hostedPlacements)
        const dnsChallenges = dnsApi === undefined ? undefined : new DnsChallenges(dnsApi, directory)
        const exchange = internalSettings === undefined ? undefined : await HiveChannel.Compose({
            Session: database.Session, Hives: directory, Intents: intents, Sequences: intentSequences, Codes: codes, Observations: observations, Keys: keys, KeyRef: signing.PlatformSigner.KeyRef, ChannelUrl: agentChannelUrl,
            Hosts: hostChannel, Issuers: issuers, Names: hiveNames, ...(hiveDns === undefined ? {} : { Dns: hiveDns }), ...(dnsChallenges === undefined ? {} : { Challenges: dnsChallenges }), RegistryGrants: true,
            Adverts: new ConsoleAdvertReceiver(directory, adverts, undefined, ownerResets, emailDomains),
        })
        const internalStart = internalSettings === undefined ? undefined
            : new InternalHost(internalSettings, {
                Agent: agentBackend, Discovery: discoveryBackend, Sink: entitlements, Customer: customerApi, Exchange: exchange, Issuers: issuers, ...(exchange === undefined ? {} : { Tunnels: new TunnelAdmission(exchange, hiveNames) }), Registry: new RegistryAuthorizer(directory, deployments, observations),
                Verifier: internalSettings.Central === undefined ? undefined : CentralLoginVerifiers.Create(internalSettings.Central),
            })
        // Installs a Local hive's tenant console through the same cluster access.
        const consoleInstaller = new TenantConsoleInstaller(directory, orchestrators, new TenantAdminBootstrap(deployments), fingerprintKeys,
            new DevCertificateAuthority(join(dataRoot, DevCertificateAuthority.DirName), sealed), new InHiveIdpAdmin(orchestrators, sealed),
            new PlatformConsoleImageApproval(signing.PlatformSigner, PlatformHiveOrchestratorFactory.VerifierFor(dataRoot, digests, signatures)),
            keys, agentChannelUrl, new SystemInstallClock(), adverts, ownerResets, platformImages, ControlPlaneServer.ConsoleDescriptorsOf(platformImages, releases))
        // Daily DNS re-check of verified domains (after approvals.Load; its interval timer is unref'd, so no shutdown hook).
        new DomainVerificationRechecker(approvals, domainVerifier).Start()
        const host = new ControlPlaneHost({
            Service: service, Graphs: graphService, PortalRoot: portalRoot, Operator: operator, Sessions: sessions,
            Directory: directory, Deployments: deployments, Provisioning: provisioning, Observations: observations,
            TrustedProxy: opts.trustedProxy, AllowedHosts: opts.allowedHosts, Audit: audit, Idp: idpService, AgentChannelUrl: agentChannelUrl,
            AgentInstaller: agentInstaller, AgentUninstaller: new HiveAgentUninstaller(orchestrators), Discovery: discovery, ConsoleInstaller: consoleInstaller,
            Adverts: adverts, Approvals: approvals, EmailDomains: emailDomains, Releases: releases?.Refresher, PlatformImages: platformImages,
            OperatorSignIn: staffSignIn?.SignIn, StaffOperators: staffSignIn?.Directory,
            Entitlements: new OperatorEntitlementGate(entitlements, usage, clientLock),
            Hosts: new HostRoutes(hostRegistry, hostedPlacements, codes),
            Intents: new OperatorIntentRoutes(intentPublisher, intents, deployments), Registry: new RegistryOperatorRoutes(directory),
        })
        const port = ControlPlaneServer.ResolvePort(process.env[ControlPlaneServer.PortEnvVar])
        // Resolve (and validate) the tenant port + bind BEFORE binding the operator listener, so a misconfigured
        // tenant port fails fast at startup rather than after the operator socket is already live.
        const tenantStart = await ControlPlaneServer.TenantPlaneStartOf(process.env, here, {
            Idp: idpService,
            Directory: directory,
            Service: service,
            Rollout: new InProcessRolloutClient(deployments),
            Orchestrators: orchestrators,
            Placement: placement,
            Sessions: tenantSessions,
            FlowStates: await database.FlowStates(),
            ClientSecrets: { Store: await database.TenantPlaneSecrets(masterKey), Registry: adminClientRegistry, TtlMs: TenantPlaneComposer.SecretTtlMsOf(TenantPlaneComposer.ParseSecretTtlHours(process.env[ControlPlaneServer.SecretTtlEnvVar])) },
            Principals: principalSessions,
            Relay: { endpoints, audit: desktopAudit },
            EmailDomains: emailDomains,
            Graphs: new TenantGraphAccess(graphService, graphAudit),
        }, directory, service, audit)
        // The channel URL derived above points hive bundles at the edge; the console answers the edge over the internal API.
        await new ControlPlaneStart().Run(new ComposedListeners({ host, port, bind: ControlPlaneServer.AdminBindOf(process.env), tenant: tenantStart }, internalStart))
        // The poll's timer is unref'd, so it never holds the process open; it is also stopped on shutdown, beside the tunnels.
        if (releases?.Poll !== undefined)
        {
            releases.Poll.Start()
            ControlPlaneServer.StopOnShutdown(releases.Poll)
        }
        hiveDns?.Start()
        dnsChallenges?.Start()
        process.once(ControlPlaneServer.ExitEvent, () =>
        {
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

    /** The in-process agent channel (registries + console advert receiver) the internal API answers the edge with. */
    public static AgentChannelBackendOf(deployments: PlatformDeploymentRegistry, directory: PlatformDirectory, adverts: ConsoleAdvertRegistry,
        ownerResets: ConsoleOwnerResets, emailDomains: PlatformEmailDomains): LocalAgentChannelBackend
    {
        return new LocalAgentChannelBackend(deployments, new ConsoleAdvertReceiver(directory, adverts, undefined, ownerResets, emailDomains))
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
     *  context for legacy records), local adds kind. */
    public static OrchestratorsOf(infra: InfraTargetMode, dataRoot: string, digests: IImageDigest, signatures: ISignatureStore, credentials?: IClusterCredentialSource): HiveOrchestratorFactory
    {
        if (infra === InfraTargetMode.None)
        {
            return new NoTargetHiveOrchestratorFactory()
        }
        if (infra === InfraTargetMode.Hosted)
        {
            return new HostedHiveOrchestratorFactory(undefined, dataRoot, digests, signatures, credentials)
        }
        return new PlatformHiveOrchestratorFactory(undefined, dataRoot, digests, signatures)
    }

    /** The image the local Docker IdP runs: the platform images' tenant IdP (local mode only, so the dev image); refuses when there is none. */
    public static DockerIdpImageOf(images: IPlatformImages): string
    {
        const image = images.ImageOf(ReleaseApp.TenantIdp)
        if (image === undefined)
        {
            throw new Error(PlatformImages.NoReleaseMessage)
        }
        return image
    }

    /**
     * What a console install delivers as the release's component descriptors: those of the release the console's images come
     * from, read through the release catalogue's registry. None on a development box (its images are no release's) or without
     * a catalogue (no registry credential): the console then configures itself only.
     */
    public static ConsoleDescriptorsOf(images: IPlatformImages, releases: IReleaseServices | undefined): ConsoleReleaseDescriptors | undefined
    {
        return releases === undefined || !(images instanceof ReleasePlatformImages) ? undefined : new ConsoleReleaseDescriptors(images, releases.Descriptors)
    }

    /**
     * Where the platform's own images come from. Only `local` runs the locally built dev images; `none` and `hosted` offer
     * the newest verified release by digest (so a bundle or install before any release refuses instead of naming an image
     * no other cluster can pull), under the registry host the catalogue reads.
     */
    public static PlatformImagesOf(infra: InfraTargetMode, manifests: ManifestRegistry, env: NodeJS.ProcessEnv): IPlatformImages
    {
        return infra === InfraTargetMode.Local ? new DevPlatformImages() : new ReleasePlatformImages(manifests, ReleaseCatalogConfig.ImageHostOf(env))
    }

    /**
     * The release catalogue (POST /api/releases/refresh) and its periodic poll, for roles that serve operators only: the edge
     * never reads the release settings. Undefined there, and when no credential file is configured.
     */
    public static ReleasesOf(env: NodeJS.ProcessEnv, repoRoot: string, deployments: PlatformDeploymentRegistry, countersigner?: IReleaseCountersigner): IReleaseServices | undefined
    {
        return ReleaseCatalogConfig.Compose(env, repoRoot, deployments, undefined, countersigner)
    }

    /** Derives the operator bootstrap settings and cookie policy from the environment (reads the password file, if one is named). */
    public static ReadOperatorOptions(env: NodeJS.ProcessEnv, dataRoot: string): { masterKeyFile: string; operatorEmail: string; initialPassword?: string; secureCookie: boolean; trustedProxy: boolean; allowedHosts: readonly string[] }
    {
        const password = ControlPlaneServer.InitialPasswordOf(env)
        const secure = env[ControlPlaneServer.SecureCookieEnvVar]
        const proxied = env[ControlPlaneServer.TrustedProxyEnvVar]
        return {
            masterKeyFile: env[ControlPlaneServer.MasterKeyEnvVar] ?? join(dataRoot, TenantPlaneComposer.MasterKeyFileName),
            operatorEmail: env[ControlPlaneServer.OperatorEmailEnvVar] ?? ControlPlaneServer.DefaultOperatorEmail,
            initialPassword: password === undefined || password === '' ? undefined : password,
            secureCookie: TenantPlaneComposer.ReadsTrue(secure),
            trustedProxy: TenantPlaneComposer.ReadsTrue(proxied),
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

    /** Pure: splits a comma-separated host list, trimming blanks and dropping empties. */
    public static ParseHostList(raw: string | undefined): string[]
    {
        return (raw ?? '').split(ControlPlaneServer.ListSeparator).map(h => h.trim()).filter(h => h.length > 0)
    }

    /**
     * Composes the optional tenant plane and its listener from the environment. The dedicated tenant listener activates only
     * when both `PRAGMATIC_TENANT_ADMIN_PORT` and `PRAGMATIC_TENANT_ADMIN_BASE_DOMAIN` are present; otherwise the plane is
     * off (fail-closed) and only the operator listener runs. The tenant and its OIDC callback are derived per request from
     * the tenant subdomain host (TenantHostResolver). The control plane's tenant plane is the one Plexus talks to, so it
     * carries the desktop surface; its mutations are audited into the console's own trail.
     */
    public static async TenantPlaneStartOf(env: NodeJS.ProcessEnv, here: string, parts: Omit<TenantPlaneParts, 'Resolver'>, hives: IHiveLister, reconciler: IEnvStatusReconciler, audit: IAuditRepository): Promise<ITenantPlaneStart | undefined>
    {
        const C = ControlPlaneServer
        const portRaw = env[C.TenantPortEnvVar]
        const baseDomain = env[C.TenantBaseDomainEnvVar]
        if (portRaw === undefined || portRaw === '' || baseDomain === undefined || baseDomain === '')
        {
            return undefined
        }
        const scheme = TenantPlaneComposer.TenantScheme(env[C.TenantSchemeEnvVar])
        const externalPort = TenantPlaneComposer.TenantExternalPort(env[C.TenantExternalPortEnvVar])
        const resolver = new TenantHostResolver(baseDomain, scheme, parts.Directory, externalPort)
        const trustedProxy = TenantPlaneComposer.ReadsTrue(env[TenantAdminEnv.TrustedProxy])
        // Realm sign-in for desktops (E.s S4-S5) is off on the co-hosted plane unless the setting turns it on (the live loop).
        const desktopRealmSignIn = TenantPlaneComposer.DesktopRealmSignInOf(env[TenantAdminEnv.DesktopRealmSignIn], false)
        const plane = TenantPlaneComposer.BuildTenantPlane({ ...parts, Resolver: resolver, TrustedProxy: trustedProxy, Desktop: true, DesktopRealmSignIn: desktopRealmSignIn })
        const probeMs = TenantPlaneComposer.ParseHealthProbeMs(env[C.HealthProbeMsEnvVar])
        const probeTimeoutMs = TenantPlaneComposer.ParseHealthProbeTimeoutMs(env[C.HealthProbeTimeoutMsEnvVar])
        const monitor = probeMs > 0
            ? new TenantHealthMonitor(hives, new HiveHealthProducer(parts.Service, parts.Orchestrators, parts.Placement), plane.events, probeMs, probeTimeoutMs, reconciler)
            : undefined
        // The host attaches its sockets to plane.principals (the Owner reset's), so a reset closes them.
        const host = new TenantConsoleHost({ Plane: plane, Resolver: resolver, Service: parts.Service, PortalRoot: C.TenantPortalRootOf(env, here), Monitor: monitor, Audit: audit, TrustedProxy: trustedProxy })
        const port = TenantPlaneComposer.ResolveTenantPort(portRaw)
        const portWarning = C.ExternalPortWarning(port, externalPort)
        if (portWarning !== undefined)
        {
            console.warn(portWarning)
        }
        return { host, port, bind: TenantPlaneComposer.TenantBind(env[C.TenantBindEnvVar]), scheme, baseDomain }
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
        const root = raw !== '' ? resolve(raw) : join(here, TenantPlaneComposer.ParentSegment, C.PortalSegment, TenantPlaneComposer.DistSegment)
        if (!existsSync(join(root, C.PortalIndexFile)))
        {
            console.warn(C.PortalMissingWarning + root)
        }
        return root
    }

    /**
     * Pure: the co-hosted tenant plane's SPA folder: PRAGMATIC_TENANT_PORTAL_DIR (resolved) when set, else
     * `<compiled control plane>/../tenant-portal/dist`, a folder this repository does not hold (the tenant portal is
     * pragmatic-tenant-admin's; the dev and live-loop stacks point this variable at that checkout's build).
     */
    public static TenantPortalRootOf(env: NodeJS.ProcessEnv, here: string): string
    {
        const raw = env[ControlPlaneServer.TenantPortalDirEnvVar]?.trim() ?? ''
        return raw !== '' ? resolve(raw) : join(here, TenantPlaneComposer.ParentSegment, TenantPlaneComposer.TenantPortalSegment, TenantPlaneComposer.DistSegment)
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
     * Where the desktop app finds the tenant plane: `PRAGMATIC_DESKTOP_TENANT_PLANE_URL` when set, else the loopback
     * tenant listener when the tenant plane is enabled (both port and base domain set), else undefined (discovery then
     * answers without `tenantPlaneUrl` and lists only tenants with a console of their own).
     */
    public static DesktopTenantPlaneUrlOf(env: NodeJS.ProcessEnv): string | undefined
    {
        const explicit = env[ControlPlaneServer.DesktopTenantPlaneUrlEnvVar]
        if (explicit !== undefined && explicit !== '')
        {
            return explicit
        }
        const port = env[ControlPlaneServer.TenantPortEnvVar]
        const baseDomain = env[ControlPlaneServer.TenantBaseDomainEnvVar]
        if (port === undefined || port === '' || baseDomain === undefined || baseDomain === '')
        {
            return undefined
        }
        return ControlPlaneServer.LoopbackHttpPrefix + port
    }

    /** Pure: the startup warning for a tenant listener off 80/443 with no external port set (a proxy-less run needs it); undefined otherwise. */
    public static ExternalPortWarning(tenantPort: number, externalPort: number | undefined): string | undefined
    {
        return externalPort !== undefined || ControlPlaneServer.ProxyPorts.has(tenantPort)
            ? undefined
            : ControlPlaneServer.ExternalPortWarningPrefix + String(tenantPort) + ControlPlaneServer.ExternalPortWarningSuffix
    }

    /** The UI deploy actuator: pushes via the control-plane registry address and signs with the control plane's key store. */
    private static UiDeployerOf(orchestrators: HiveOrchestratorFactory, registry: EnvironmentRegistry, keys: IKeyStore): UiDeployActuator
    {
        return new UiDeployActuator(new OciRegistryClient(ControlPlaneServer.HttpScheme + InClusterRegistry.PushBase()), new UiArtifactSigner(keys), keys, orchestrators, new K8sManifestBuilder(), registry)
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
        keys: IKeyStore = KeyStores.Of(dataRoot, env, ControlPlaneServer.SigningKeyRefOf(env)), digests: IImageDigest = new DockerImageDigest()): Promise<{ ImageSigner: IImageSigner; PlatformSigner: PlatformImageSigner }>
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

    /**
     * Kills every pooled tunnel when the process ends. SIGINT/SIGTERM are handled so the exit hook runs (a signal's
     * default action skips 'exit'); the process then exits with the conventional 128 + signal number.
     */
    public static CloseOnShutdown(tunnels: ClusterTunnelPool): void
    {
        process.once(ControlPlaneServer.ExitEvent, () => tunnels.CloseAll())
        for (const signal of ControlPlaneServer.ShutdownSignals)
        {
            process.once(signal, () =>
            {
                tunnels.CloseAll()
                process.exit(ControlPlaneServer.SignalExitBase + osConstants.signals[signal])
            })
        }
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
