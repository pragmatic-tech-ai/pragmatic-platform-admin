/**
 * Whether this admin has no infrastructure backend at all (`none`: operations on hives go through signed intents, C3.4) or
 * pushes to registered clusters on our machines over the mesh (`hosted`: SaaS hives, D30). The platform never runs a
 * Docker engine or a cluster of its own.
 */
export enum InfraTargetMode
{
    None = 'none',
    Hosted = 'hosted'
}

/** The retired `local` value (the laptop's Docker and kind): recognised only to be refused, naming its replacement. */
export class LocalInfraTargetRefusedError extends Error
{
    private static readonly ErrorName = 'LocalInfraTargetRefusedError'
    private static readonly MessageText = '=local is retired: this admin runs no Docker engine or cluster of its own; place a hive on a host through the host agent (hosted), or leave it unset (none)'

    public constructor(envVar: string)
    {
        super(envVar + LocalInfraTargetRefusedError.MessageText)
        this.name = LocalInfraTargetRefusedError.ErrorName
    }
}

/** Reads PRAGMATIC_ADMIN_INFRA_TARGET. Unset or blank is `none`; the retired `local` refuses the start. */
export class InfraTargetModes
{
    public static readonly EnvVar = 'PRAGMATIC_ADMIN_INFRA_TARGET'
    private static readonly RetiredLocal = 'local'
    private static readonly BadValueSuffix = ' must be one of: '
    private static readonly ListSeparator = ', '

    public static Parse(env: NodeJS.ProcessEnv): InfraTargetMode
    {
        const raw = env[InfraTargetModes.EnvVar]?.trim().toLowerCase() ?? ''
        if (raw === '')
        {
            return InfraTargetMode.None
        }
        if (raw === InfraTargetModes.RetiredLocal)
        {
            throw new LocalInfraTargetRefusedError(InfraTargetModes.EnvVar)
        }
        const mode = Object.values(InfraTargetMode).find(m => m === raw)
        if (mode === undefined)
        {
            throw new Error(InfraTargetModes.EnvVar + InfraTargetModes.BadValueSuffix + Object.values(InfraTargetMode).join(InfraTargetModes.ListSeparator))
        }
        return mode
    }
}
