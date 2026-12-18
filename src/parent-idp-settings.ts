/**
 * Where the control plane reaches the public/parent IdP's `/_admin` to register per-tenant broker clients at signup
 * (federated-parent IdP, tasks T-B2/T-B5): the parent IdP's admin base URL (its mesh-only `/_admin` vhost), the file
 * holding the dedicated admin bearer token, the file with the CA that endpoint's TLS is trusted against, the parent
 * realm clients are registered under (`central` today; a per-org parent realm once T-B1 flips the registration realm),
 * the public browser-facing issuer base the tenant realm delegates human sign-in to (the issuer the hive is given is
 * `<IssuerBase>/realms/<Realm>`, so it always names the realm the broker client is registered in), and the parent
 * operator group that maps to the tenant `admin` role. Unset (no admin URL), the seam is off and provisioning registers
 * no broker client and delivers no parent link.
 */
export class ParentIdpSettings
{
    public static readonly AdminUrlEnvVar = 'PRAGMATIC_ADMIN_PARENT_IDP_ADMIN_URL'
    public static readonly AdminTokenFileEnvVar = 'PRAGMATIC_ADMIN_PARENT_IDP_ADMIN_TOKEN_FILE'
    public static readonly CaFileEnvVar = 'PRAGMATIC_ADMIN_PARENT_IDP_CA_FILE'
    public static readonly HiveIdpZoneEnvVar = 'PRAGMATIC_ADMIN_PARENT_IDP_HIVE_IDP_ZONE'
    public static readonly RealmEnvVar = 'PRAGMATIC_ADMIN_PARENT_IDP_REALM'
    public static readonly IssuerBaseEnvVar = 'PRAGMATIC_ADMIN_PARENT_IDP_ISSUER_BASE'
    public static readonly OperatorGroupEnvVar = 'PRAGMATIC_ADMIN_PARENT_IDP_OPERATOR_GROUP'
    public static readonly GroupsClaimEnvVar = 'PRAGMATIC_ADMIN_PARENT_IDP_GROUPS_CLAIM'
    public static readonly DefaultRealm = 'central'
    public static readonly DefaultHiveIdpZone = 'hives.pragmatic-tech.ai'
    public static readonly DefaultOperatorGroup = '/operators'

    private static readonly PartialMessage =
        'PRAGMATIC_ADMIN_PARENT_IDP_ADMIN_URL is set, so the parent-IdP seam is on; it also needs ' +
        'PRAGMATIC_ADMIN_PARENT_IDP_ADMIN_TOKEN_FILE, PRAGMATIC_ADMIN_PARENT_IDP_CA_FILE and ' +
        'PRAGMATIC_ADMIN_PARENT_IDP_ISSUER_BASE'
    private static readonly BadIssuerBaseMessage =
        'PRAGMATIC_ADMIN_PARENT_IDP_ISSUER_BASE must be an https URL with no trailing slash (the parent IdP\'s public base)'
    private static readonly IssuerBasePattern = /^https:\/\/[\x21-\x7e]{3,2040}$/

    public constructor(
        public readonly AdminUrl: string,
        public readonly AdminTokenFile: string,
        public readonly CaFile: string,
        public readonly HiveIdpZone: string,
        public readonly Realm: string,
        public readonly IssuerBase: string,
        public readonly OperatorGroup: string,
        public readonly GroupsClaim: string | undefined)
    {
    }

    /**
     * The settings when the admin URL is set (the seam is on), with the token file, CA file and issuer base required
     * alongside it; undefined when the admin URL is unset (the seam is off). A partial configuration refuses the start
     * rather than running an admin URL with no credential, no pinned CA, or no issuer to hand the hive.
     */
    public static Of(env: NodeJS.ProcessEnv): ParentIdpSettings | undefined
    {
        const adminUrl = ParentIdpSettings.Read(env, ParentIdpSettings.AdminUrlEnvVar)
        if (adminUrl === undefined)
        {
            return undefined
        }
        const tokenFile = ParentIdpSettings.Read(env, ParentIdpSettings.AdminTokenFileEnvVar)
        const caFile = ParentIdpSettings.Read(env, ParentIdpSettings.CaFileEnvVar)
        const issuerBase = ParentIdpSettings.Read(env, ParentIdpSettings.IssuerBaseEnvVar)
        if (tokenFile === undefined || caFile === undefined || issuerBase === undefined)
        {
            throw new Error(ParentIdpSettings.PartialMessage)
        }
        if (!ParentIdpSettings.IssuerBasePattern.test(issuerBase) || issuerBase.endsWith('/'))
        {
            throw new Error(ParentIdpSettings.BadIssuerBaseMessage)
        }
        const hiveIdpZone = ParentIdpSettings.Read(env, ParentIdpSettings.HiveIdpZoneEnvVar) ?? ParentIdpSettings.DefaultHiveIdpZone
        return new ParentIdpSettings(
            adminUrl,
            tokenFile,
            caFile,
            hiveIdpZone,
            ParentIdpSettings.Read(env, ParentIdpSettings.RealmEnvVar) ?? ParentIdpSettings.DefaultRealm,
            issuerBase,
            ParentIdpSettings.Read(env, ParentIdpSettings.OperatorGroupEnvVar) ?? ParentIdpSettings.DefaultOperatorGroup,
            ParentIdpSettings.Read(env, ParentIdpSettings.GroupsClaimEnvVar))
    }

    private static Read(env: NodeJS.ProcessEnv, name: string): string | undefined
    {
        const value = env[name]?.trim() ?? ''
        return value === '' ? undefined : value
    }
}
