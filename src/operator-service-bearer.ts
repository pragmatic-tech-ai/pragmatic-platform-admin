import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import {
    AutomationPrincipal,
    SessionClaims,
    SessionPolicy,
    SessionRecord,
    type IServiceTokenAuthenticator,
} from '@pragmatic-tech-ai/pragmatic-app-host'
import { RealmTokenVerifier, type IHttpClient } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'
import { PlatformAdminComponent } from './platform-admin-component.js'
import { OperatorRoleClaims } from './operator-sessions.js'
import { OperatorOidcSettings } from './operator-sign-in/operator-oidc-settings.js'

/**
 * Where the console verifies a realm-issued service access token: the issuer and its discovery document, the audience
 * the token must carry (the console's resource — its component name by default), and an optional private-CA bundle or
 * injected HTTP client (tests). Issuer/discovery/CA default to the operator sign-in realm (OperatorOidcSettings) when
 * that realm issues the coordinator's service account, so one realm serves both the staff sign-in and the service
 * bearer; only the audience is net-new.
 */
export class OperatorServiceBearerSettings
{
    public static readonly AudienceEnvVar = 'PRAGMATIC_ADMIN_OPERATOR_SERVICE_AUDIENCE'
    /** The console's resource: the audience a service token for this console must carry. */
    public static readonly DefaultAudience = PlatformAdminComponent.Name
    private static readonly NoText = ''

    public constructor(
        public readonly Issuer: string,
        public readonly DiscoveryUrl: string,
        public readonly Audience: string,
        public readonly CaBundleFile: string | undefined,
        public readonly Http: IHttpClient | undefined)
    {
    }

    /** The service bearer option from the environment: off (undefined) unless the operator sign-in realm is configured,
     *  since that realm is where the coordinator's service account lives. The audience is PRAGMATIC_ADMIN_OPERATOR_SERVICE_AUDIENCE
     *  or the console's component name; the issuer, discovery URL and CA bundle are the operator sign-in realm's. */
    public static Of(env: NodeJS.ProcessEnv, oidc: OperatorOidcSettings | undefined): OperatorServiceBearerSettings | undefined
    {
        if (oidc === undefined)
        {
            return undefined
        }
        const audience = OperatorServiceBearerSettings.Value(env, OperatorServiceBearerSettings.AudienceEnvVar) ?? OperatorServiceBearerSettings.DefaultAudience
        return new OperatorServiceBearerSettings(oidc.Issuer, oidc.DiscoveryUrl, audience, oidc.CaBundleFile, undefined)
    }

    private static Value(env: NodeJS.ProcessEnv, name: string): string | undefined
    {
        const value = env[name]?.trim() ?? OperatorServiceBearerSettings.NoText
        return value === OperatorServiceBearerSettings.NoText ? undefined : value
    }
}

/**
 * The console's service-token authenticator: it reads an `authorization: Bearer <jwt>` header, verifies the token as a
 * realm service access token (RFC 9068 `at+jwt`, the console's audience, ES256/RS256 on the realm's keys, 60 s skew),
 * and turns it into a transient automation SessionRecord — Subject `agent:<id>`, the operator `app_roles` the token
 * grants on this console, marked a service principal, and NO email/actor claim, so the audit names it `agent:<id>` and
 * never the owner. A request bearing no service token (no/other `authorization`, an unverifiable token, or a token
 * whose `pragmatic_principal` is not `service`) yields null, so the gate falls through to its cookie path. Only a
 * bearer that is a JWT whose JOSE header says `typ: at+jwt` is a service-token candidate and goes to the realm: the
 * edge's opaque link secret and a customer ID token are never sent there, so an unreachable staff realm cannot fail
 * their calls.
 */
export class OperatorServiceBearer implements IServiceTokenAuthenticator
{
    private static readonly TokenType = 'at+jwt'
    private static readonly ClockSkewSeconds = 60
    private static readonly AuthorizationHeader = 'authorization'
    private static readonly BearerPrefix = 'bearer '
    private static readonly ServiceValue = 'service'
    private static readonly PrincipalClaim = 'pragmatic_principal'
    private static readonly ServiceSubjectPrefix = 'service:'
    private static readonly IssuedAtClaim = 'iat'
    private static readonly ExpiresAtClaim = 'exp'
    private static readonly JwtIdClaim = 'jti'
    private static readonly MsPerSecond = 1000
    private static readonly JwtSegments = 3
    private static readonly SegmentSeparator = '.'
    private static readonly TypeHeader = 'typ'
    private static readonly MediaTypePrefix = 'application/'
    private static readonly Base64Url = 'base64url'

    private readonly verifier: RealmTokenVerifier
    private readonly resource: string

    public constructor(public readonly Settings: OperatorServiceBearerSettings)
    {
        this.resource = Settings.Audience
        this.verifier = new RealmTokenVerifier({
            Issuer: Settings.Issuer,
            DiscoveryUrl: Settings.DiscoveryUrl,
            Audience: [Settings.Audience],
            Type: OperatorServiceBearer.TokenType,
            ClockSkewSeconds: OperatorServiceBearer.ClockSkewSeconds,
            Http: Settings.Http,
            CaBundleFile: Settings.CaBundleFile,
        })
    }

    public async Authenticate(req: IncomingMessage): Promise<SessionRecord | null>
    {
        const token = OperatorServiceBearer.BearerToken(req)
        if (token === null || !OperatorServiceBearer.IsServiceTokenCandidate(token))
        {
            return null
        }
        const principal = await this.verifier.Verify(token)
        if (principal === undefined)
        {
            return null
        }
        if (principal.Claims[OperatorServiceBearer.PrincipalClaim] !== OperatorServiceBearer.ServiceValue)
        {
            return null
        }
        const clientId = principal.AuthorizedParty ?? OperatorServiceBearer.StripServicePrefix(principal.Subject)
        const roles = principal.Roles.RolesOf(this.resource)
        const claims = AutomationPrincipal.Mark(SessionClaims.From({ [OperatorRoleClaims.RoleClaim]: roles }))
        const issuedAt = OperatorServiceBearer.DateOf(principal.Claims[OperatorServiceBearer.IssuedAtClaim]) ?? new Date()
        const expiresAt = OperatorServiceBearer.DateOf(principal.Claims[OperatorServiceBearer.ExpiresAtClaim]) ?? issuedAt
        const id = typeof principal.Claims[OperatorServiceBearer.JwtIdClaim] === 'string' ? principal.Claims[OperatorServiceBearer.JwtIdClaim] as string : randomUUID()
        const policy = new SessionPolicy(Math.max(expiresAt.getTime() - issuedAt.getTime(), 0))
        return new SessionRecord(id, AutomationPrincipal.ActorFor(clientId), claims, issuedAt, expiresAt, new Date(), policy)
    }

    /** The bearer token on the `authorization` header, or null when it is absent or not a `Bearer` credential. */
    private static BearerToken(req: IncomingMessage): string | null
    {
        const header = req.headers[OperatorServiceBearer.AuthorizationHeader]
        const value = Array.isArray(header) ? header[0] : header
        if (value === undefined || !value.toLowerCase().startsWith(OperatorServiceBearer.BearerPrefix))
        {
            return null
        }
        const token = value.slice(OperatorServiceBearer.BearerPrefix.length).trim()
        return token.length === 0 ? null : token
    }

    /** True when the bearer is a JWT whose JOSE header carries `typ: at+jwt` (or `application/at+jwt`), read without
     *  verification: only such a token is worth the realm's keys. An opaque secret or another JWT type is not. */
    public static IsServiceTokenCandidate(token: string): boolean
    {
        const segments = token.split(OperatorServiceBearer.SegmentSeparator)
        if (segments.length !== OperatorServiceBearer.JwtSegments)
        {
            return false
        }
        try
        {
            const header: unknown = JSON.parse(Buffer.from(segments[0] as string, OperatorServiceBearer.Base64Url).toString())
            const type = typeof header === 'object' && header !== null ? (header as Record<string, unknown>)[OperatorServiceBearer.TypeHeader] : undefined
            if (typeof type !== 'string')
            {
                return false
            }
            const bare = type.toLowerCase().startsWith(OperatorServiceBearer.MediaTypePrefix) ? type.slice(OperatorServiceBearer.MediaTypePrefix.length) : type
            return bare.toLowerCase() === OperatorServiceBearer.TokenType
        }
        catch
        {
            return false
        }
    }

    private static StripServicePrefix(subject: string): string
    {
        return subject.startsWith(OperatorServiceBearer.ServiceSubjectPrefix) ? subject.slice(OperatorServiceBearer.ServiceSubjectPrefix.length) : subject
    }

    private static DateOf(claim: unknown): Date | undefined
    {
        return typeof claim === 'number' ? new Date(claim * OperatorServiceBearer.MsPerSecond) : undefined
    }
}
