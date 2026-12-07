import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

/**
 * Ties a staff sign-in's callback to the browser that began it (login CSRF): begin sets a short-lived cookie holding
 * the SHA-256 of the flow's state (HttpOnly, SameSite=Lax so it travels on the realm's redirect back, scoped to
 * /auth/oidc, Secure as the console's cookies are); the callback completes only when the cookie's digest matches the
 * state it carries, and clears it. A callback link sent to someone else's browser has no matching cookie and fails.
 * The state itself never sits in the cookie.
 *
 * A sign-in begun from a deep link also carries where to return (an own-origin path the begin admitted) in the same
 * cookie, beside the digest: `<digest>.<base64url(path)>.<mac>`, the mac an HMAC-SHA256 of the path keyed by the flow's
 * state (per flow, known only to this browser's flow and the realm). The mac keeps a cookie bound to one flow from
 * carrying a path that flow did not begin with: the callback takes the path only when its mac verifies, and a tampered
 * or garbled path is simply no return (the sign-in lands on its default) that never fails the binding itself. It is
 * not the open-redirect guard: the callback re-admits the path with the same policy as the begin. The path never
 * travels to the realm.
 */
export class OidcFlowBinding
{
    public static readonly CookieName = 'cp_oidc_flow'
    private static readonly HashAlgorithm = 'sha256'
    private static readonly PartSeparator = '.'
    private static readonly MacContext = 'cp_oidc_flow return\n'
    private static readonly Utf8 = 'utf8'
    private static readonly Base64UrlShape = /^[A-Za-z0-9_-]+$/
    private static readonly ReturnParts = 3
    private static readonly Encoding = 'base64url'
    private static readonly LifetimeSeconds = 600
    private static readonly CookiePath = '/auth/oidc'
    private static readonly AttributeSeparator = '; '
    private static readonly PairSeparator = ';'
    private static readonly ValueSeparator = '='
    private static readonly HttpOnly = 'HttpOnly'
    private static readonly SameSiteLax = 'SameSite=Lax'
    private static readonly Secure = 'Secure'
    private static readonly PathPrefix = 'Path='
    private static readonly MaxAgePrefix = 'Max-Age='
    private static readonly Cleared = ''
    private static readonly ExpiredMaxAge = 0

    public constructor(private readonly secure: boolean)
    {
    }

    /** The Set-Cookie value that binds the flow of `state` to this browser, with the path to return to when given. */
    public Bind(state: string, returnTo?: string): string
    {
        const B = OidcFlowBinding
        const digest = B.Digest(state)
        const value = returnTo === undefined ? digest
            : [digest, Buffer.from(returnTo, B.Utf8).toString(B.Encoding), B.Mac(state, returnTo)].join(B.PartSeparator)
        return this.Cookie(value, B.LifetimeSeconds)
    }

    /** The Set-Cookie value that removes the binding. */
    public Clearing(): string
    {
        return this.Cookie(OidcFlowBinding.Cleared, OidcFlowBinding.ExpiredMaxAge)
    }

    /** Whether the request carries the binding of `state` (constant-time compare). */
    public Matches(req: IncomingMessage, state: string): boolean
    {
        const presented = OidcFlowBinding.Presented(req)
        if (presented === undefined)
        {
            return false
        }
        // Only the digest binds the flow: whatever follows it (the return path) never decides the binding.
        return OidcFlowBinding.SameText(presented.split(OidcFlowBinding.PartSeparator)[0], OidcFlowBinding.Digest(state))
    }

    /** The return path bound with the flow of `state`, when the request carries one whose mac verifies; else undefined
     *  (no return, or a tampered or garbled one). It is not admitted here: the caller re-admits it. */
    public ReturnOf(req: IncomingMessage, state: string): string | undefined
    {
        const B = OidcFlowBinding
        const parts = B.Presented(req)?.split(B.PartSeparator)
        if (parts === undefined || parts.length !== B.ReturnParts || !B.Base64UrlShape.test(parts[1]))
        {
            return undefined
        }
        const path = Buffer.from(parts[1], B.Encoding).toString(B.Utf8)
        return B.SameText(parts[2], B.Mac(state, path)) ? path : undefined
    }

    private Cookie(value: string, maxAge: number): string
    {
        const B = OidcFlowBinding
        const parts = [B.CookieName + B.ValueSeparator + value, B.PathPrefix + B.CookiePath, B.MaxAgePrefix + maxAge, B.HttpOnly, B.SameSiteLax]
        if (this.secure)
        {
            parts.push(B.Secure)
        }
        return parts.join(B.AttributeSeparator)
    }

    private static Presented(req: IncomingMessage): string | undefined
    {
        const B = OidcFlowBinding
        const header = req.headers.cookie
        if (typeof header !== 'string')
        {
            return undefined
        }
        for (const pair of header.split(B.PairSeparator))
        {
            const at = pair.indexOf(B.ValueSeparator)
            if (at > 0 && pair.slice(0, at).trim() === B.CookieName)
            {
                const value = pair.slice(at + 1).trim()
                return value.length === 0 ? undefined : value
            }
        }
        return undefined
    }

    private static Digest(state: string): string
    {
        return createHash(OidcFlowBinding.HashAlgorithm).update(state).digest(OidcFlowBinding.Encoding)
    }

    /** The return path's mac, keyed by the flow's state (domain-separated from the digest). */
    private static Mac(state: string, path: string): string
    {
        const B = OidcFlowBinding
        return createHmac(B.HashAlgorithm, state).update(B.MacContext + path, B.Utf8).digest(B.Encoding)
    }

    /** Constant-time equality of two texts (false on a length mismatch). */
    private static SameText(actual: string, expected: string): boolean
    {
        const a = Buffer.from(actual)
        const e = Buffer.from(expected)
        return a.length === e.length && timingSafeEqual(a, e)
    }
}
