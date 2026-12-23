import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ControlPlaneExecutorLink } from '../control-plane/control-plane-executor-link.js'
import { ControlPlaneExecutor } from './control-plane-executor.js'
import { ControlPlaneOrderVerifier } from './control-plane-order-verifier.js'
import { HttpUpgradeChannel } from './http-upgrade-channel.js'
import { PodmanHostOperations, type ControlPlaneHostTarget } from './control-plane-host-operations.js'
import { DockerHostOperations, type DockerHostTarget } from './docker-host-operations.js'

/** A required executor setting is missing or malformed. Names the setting, never a secret or a file's content. */
export class ControlPlaneExecutorConfigError extends Error
{
    private static readonly ErrorName = 'ControlPlaneExecutorConfigError'

    public constructor(message: string)
    {
        super(message)
        this.name = ControlPlaneExecutorConfigError.ErrorName
    }
}

/** The container runtime the executor rolls its components on. */
export enum ControlPlaneHostRuntime
{
    Podman = 'podman',
    Docker = 'docker',
}

/** The per-component host-target settings the executor reads, each as `PRAGMATIC_EXECUTOR_<COMPONENT>_<FIELD>`. */
export enum ControlPlaneTargetField
{
    Quadlet = 'QUADLET',
    Unit = 'UNIT',
    PostgresContainer = 'POSTGRES_CONTAINER',
    Database = 'DATABASE',
    DumpDir = 'DUMP_DIR',
    HealthUrl = 'HEALTH_URL',
}

/** The fallback host-target of a known frontdoor component, used for every field the environment does not override. */
interface ControlPlaneTargetDefaults
{
    Unit: string
    PostgresContainer: string
    Database: string
    DumpDirectory: string
    HealthUrl: string
}

/** The resolved configuration the executor composition root runs on. */
export interface ControlPlaneExecutorConfig
{
    AdminUrl: string
    SecretFile: string
    TrustRootPem: string
    HostId: string
    Components: readonly string[]
    PollIntervalMs: number
    Targets: ReadonlyMap<string, ControlPlaneHostTarget>
    HostRuntime: ControlPlaneHostRuntime
    /** Set only under the Docker runtime: the host-agent container to roll. */
    DockerTarget?: DockerHostTarget
}

/**
 * The frontdoor host executor's composition root (Task 4): it reads its settings from the environment, builds the HTTP
 * channel to the admin's internal listener (under the executor link's own bearer), the order verifier (the platform
 * public signing key as the trust root, this host's id as the audience), and the Podman host operations for the
 * components it owns, then polls on a fixed interval — each pass pulling the pending orders, verifying and rolling each
 * new one with a health-gated auto-rollback. It is a `padmin`-user sibling of `platform-admin`, so it survives the
 * restart it triggers (design §5). A bad setting fails the start loudly before the first pass, never mid-roll. Nothing
 * runs until the executor is enrolled and the unit is started (Task 5, owner go); the admin's routes are absent and the
 * signed intents simply sit pending until then. With `PRAGMATIC_EXECUTOR_HOST_RUNTIME=docker` it instead owns the
 * hosting machine's `host-agent` Docker container (`DockerHostOperations`); unset, it is the Podman executor.
 */
export class ControlPlaneExecutorHost
{
    public static readonly AdminUrlEnvVar = 'PRAGMATIC_EXECUTOR_ADMIN_URL'
    public static readonly SecretFileEnvVar = 'PRAGMATIC_EXECUTOR_SECRET_FILE'
    public static readonly TrustRootFileEnvVar = 'PRAGMATIC_EXECUTOR_TRUST_ROOT_FILE'
    public static readonly HostIdEnvVar = 'PRAGMATIC_EXECUTOR_HOST_ID'
    public static readonly ComponentsEnvVar = 'PRAGMATIC_EXECUTOR_COMPONENTS'
    public static readonly PollIntervalEnvVar = 'PRAGMATIC_EXECUTOR_POLL_INTERVAL_MS'
    public static readonly PlatformAdminComponent = 'platform-admin'
    public static readonly PlatformEdgeComponent = 'platform-edge'
    public static readonly LedgerComponent = 'ledger'
    public static readonly HostAgentComponent = 'host-agent'
    public static readonly HostRuntimeEnvVar = 'PRAGMATIC_EXECUTOR_HOST_RUNTIME'
    public static readonly HostAgentContainerNameEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_CONTAINER_NAME'
    public static readonly HostAgentRepositoryEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_REPOSITORY'
    public static readonly HostAgentStateDirEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_STATE_DIR'
    public static readonly HostAgentConfigDirEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_CONFIG_DIR'
    public static readonly HostAgentMachineNameEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_MACHINE_NAME'
    public static readonly HostAgentMarkerEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_MARKER'
    public static readonly HostAgentMeshAddressEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_MESH_ADDRESS'
    public static readonly HostAgentHiveSlotsEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_HIVE_SLOTS'
    public static readonly HostAgentTrustRootFileEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_TRUST_ROOT_FILE'
    public static readonly HostAgentEnrolmentCodeFileEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_ENROLMENT_CODE_FILE'
    public static readonly HostAgentAcmeDirectoryEnvVar = 'PRAGMATIC_EXECUTOR_HOST_AGENT_ACME_DIRECTORY'
    // Per-component host-target settings: PRAGMATIC_EXECUTOR_<COMPONENT>_<FIELD>, with <COMPONENT> the upper-snake of the
    // component name (platform-admin -> PLATFORM_ADMIN). The platform-admin names below are the generalised scheme at the
    // platform-admin component, kept as named constants for the enrolment unit and the tests. (EnvVarPrefix/Separator are
    // declared before them so the derived initialisers read real values.)
    private static readonly EnvVarPrefix = 'PRAGMATIC_EXECUTOR_'
    private static readonly EnvVarSeparator = '_'
    private static readonly ComponentDash = '-'
    public static readonly QuadletEnvVar = ControlPlaneExecutorHost.EnvVarFor(ControlPlaneExecutorHost.PlatformAdminComponent, ControlPlaneTargetField.Quadlet)
    public static readonly UnitEnvVar = ControlPlaneExecutorHost.EnvVarFor(ControlPlaneExecutorHost.PlatformAdminComponent, ControlPlaneTargetField.Unit)
    public static readonly HealthUrlEnvVar = ControlPlaneExecutorHost.EnvVarFor(ControlPlaneExecutorHost.PlatformAdminComponent, ControlPlaneTargetField.HealthUrl)

    private static readonly DefaultContainerName = 'pragmatic-host-agent'
    private static readonly DefaultRepository = 'ghcr.io/pragmatic-tech-ai/pragmatic-host-agent'
    private static readonly DefaultStateDir = '/var/lib/pragmatic-host-agent'
    private static readonly DefaultConfigDir = '/etc/pragmatic-host-agent'
    private static readonly MarkerFileName = '/.control-plane-previous-image'
    private static readonly TrustRootFileName = '/platform-signing-key.pub'
    // The environment the agent container itself reads.
    private static readonly AgentStateDirKey = 'PRAGMATIC_HOST_STATE_DIR'
    private static readonly AgentMachineNameKey = 'PRAGMATIC_HOST_MACHINE_NAME'
    private static readonly AgentMeshAddressKey = 'PRAGMATIC_HOST_MESH_ADDRESS'
    private static readonly AgentHiveSlotsKey = 'PRAGMATIC_HOST_HIVE_SLOTS'
    private static readonly AgentTrustRootFileKey = 'PRAGMATIC_HOST_TRUST_ROOT_FILE'
    private static readonly AgentEnrolmentCodeFileKey = 'PRAGMATIC_HOST_ENROLMENT_CODE_FILE'
    private static readonly AgentAcmeDirectoryKey = 'PRAGMATIC_HOST_ACME_DIRECTORY'
    private static readonly UnknownRuntimePrefix = 'Invalid '
    private static readonly UnknownRuntimeSuffix = ' (expected podman or docker)'
    private static readonly DockerComponentInfix = ' cannot be rolled by the docker runtime (only host-agent)'
    private static readonly DefaultAdminUrl = 'http://127.0.0.1:7001'
    private static readonly DefaultPollIntervalMs = 15_000
    private static readonly MinPollIntervalMs = 1_000
    private static readonly ComponentSeparator = ','
    private static readonly UnknownComponentInfix = ' is not a known frontdoor control-plane component'
    /** The fallback host target of each managed component; the environment overrides any field. A stateless component
     *  (platform-edge) has no Postgres/database — those fields stay empty because its roll never takes a pre-roll dump. */
    private static readonly Defaults: ReadonlyMap<string, ControlPlaneTargetDefaults> = new Map([
        [ControlPlaneExecutorHost.PlatformAdminComponent, { Unit: 'platform-admin', PostgresContainer: 'platform-admin-postgres', Database: 'platform_admin', DumpDirectory: '/var/lib/padmin', HealthUrl: 'http://127.0.0.1:7000/healthz' }],
        [ControlPlaneExecutorHost.PlatformEdgeComponent, { Unit: 'platform-edge', PostgresContainer: '', Database: '', DumpDirectory: '/var/lib/pedge', HealthUrl: 'http://127.0.0.1:7100/healthz' }],
        [ControlPlaneExecutorHost.LedgerComponent, { Unit: 'ledger', PostgresContainer: 'ledger-postgres', Database: 'ledger', DumpDirectory: '/var/lib/pledger', HealthUrl: 'http://127.0.0.1:8080/healthz' }],
    ])
    private static readonly StartingPrefix = '[control-plane-executor] polling '
    private static readonly StartingInfix = ' for components: '
    private static readonly StartingEvery = ' every '
    private static readonly StartingMs = 'ms'
    private static readonly PassFailedPrefix = '[control-plane-executor] pull/roll pass failed: '
    private static readonly FallbackErrorName = 'Error'
    private static readonly UnreadableSuffix = ' must name a readable file'
    private static readonly RequiredSuffix = ' is required'
    private static readonly BadIntervalPrefix = 'Invalid '
    private static readonly BadIntervalSuffix = ' (expected an integer of at least 1000)'

    private running = false
    private timer: NodeJS.Timeout | undefined
    private stopped = false

    public constructor(private readonly executor: ControlPlaneExecutor, private readonly pollIntervalMs: number, private readonly adminUrl: string, private readonly components: readonly string[], private readonly announce: (line: string) => void = line => console.log(line), private readonly report: (line: string) => void = line => console.error(line))
    {
    }

    public static async Main(): Promise<void>
    {
        const config = ControlPlaneExecutorHost.ReadConfig(process.env)
        ControlPlaneExecutorHost.Compose(config).Start()
    }

    /** Builds the executor and its host from a resolved config (the trust root and the secret are read in ReadConfig). */
    public static Compose(config: ControlPlaneExecutorConfig): ControlPlaneExecutorHost
    {
        const channel = new HttpUpgradeChannel(config.AdminUrl, InternalApiCredential.FromFile(config.SecretFile, ControlPlaneExecutorLink.CredentialLabel))
        const verifier = ControlPlaneOrderVerifier.FromPublicPem(config.TrustRootPem, config.HostId)
        const host = config.DockerTarget === undefined ? new PodmanHostOperations(config.Targets) : new DockerHostOperations(config.DockerTarget, channel)
        const executor = new ControlPlaneExecutor({ Channel: channel, Verifier: verifier, Host: host, Components: config.Components })
        return new ControlPlaneExecutorHost(executor, config.PollIntervalMs, config.AdminUrl, config.Components)
    }

    /** Starts the poll loop: one immediate pass, then one every interval, never overlapping. The timer keeps the process
     *  alive (the executor is the unit's whole job). Stop() ends it. */
    public Start(): void
    {
        const C = ControlPlaneExecutorHost
        this.announce(C.StartingPrefix + this.adminUrl + C.StartingInfix + this.components.join(C.ComponentSeparator) + C.StartingEvery + String(this.pollIntervalMs) + C.StartingMs)
        void this.Pass()
    }

    /** Stops the loop; an in-flight pass finishes on its own. */
    public Stop(): void
    {
        this.stopped = true
        if (this.timer !== undefined)
        {
            clearTimeout(this.timer)
            this.timer = undefined
        }
    }

    private async Pass(): Promise<void>
    {
        if (this.running)
        {
            return
        }
        this.running = true
        try
        {
            await this.executor.RunOnce()
        }
        catch (error)
        {
            this.report(ControlPlaneExecutorHost.PassFailedPrefix + (error instanceof Error ? error.name : ControlPlaneExecutorHost.FallbackErrorName))
        }
        finally
        {
            this.running = false
        }
        if (!this.stopped)
        {
            this.timer = setTimeout(() => void this.Pass(), this.pollIntervalMs)
        }
    }

    /** Resolves the executor configuration from the environment, reading the trust root and validating every setting. */
    public static ReadConfig(env: NodeJS.ProcessEnv): ControlPlaneExecutorConfig
    {
        const C = ControlPlaneExecutorHost
        const secretFile = C.Require(env, C.SecretFileEnvVar)
        const trustRootFile = C.Require(env, C.TrustRootFileEnvVar)
        const hostId = C.Require(env, C.HostIdEnvVar)
        const trustRootPem = C.ReadFile(trustRootFile, C.TrustRootFileEnvVar)
        const runtime = C.Runtime(env)
        const docker = runtime === ControlPlaneHostRuntime.Docker
        const components = C.Components(env, docker ? C.HostAgentComponent : C.PlatformAdminComponent)
        const targets = new Map<string, ControlPlaneHostTarget>()
        for (const component of components)
        {
            if (!docker)
            {
                targets.set(component, C.TargetFor(env, component))
            }
            else if (component !== C.HostAgentComponent)
            {
                // Every order would recreate the agent container, so no other component may be owned here.
                throw new ControlPlaneExecutorConfigError(component + C.DockerComponentInfix)
            }
        }
        return {
            AdminUrl: C.ReadOr(env, C.AdminUrlEnvVar, C.DefaultAdminUrl),
            SecretFile: secretFile,
            TrustRootPem: trustRootPem,
            HostId: hostId,
            Components: components,
            PollIntervalMs: C.PollInterval(env),
            Targets: targets,
            HostRuntime: runtime,
            ...(docker ? { DockerTarget: C.DockerTargetFor(env, hostId) } : {}),
        }
    }

    private static Runtime(env: NodeJS.ProcessEnv): ControlPlaneHostRuntime
    {
        const C = ControlPlaneExecutorHost
        const raw = C.ReadOr(env, C.HostRuntimeEnvVar, ControlPlaneHostRuntime.Podman)
        const runtime = Object.values(ControlPlaneHostRuntime).find(each => each === raw)
        if (runtime === undefined)
        {
            throw new ControlPlaneExecutorConfigError(C.UnknownRuntimePrefix + C.HostRuntimeEnvVar + C.UnknownRuntimeSuffix)
        }
        return runtime
    }

    /** The host-agent container, mirroring the launcher's spec; mesh address and hive slots are required. */
    private static DockerTargetFor(env: NodeJS.ProcessEnv, hostId: string): DockerHostTarget
    {
        const C = ControlPlaneExecutorHost
        const stateDir = C.ReadOr(env, C.HostAgentStateDirEnvVar, C.DefaultStateDir)
        const configDir = C.ReadOr(env, C.HostAgentConfigDirEnvVar, C.DefaultConfigDir)
        const machineName = C.ReadOr(env, C.HostAgentMachineNameEnvVar, hostId)
        const agentEnv = new Map<string, string>([
            [C.AgentStateDirKey, stateDir],
            [C.AgentMachineNameKey, machineName],
            [C.AgentMeshAddressKey, C.Require(env, C.HostAgentMeshAddressEnvVar)],
            [C.AgentHiveSlotsKey, C.Require(env, C.HostAgentHiveSlotsEnvVar)],
            [C.AgentTrustRootFileKey, C.ReadOr(env, C.HostAgentTrustRootFileEnvVar, configDir + C.TrustRootFileName)],
        ])
        const optional: readonly (readonly [string, string])[] = [
            [C.AgentEnrolmentCodeFileKey, C.HostAgentEnrolmentCodeFileEnvVar],
            [C.AgentAcmeDirectoryKey, C.HostAgentAcmeDirectoryEnvVar],
        ]
        for (const [key, name] of optional)
        {
            const value = C.ReadOr(env, name, '')
            if (value !== '')
            {
                agentEnv.set(key, value)
            }
        }
        return {
            ContainerName: C.ReadOr(env, C.HostAgentContainerNameEnvVar, C.DefaultContainerName),
            Repository: C.ReadOr(env, C.HostAgentRepositoryEnvVar, C.DefaultRepository),
            StateDir: stateDir,
            ConfigDir: configDir,
            MachineName: machineName,
            MarkerPath: C.ReadOr(env, C.HostAgentMarkerEnvVar, stateDir + C.MarkerFileName),
            Env: agentEnv,
        }
    }

    /** The host target for one owned component: each field from PRAGMATIC_EXECUTOR_<COMPONENT>_<FIELD> or the component's
     *  default, the Quadlet path required. An unknown component name is a loud config error, never a silent empty target. */
    private static TargetFor(env: NodeJS.ProcessEnv, component: string): ControlPlaneHostTarget
    {
        const C = ControlPlaneExecutorHost
        const defaults = C.Defaults.get(component)
        if (defaults === undefined)
        {
            throw new ControlPlaneExecutorConfigError(component + C.UnknownComponentInfix)
        }
        return {
            QuadletPath: C.Require(env, C.EnvVarFor(component, ControlPlaneTargetField.Quadlet)),
            Unit: C.ReadOr(env, C.EnvVarFor(component, ControlPlaneTargetField.Unit), defaults.Unit),
            PostgresContainer: C.ReadOr(env, C.EnvVarFor(component, ControlPlaneTargetField.PostgresContainer), defaults.PostgresContainer),
            Database: C.ReadOr(env, C.EnvVarFor(component, ControlPlaneTargetField.Database), defaults.Database),
            DumpDirectory: C.ReadOr(env, C.EnvVarFor(component, ControlPlaneTargetField.DumpDir), defaults.DumpDirectory),
            HealthUrl: C.ReadOr(env, C.EnvVarFor(component, ControlPlaneTargetField.HealthUrl), defaults.HealthUrl),
        }
    }

    /** The environment variable one component reads one host-target field from: PRAGMATIC_EXECUTOR_<COMPONENT>_<FIELD>,
     *  with the component upper-snake-cased (platform-edge -> PLATFORM_EDGE). */
    public static EnvVarFor(component: string, field: ControlPlaneTargetField): string
    {
        const C = ControlPlaneExecutorHost
        return C.EnvVarPrefix + C.Segment(component) + C.EnvVarSeparator + field
    }

    private static Segment(component: string): string
    {
        const C = ControlPlaneExecutorHost
        return component.toUpperCase().split(C.ComponentDash).join(C.EnvVarSeparator)
    }

    private static Components(env: NodeJS.ProcessEnv, fallback: string): readonly string[] {
        const raw = env[ControlPlaneExecutorHost.ComponentsEnvVar]?.trim()
        if (raw === undefined || raw === '')
        {
            return [fallback]
        }
        return raw.split(ControlPlaneExecutorHost.ComponentSeparator).map(each => each.trim()).filter(each => each.length > 0)
    }

    private static PollInterval(env: NodeJS.ProcessEnv): number
    {
        const C = ControlPlaneExecutorHost
        const raw = env[C.PollIntervalEnvVar]?.trim()
        if (raw === undefined || raw === '')
        {
            return C.DefaultPollIntervalMs
        }
        const value = Number(raw)
        if (!Number.isInteger(value) || value < C.MinPollIntervalMs)
        {
            throw new ControlPlaneExecutorConfigError(C.BadIntervalPrefix + C.PollIntervalEnvVar + C.BadIntervalSuffix)
        }
        return value
    }

    private static Require(env: NodeJS.ProcessEnv, name: string): string
    {
        const value = env[name]?.trim()
        if (value === undefined || value === '')
        {
            throw new ControlPlaneExecutorConfigError(name + ControlPlaneExecutorHost.RequiredSuffix)
        }
        return value
    }

    private static ReadOr(env: NodeJS.ProcessEnv, name: string, fallback: string): string
    {
        const value = env[name]?.trim()
        return value === undefined || value === '' ? fallback : value
    }

    private static ReadFile(path: string, name: string): string
    {
        try
        {
            return readFileSync(path, 'utf8')
        }
        catch
        {
            throw new ControlPlaneExecutorConfigError(name + ControlPlaneExecutorHost.UnreadableSuffix)
        }
    }

    /** True when this module is the process entry point (not when imported by tests). */
    public static IsEntryPoint(): boolean
    {
        return process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]
    }
}

if (ControlPlaneExecutorHost.IsEntryPoint())
{
    await ControlPlaneExecutorHost.Main()
}
