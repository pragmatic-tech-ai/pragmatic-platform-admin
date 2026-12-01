/** The few environment and path conventions the console's composition shares (its own copy: the console no longer composes a tenant plane). */
export class ConsoleEnv
{
    /** The first host port an environment is offered. */
    public static readonly EnvPortFloor = 8100
    /** The master key file's name inside the data root. */
    public static readonly MasterKeyFileName = 'master.key'
    public static readonly ParentSegment = '..'
    public static readonly DistSegment = 'dist'
    public static readonly MaxPort = 65535
    private static readonly TrueToken = 'true'
    private static readonly OneToken = '1'

    /** Pure: whether an env flag is set to true (`true` or `1`, exactly). */
    public static ReadsTrue(raw: string | undefined): boolean
    {
        return raw === ConsoleEnv.TrueToken || raw === ConsoleEnv.OneToken
    }
}
