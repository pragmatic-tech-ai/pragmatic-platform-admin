/**
 * Canonical JSON bytes: a value serialised with every object's keys in `Array.prototype.sort` order, recursively, so
 * semantically-equal values always produce byte-identical output. A group item's body is frozen this way on the server
 * so the group digest is stable across the queue and any later redeem regardless of the transport's key order. Mirrors
 * the automation client's own canonical form.
 */
export class CanonicalJson
{
    private static readonly Utf8 = 'utf8'

    /** The canonical UTF-8 bytes of an already-parsed JSON value. */
    public static Bytes(value: unknown): Buffer
    {
        return Buffer.from(JSON.stringify(CanonicalJson.Sort(value)), CanonicalJson.Utf8)
    }

    private static Sort(value: unknown): unknown
    {
        if (Array.isArray(value))
        {
            return value.map(item => CanonicalJson.Sort(item))
        }
        if (value !== null && typeof value === 'object')
        {
            const source = value as Record<string, unknown>
            const sorted: Record<string, unknown> = {}
            for (const key of Object.keys(source).sort())
            {
                sorted[key] = CanonicalJson.Sort(source[key])
            }
            return sorted
        }
        return value
    }
}
