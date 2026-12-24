/**
 * What the platform keeps in its sealed store for a tenant's in-hive IdP target: the admin bearer token and cluster CA
 * handed over by the serving hive, plus the handover's rotation number so a replayed older handover never overwrites a
 * newer stored one. The store seals the whole value under the master key; this is only its plaintext shape. The admin
 * token and CA are never logged.
 */
export class StoredIdpTarget
{
    private static readonly RotationKey = 'rotation'
    private static readonly AdminTokenKey = 'adminToken'
    private static readonly CaKey = 'ca'
    private static readonly Utf8 = 'utf8'

    public constructor(
        public readonly Rotation: number,
        public readonly AdminToken: string,
        public readonly Ca: string)
    {
    }

    public static Parse(bytes: Buffer): StoredIdpTarget
    {
        const S = StoredIdpTarget
        const parsed: unknown = JSON.parse(bytes.toString(S.Utf8))
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
        {
            throw new StoredIdpTargetUnreadableError()
        }
        const record = parsed as Record<string, unknown>
        const rotation = record[S.RotationKey]
        const adminToken = record[S.AdminTokenKey]
        const ca = record[S.CaKey]
        if (typeof rotation !== 'number' || !Number.isSafeInteger(rotation) || typeof adminToken !== 'string' || adminToken === '' || typeof ca !== 'string' || ca === '')
        {
            throw new StoredIdpTargetUnreadableError()
        }
        return new StoredIdpTarget(rotation, adminToken, ca)
    }

    public ToBytes(): Buffer
    {
        const S = StoredIdpTarget
        return Buffer.from(JSON.stringify({ [S.RotationKey]: this.Rotation, [S.AdminTokenKey]: this.AdminToken, [S.CaKey]: this.Ca }), S.Utf8)
    }
}

/** A stored IdP target is present but does not read as one (a corrupt or legacy value). Carries a fixed message, never content. */
export class StoredIdpTargetUnreadableError extends Error
{
    public static readonly DefaultMessage = 'The stored tenant IdP target could not be read.'
    public constructor()
    {
        super(StoredIdpTargetUnreadableError.DefaultMessage)
        this.name = 'StoredIdpTargetUnreadableError'
    }
}
