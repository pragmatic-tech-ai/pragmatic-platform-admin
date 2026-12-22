import { X509Certificate } from 'node:crypto'
import { ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import { IdpAdminClient } from './tenant-plane/index.js'
import { ParentIdpProvisioner, type IParentIdpProvisioner } from './parent-idp-provisioner.js'
import { ParentIdpSettings } from './parent-idp-settings.js'

/**
 * An explicit, per-call parent IdP target (federated-parent IdP, per-call target): the admin URL, public issuer base, pinned
 * CA and admin bearer token of ONE parent, supplied with a governed request in place of the control plane's own configured
 * parent (`ParentIdpSettings.Of(env)`). It lets the shipped provisioning code run unchanged against a throwaway parent IdP
 * (the e2e harness's per-run one) without touching the control plane's configuration or the production parent.
 *
 * Built only by `Parse`, which validates the shape; whether a target may actually be USED is `ParentTargetPolicy`'s call.
 */
export class ParentTarget
{
    private static readonly HttpsProtocol = 'https:'
    private static readonly TrailingSlashes = /\/+$/
    private static readonly TrailingRootDot = /\.$/
    private static readonly PemMarker = '-----BEGIN CERTIFICATE-----'
    private static readonly CertPattern = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g
    private static readonly MaxUrlLength = 2048
    private static readonly MaxTokenLength = 4096
    private static readonly MaxCaLength = 32768
    public static readonly CaUnreadableMessage = 'The pinned CA could not be parsed as a certificate; supply the PEM of the parent IdP\'s self-signed public root.'
    public static readonly CaNotRootMessage = 'The pinned CA must be the parent IdP\'s self-signed public root certificate (e.g. ISRG Root X1), not the served leaf/intermediate chain, which Node\'s TLS cannot anchor.'
    public static readonly AdminUrlField = 'adminUrl'
    public static readonly PublicIssuerBaseField = 'publicIssuerBase'
    public static readonly AdminTokenField = 'adminToken'
    public static readonly CaField = 'ca'

    private constructor(
        /** The parent IdP's `/_admin` base (https, no credentials, query or fragment). */
        public readonly AdminUrl: string,
        /** The parent IdP's public browser-facing issuer base (https), without a trailing slash. */
        public readonly PublicIssuerBase: string,
        /** The bearer token the control plane authenticates to the parent's `/_admin` with. Never logged or echoed. */
        public readonly AdminToken: string,
        /** The PEM CA the parent's admin TLS is pinned against. */
        public readonly Ca: string)
    {
    }

    /**
     * The target named by a request's two parts: `target` (`adminUrl`, `publicIssuerBase` — shown to the approver) and
     * `credential` (`adminToken`, `ca` — masked in the approval preview). undefined when either is absent or malformed: a URL
     * that is not https, that carries credentials, a query or a fragment, an empty token, or a CA that is not PEM.
     */
    public static Parse(target: unknown, credential: unknown): ParentTarget | undefined
    {
        if (!ParentTarget.IsRecord(target) || !ParentTarget.IsRecord(credential))
        {
            return undefined
        }
        const adminUrl = ParentTarget.HttpsUrl(target[ParentTarget.AdminUrlField])
        const issuerBase = ParentTarget.HttpsUrl(target[ParentTarget.PublicIssuerBaseField])
        const token = credential[ParentTarget.AdminTokenField]
        const ca = credential[ParentTarget.CaField]
        if (adminUrl === undefined || issuerBase === undefined
            || typeof token !== 'string' || token.length === 0 || token.length > ParentTarget.MaxTokenLength
            || typeof ca !== 'string' || ca.length > ParentTarget.MaxCaLength || !ca.includes(ParentTarget.PemMarker))
        {
            return undefined
        }
        return new ParentTarget(adminUrl.href.replace(ParentTarget.TrailingSlashes, ''), issuerBase.href.replace(ParentTarget.TrailingSlashes, ''), token, ca)
    }

    /** The lower-cased hostnames this target reaches: its admin URL's and its issuer base's. */
    public Hosts(): readonly string[]
    {
        return [ParentTarget.HostOf(this.AdminUrl), ParentTarget.HostOf(this.PublicIssuerBase)].filter((h): h is string => h !== undefined)
    }

    /**
     * Why the pinned CA cannot serve as the parent's TLS trust anchor, or undefined when it holds at least one self-signed
     * root. Node's `https.Agent({ ca })` trusts only a self-signed root; the IdP's SERVED chain (leaf → intermediate → a
     * cross-signed root whose issuer is a different root — e.g. ISRG Root X2 cross-signed by X1) carries no self-signed
     * anchor and fails the handshake with UNABLE_TO_GET_ISSUER_CERT, though curl, which walks to a system root, accepts it.
     * So the pinned CA must be the self-signed public root (ISRG Root X1), not the served chain. Preflighted here to give a
     * clear 400 instead of an opaque 502 at request time.
     */
    public CaRootIssue(): string | undefined
    {
        const certs = this.Ca.match(ParentTarget.CertPattern)
        if (certs === null)
        {
            return ParentTarget.CaUnreadableMessage
        }
        for (const pem of certs)
        {
            let cert: X509Certificate
            try
            {
                cert = new X509Certificate(pem)
            }
            catch
            {
                return ParentTarget.CaUnreadableMessage
            }
            // A self-signed root is its own issuer and verifies under its own public key — the one shape Node can anchor.
            if (cert.checkIssued(cert) && cert.verify(cert.publicKey))
            {
                return undefined
            }
        }
        return ParentTarget.CaNotRootMessage
    }

    /** The lower-cased hostname of a URL (a trailing root dot dropped); undefined when it does not parse. */
    public static HostOf(url: string): string | undefined
    {
        try
        {
            return new URL(url).hostname.toLowerCase().replace(ParentTarget.TrailingRootDot, '')
        }
        catch
        {
            return undefined
        }
    }

    private static HttpsUrl(value: unknown): URL | undefined
    {
        if (typeof value !== 'string' || value.length === 0 || value.length > ParentTarget.MaxUrlLength)
        {
            return undefined
        }
        let url: URL
        try
        {
            url = new URL(value)
        }
        catch
        {
            return undefined
        }
        const clean = url.protocol === ParentTarget.HttpsProtocol && url.hostname !== '' && url.username === '' && url.password === '' && url.search === '' && url.hash === ''
        return clean ? url : undefined
    }

    private static IsRecord(value: unknown): value is Record<string, unknown>
    {
        return typeof value === 'object' && value !== null && !Array.isArray(value)
    }
}

/**
 * Whether a per-call parent target may be used (the load-bearing safety invariants of the override):
 *  1. it is accepted ONLY for a disposable tenant, and the required disposability is per capability (`AllowsTag`): a churn
 *     action (register a login client, seed a principal, reset the owner password, born a tenant) needs `temporary`; a
 *     delete action (deregister a broker or login client, tear a principal down) needs `teardown`. A `production` tenant is
 *     never disposable, whatever else it carries. So the override can only ever act for a throwaway tenant — a production
 *     or untagged tenant always uses the control plane's own configured parent;
 *  2. it is barred from the production parent (`IsProduction`): a target whose admin URL OR issuer base is on a host the
 *     control plane's configuration, or the built-in default, names as the production parent is refused, so the override
 *     can never be used to write into prod.
 * The production hosts are compared by hostname (case-insensitive, port and path ignored), so a different port, path or
 * casing on the production host does not slip past.
 */
export class ParentTargetPolicy
{
    private readonly productionHosts: ReadonlySet<string>

    public constructor(productionUrls: readonly string[])
    {
        this.productionHosts = new Set(productionUrls.map(url => ParentTarget.HostOf(url)).filter((h): h is string => h !== undefined))
    }

    /** Whether the tenant's tags make it disposable for an action needing `required` — `temporary` for a churn/mutate
     *  action, `teardown` for a delete action: it carries that tag and is never `production` (production is never disposable). */
    public static AllowsTag(tags: readonly ObjectTag[] | undefined, required: ObjectTag): boolean
    {
        return tags !== undefined && tags.includes(required) && !tags.includes(ObjectTag.Production)
    }

    /** Whether the target reaches a production parent host (by its admin URL or its issuer base). */
    public IsProduction(target: ParentTarget): boolean
    {
        return target.Hosts().some(host => this.productionHosts.has(host))
    }
}

/**
 * Resolves a per-call `ParentTarget` to a provisioner: the same `ParentIdpProvisioner` the control plane's own seam uses,
 * over an `IdpAdminClient` for the supplied admin URL, token and CA — so the shipped provisioning code (org realm, broker
 * client, two-tier groups, operator seed and teardown) runs unchanged against the supplied parent. Group naming and the hive
 * IdP zone come from the control plane's own configuration; only the parent's location and credential are per-call.
 */
export class ParentIdpTargets
{
    public constructor(
        public readonly Policy: ParentTargetPolicy,
        private readonly build: (target: ParentTarget) => IParentIdpProvisioner)
    {
    }

    /** The targets seam over the process environment: production hosts from the configuration, a real admin client per target. */
    public static FromEnvironment(env: NodeJS.ProcessEnv): ParentIdpTargets
    {
        const shared = ParentIdpSettings.SharedOf(env)
        return new ParentIdpTargets(
            new ParentTargetPolicy(ParentIdpSettings.ProductionUrlsOf(env)),
            target => new ParentIdpProvisioner(
                new IdpAdminClient({ baseUrl: target.AdminUrl, adminToken: target.AdminToken, ca: target.Ca }),
                shared.HiveIdpZone, target.PublicIssuerBase, shared.OperatorGroup, shared.TenantGroupPrefix, shared.GroupsClaim, target.Ca))
    }

    /** The provisioner that talks to the supplied parent. */
    public Provisioner(target: ParentTarget): IParentIdpProvisioner
    {
        return this.build(target)
    }
}
