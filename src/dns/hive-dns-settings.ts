import { isIP } from 'node:net'
import { existsSync } from 'node:fs'

/** A hive DNS setting is wrong: names the setting, never a value. */
export class HiveDnsSettingError extends Error
{
    private static readonly ErrorName = 'HiveDnsSettingError'
    private static readonly Separator = ': '

    public constructor(setting: string, reason: string)
    {
        super(setting + HiveDnsSettingError.Separator + reason)
        this.name = HiveDnsSettingError.ErrorName
    }
}

/**
 * The hive zone's DNS settings (C5.2): the zone-scoped Cloudflare token (a mounted file), the zone id and the address
 * relayed names point at (the frontdoor's). All three or none: none leaves hive DNS and the ACME challenge answers off
 * (a start warning says so); a part of them refuses the start.
 */
export class HiveDnsSettings
{
    public static readonly TokenFileEnvVar = 'PRAGMATIC_ADMIN_CLOUDFLARE_TOKEN_FILE'
    public static readonly ZoneIdEnvVar = 'PRAGMATIC_ADMIN_HIVES_ZONE_ID'
    public static readonly RelayAddressEnvVar = 'PRAGMATIC_ADMIN_RELAY_ADDRESS'
    public static readonly OffWarning = 'Hive DNS is off: PRAGMATIC_ADMIN_CLOUDFLARE_TOKEN_FILE, PRAGMATIC_ADMIN_HIVES_ZONE_ID and PRAGMATIC_ADMIN_RELAY_ADDRESS are not set, so hive subdomain records are not published and no ACME DNS-01 challenge is answered.'
    private static readonly ZoneIdPattern = /^[a-f0-9]{32}$/
    private static readonly Missing = 'is required with the other hive DNS settings'
    private static readonly NotFound = 'names no file'
    private static readonly BadZone = 'must be a Cloudflare zone id (32 hex digits)'
    private static readonly BadAddress = 'must be an IP address'

    private constructor(public readonly TokenFile: string, public readonly ZoneId: string, public readonly RelayAddress: string)
    {
    }

    /** The settings, or undefined when none of the three is set. */
    public static Of(env: NodeJS.ProcessEnv): HiveDnsSettings | undefined
    {
        const H = HiveDnsSettings
        const tokenFile = env[H.TokenFileEnvVar]?.trim() ?? ''
        const zoneId = env[H.ZoneIdEnvVar]?.trim() ?? ''
        const relayAddress = env[H.RelayAddressEnvVar]?.trim() ?? ''
        if (tokenFile === '' && zoneId === '' && relayAddress === '')
        {
            return undefined
        }
        for (const [name, value] of [[H.TokenFileEnvVar, tokenFile], [H.ZoneIdEnvVar, zoneId], [H.RelayAddressEnvVar, relayAddress]] as const)
        {
            if (value === '')
            {
                throw new HiveDnsSettingError(name, H.Missing)
            }
        }
        if (!existsSync(tokenFile))
        {
            throw new HiveDnsSettingError(H.TokenFileEnvVar, H.NotFound)
        }
        if (!H.ZoneIdPattern.test(zoneId))
        {
            throw new HiveDnsSettingError(H.ZoneIdEnvVar, H.BadZone)
        }
        if (isIP(relayAddress) === 0)
        {
            throw new HiveDnsSettingError(H.RelayAddressEnvVar, H.BadAddress)
        }
        return new HiveDnsSettings(tokenFile, zoneId, relayAddress)
    }
}
