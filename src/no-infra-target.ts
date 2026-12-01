import { HiveOrchestratorFactory, UnsupportedBackendError, type IHiveOrchestrator, type IdpRecord, type IdpWorkloadRequest, type IdpWorkloadResult, type IIdpWorkloadDriver, type HiveRecord, type EnvRuntimeContext, type EnvEndpoint, type IEnvironmentRuntime, type IContainerProbe, type EnvDefinition, type ILogProcess } from '@pragmatic-tech-ai/pragmatic-tenant-plane'

/** The one sentence every refusal in `PRAGMATIC_ADMIN_INFRA_TARGET=none` mode says (D28 interim). */
export class NoInfraTarget
{
    public static readonly Message = 'no Docker/cluster target configured'
}

/** An operation needed a Docker engine or a cluster, and this admin has no target for either. */
export class NoInfraTargetError extends Error
{
    private static readonly ErrorName = 'NoInfraTargetError'

    public constructor()
    {
        super(NoInfraTarget.Message)
        this.name = NoInfraTargetError.ErrorName
    }
}

/**
 * The orchestrator-side refusal. It is an UnsupportedBackendError, so the paths that already treat an undrivable hive
 * as a no-op (rollout push, cluster destroy, environment endpoints) keep doing so; its message is the plain sentence.
 */
export class NoInfraTargetBackendError extends UnsupportedBackendError
{
    private static readonly BackendErrorName = 'NoInfraTargetBackendError'

    public constructor(hive: HiveRecord)
    {
        super(hive.cluster.backend, hive.cluster.mode)
        this.message = NoInfraTarget.Message
        this.name = NoInfraTargetBackendError.BackendErrorName
    }
}

/** Drives no hive (`PRAGMATIC_ADMIN_INFRA_TARGET=none`): every hive is refused before kubectl is ever spawned. */
export class NoInfraTargetOrchestrators extends HiveOrchestratorFactory
{
    public override For(hive: HiveRecord): IHiveOrchestrator
    {
        throw new NoInfraTargetBackendError(hive)
    }
}

/** Launches no per-tenant IdP container: there is no Docker engine to run it on. */
export class NoTargetIdpDriver implements IIdpWorkloadDriver
{
    public EnsureRunning(_request: IdpWorkloadRequest): Promise<IdpWorkloadResult>
    {
        return Promise.reject(new NoInfraTargetError())
    }

    public async Discard(_record: IdpRecord): Promise<void>
    {
    }
}

/**
 * The host slot of the environment runtime resolver. The platform runs no host environment: nothing is running, stop and
 * teardown pass (there is nothing to stop), and every verb that would bring one up or read its output says there is no
 * target. An environment on a Hosted hive goes through the in-cluster runtime, never through this one.
 */
export class NoTargetEnvironmentRuntime implements IEnvironmentRuntime, IContainerProbe
{
    public PublishesHostPort(): boolean
    {
        return false
    }

    public EnsureImage(_def: EnvDefinition): Promise<boolean>
    {
        return Promise.reject(new NoInfraTargetError())
    }

    public BuildCommand(): string
    {
        throw new NoInfraTargetError()
    }

    public Prepare(_ctx: EnvRuntimeContext): Promise<void>
    {
        return Promise.reject(new NoInfraTargetError())
    }

    public BringUp(_ctx: EnvRuntimeContext): Promise<EnvEndpoint>
    {
        return Promise.reject(new NoInfraTargetError())
    }

    public WaitHealthy(_ctx: EnvRuntimeContext): Promise<void>
    {
        return Promise.reject(new NoInfraTargetError())
    }

    public Start(_ctx: EnvRuntimeContext): Promise<EnvEndpoint>
    {
        return Promise.reject(new NoInfraTargetError())
    }

    public async Stop(_ctx: EnvRuntimeContext): Promise<void>
    {
    }

    public async Teardown(_ctx: EnvRuntimeContext, _removeData: boolean): Promise<void>
    {
    }

    public async RemoveVolume(_ctx: EnvRuntimeContext): Promise<void>
    {
    }

    public Logs(_ctx: EnvRuntimeContext): Promise<string>
    {
        return Promise.reject(new NoInfraTargetError())
    }

    public LogStream(_ctx: EnvRuntimeContext, _onData: (chunk: string) => void): ILogProcess
    {
        throw new NoInfraTargetError()
    }

    public async Probe(_ctx: EnvRuntimeContext): Promise<boolean>
    {
        return false
    }

    public async Running(_containerName: string): Promise<boolean>
    {
        return false
    }
}
