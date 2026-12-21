import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ControlPlaneExecutorLink } from '../control-plane/control-plane-executor-link.js'
import { ControlPlaneExecutor } from './control-plane-executor.js'
import { ControlPlaneOrderVerifier } from './control-plane-order-verifier.js'
import { HttpUpgradeChannel } from './http-upgrade-channel.js'
import { PodmanHostOperations, type ControlPlaneHostTarget } from './control-plane-host-operations.js'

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
}

/**
 * The frontdoor host executor's composition root (Task 4): it reads its settings from the environment, builds the HTTP
 * channel to the admin's internal listener (under the executor link's own bearer), the order verifier (the platform
 * public signing key as the trust root, this host's id as the audience), and the Podman host operations for the
 * components it owns, then polls on a fixed interval — each pass pulling the pending orders, verifying and rolling each
 * new one with a health-gated auto-rollback. It is a `padmin`-user sibling of `platform-admin`, so it survives the
 * restart it triggers (design §5). A bad setting fails the start loudly before the first pass, never mid-roll. Nothing
 * runs until the executor is enrolled and the unit is started (Task 5, owner go); the admin's routes are absent and the
 * signed intents simply sit pending until then.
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
    // Per-component host target settings. platform-admin is the only component for now (edge/ledger follow once proven).
    public static readonly QuadletEnvVar = 'PRAGMATIC_EXECUTOR_PLATFORM_ADMIN_QUADLET'
    public static readonly UnitEnvVar = 'PRAGMATIC_EXECUTOR_PLATFORM_ADMIN_UNIT'
    public static readonly PostgresContainerEnvVar = 'PRAGMATIC_EXECUTOR_PLATFORM_ADMIN_POSTGRES_CONTAINER'
    public static readonly DatabaseEnvVar = 'PRAGMATIC_EXECUTOR_PLATFORM_ADMIN_DATABASE'
    public static readonly DumpDirEnvVar = 'PRAGMATIC_EXECUTOR_PLATFORM_ADMIN_DUMP_DIR'
    public static readonly HealthUrlEnvVar = 'PRAGMATIC_EXECUTOR_PLATFORM_ADMIN_HEALTH_URL'

    private static readonly DefaultAdminUrl = 'http://127.0.0.1:7001'
    private static readonly DefaultHealthUrl = 'http://127.0.0.1:7000/healthz'
    private static readonly DefaultUnit = 'platform-admin'
    private static readonly DefaultPostgresContainer = 'platform-admin-postgres'
    private static readonly DefaultDatabase = 'platform_admin'
    private static readonly DefaultDumpDir = '/var/lib/padmin'
    private static readonly DefaultPollIntervalMs = 15_000
    private static readonly MinPollIntervalMs = 1_000
    private static readonly ComponentSeparator = ','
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
        const host = new PodmanHostOperations(config.Targets)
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
        const components = C.Components(env)
        const targets = new Map<string, ControlPlaneHostTarget>()
        if (components.includes(C.PlatformAdminComponent))
        {
            targets.set(C.PlatformAdminComponent, {
                QuadletPath: C.Require(env, C.QuadletEnvVar),
                Unit: C.ReadOr(env, C.UnitEnvVar, C.DefaultUnit),
                PostgresContainer: C.ReadOr(env, C.PostgresContainerEnvVar, C.DefaultPostgresContainer),
                Database: C.ReadOr(env, C.DatabaseEnvVar, C.DefaultDatabase),
                DumpDirectory: C.ReadOr(env, C.DumpDirEnvVar, C.DefaultDumpDir),
                HealthUrl: C.ReadOr(env, C.HealthUrlEnvVar, C.DefaultHealthUrl),
            })
        }
        return {
            AdminUrl: C.ReadOr(env, C.AdminUrlEnvVar, C.DefaultAdminUrl),
            SecretFile: secretFile,
            TrustRootPem: trustRootPem,
            HostId: hostId,
            Components: components,
            PollIntervalMs: C.PollInterval(env),
            Targets: targets,
        }
    }

    private static Components(env: NodeJS.ProcessEnv): readonly string[] {
        const raw = env[ControlPlaneExecutorHost.ComponentsEnvVar]?.trim()
        if (raw === undefined || raw === '')
        {
            return [ControlPlaneExecutorHost.PlatformAdminComponent]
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
