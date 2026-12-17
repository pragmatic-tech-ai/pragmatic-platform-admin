/**
 * Where the console reaches the clients ledger's internal API to register a tenant's commercial record on create: the
 * ledger's base URL and the file holding the shared register-tenant link secret. Unset, the link is off and a created
 * tenant is not registered in the ledger.
 */
export class LedgerSettings
{
    public static readonly BaseUrlEnvVar = 'PRAGMATIC_ADMIN_LEDGER_BASE_URL'
    public static readonly SecretFileEnvVar = 'PRAGMATIC_ADMIN_LEDGER_SECRET_FILE'

    public constructor(public readonly BaseUrl: string, public readonly SecretFile: string)
    {
    }

    /** The settings when both the base URL and the secret file are set; undefined when the link is off. */
    public static Of(env: NodeJS.ProcessEnv): LedgerSettings | undefined
    {
        const baseUrl = LedgerSettings.Read(env, LedgerSettings.BaseUrlEnvVar)
        const secretFile = LedgerSettings.Read(env, LedgerSettings.SecretFileEnvVar)
        return baseUrl === undefined || secretFile === undefined ? undefined : new LedgerSettings(baseUrl, secretFile)
    }

    private static Read(env: NodeJS.ProcessEnv, name: string): string | undefined
    {
        const value = env[name]?.trim() ?? ''
        return value === '' ? undefined : value
    }
}
