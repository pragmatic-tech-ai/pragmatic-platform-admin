import { randomBytes } from 'node:crypto'
import { IdpAdminClient } from './tenant-plane/index.js'

/**
 * The org-scoped parent realm on the public IdP tier (federated-parent IdP). One realm per org (`ClientRecord`), provisioned
 * at signup and reachable by every one of the org's tenant hives; a tenant realm federates up to it. Its id is the org's
 * client id under a reserved `org-` prefix, so it never collides with `central` (the self-serve customer login realm) or
 * with a tenant realm id (which equals the tenant id) on the shared public tier.
 */
export class OrgParentRealm
{
    public static readonly IdPrefix = 'org-'

    public static RealmIdOf(clientId: string): string
    {
        return OrgParentRealm.IdPrefix + clientId
    }
}

/** The broker client a tenant realm uses to delegate human login to its org parent. The secret is minted here, once. */
export interface BrokerClientCredential
{
    clientId: string
    secret: string
    redirectUri: string
}

/**
 * The complete parent link minted for a tenant (T-B5): the broker credential plus the org parent's OIDC `issuer` the
 * tenant realm delegates human sign-in to and the operator `group` that maps to the tenant `admin` role. The issuer
 * always names the realm the broker client is registered in, so the two can never drift.
 */
export interface ParentLinkProvision extends BrokerClientCredential
{
    issuer: string
    group: string
    groupsClaim: string | undefined
}

/**
 * A hyperscaler upstream to attach to an org's parent realm ("connect your corporate IdP", T-B4): the realm source
 * `kind` (`google` / `entra` / `oidc`), the source's non-secret `settings` (clientId, issuer, …), and the OAuth client
 * `secret` the org registered for Pragmatic. The provisioner stores the secret and references it from the settings.
 */
export interface HyperscalerUpstream
{
    kind: string
    settings: Record<string, unknown>
    secret: string
}

/** What an org must register at its provider to finish the link: the parent realm and the broker callback URL. */
export interface HyperscalerConnection
{
    realmId: string
    callbackUrl: string
}

/**
 * The control plane's provisioning seam into the public/parent IdP (federated-parent IdP): it ensures an org's parent realm
 * exists (provisioned at signup, keyed by the org's client id) and registers (or removes) a tenant's broker client at the
 * parent. The only caller-facing surface of the seam.
 */
export interface IParentIdpProvisioner
{
    /**
     * Ensures the org's parent realm exists on the public IdP, keyed by its client id (`org-<clientId>`). A fresh realm is
     * local-account by default — the Pragmatic-hosted "custom" parent a self-serve signup gets; a hyperscaler upstream is
     * attached later (connect-your-IdP). Idempotent, and org-scoped (shared by all the org's tenants), so it is safe to
     * repeat on every tenant of the org and is never torn down for one tenant.
     */
    EnsureOrgRealm(clientId: string, displayName: string): Promise<void>

    /** Registers the tenant's broker client at its org's parent realm (`org-<clientId>`) and returns its minted parent link. Re-registering rotates the secret. */
    Register(clientId: string, tenantId: string, hiveId: string): Promise<ParentLinkProvision>

    /** Removes the tenant's broker client at its org's parent realm. Idempotent: a client that is already absent is not an error. */
    Deregister(clientId: string, tenantId: string): Promise<void>

    /**
     * Attaches a hyperscaler upstream to the org's parent realm (`org-<clientId>`): ensures the realm, stores the client
     * secret, and configures the source live. Returns the broker callback the org registers at its provider. Re-connecting
     * the same provider rotates its secret and settings. A configuration the parent IdP rejects throws (IdpAdminError).
     */
    ConnectHyperscaler(clientId: string, upstream: HyperscalerUpstream): Promise<HyperscalerConnection>
}

/**
 * Provisions per-org parent realms and per-tenant broker clients at the org parent IdP, over the injected `IdpAdminClient`
 * — the mesh-only, CA-pinned, bearer-authenticated `/_admin` seam (federated-parent IdP). Only the control plane holds this
 * client; hives never reach the parent's admin.
 *
 * `EnsureOrgRealm` provisions the org's parent realm (`org-<clientId>`) on the public tier and creates its operator group.
 * A tenant's broker client is registered under that same org parent realm, and the issuer handed to the hive names it — so
 * a tenant realm delegates human login to exactly its own org's parent, and issuer and registration realm can never drift.
 * The broker client's one allowed redirect is the tenant realm's own broker callback on its hive IdP —
 * `https://<hiveId>-idp.<hiveZone>/realms/<tenantId>/broker/parent/callback` (`parent` is the T-A2 source kind), the origin
 * the hive's sign-in service answers at (C5.2, the same `<label>-idp.<hiveZone>` form the operator realm issuer uses).
 */
export class ParentIdpProvisioner implements IParentIdpProvisioner
{
    public static readonly ClientIdPrefix = 'broker-'
    private static readonly SecretBytes = 32
    private static readonly SecretEncoding = 'base64url'
    private static readonly Scheme = 'https://'
    private static readonly IdpHostSuffix = '-idp.'
    private static readonly RealmsSegment = '/realms/'
    private static readonly BrokerCallbackSuffix = '/broker/parent/callback'
    private static readonly BrokerSegment = '/broker/'
    private static readonly CallbackSegment = '/callback'
    private static readonly ClientSecretSetting = 'clientSecret'
    private static readonly SecretNameSuffix = '-client'
    private static readonly SecretRefPrefix = 'secret:realm/'

    public constructor(
        private readonly client: IdpAdminClient,
        private readonly hiveIdpZone: string,
        private readonly publicIssuerBase: string,
        private readonly operatorGroup: string,
        private readonly groupsClaim: string | undefined)
    {
    }

    public async EnsureOrgRealm(clientId: string, displayName: string): Promise<void>
    {
        const realmId = OrgParentRealm.RealmIdOf(clientId)
        await this.client.EnsureRealm(realmId, displayName)
        // Create the operator group the tenant realm maps to its `admin` role. Idempotent and org-scoped, like the realm.
        await this.client.EnsureGroup(realmId, this.operatorGroup)
    }

    public async Register(clientId: string, tenantId: string, hiveId: string): Promise<ParentLinkProvision>
    {
        const Reg = ParentIdpProvisioner
        const orgRealm = OrgParentRealm.RealmIdOf(clientId)
        const brokerClientId = Reg.ClientIdOf(tenantId)
        const secret = randomBytes(Reg.SecretBytes).toString(Reg.SecretEncoding)
        const redirectUri = this.RedirectUriFor(tenantId, hiveId)
        await this.client.RegisterClient(orgRealm, { clientId: brokerClientId, redirectUris: [redirectUri], secret })
        // The issuer names the org parent realm the client was just registered in, so the tenant realm delegates to exactly
        // the directory that holds the broker client — issuer and registration realm can never drift.
        return { clientId: brokerClientId, secret, redirectUri, issuer: this.publicIssuerBase + Reg.RealmsSegment + orgRealm, group: this.operatorGroup, groupsClaim: this.groupsClaim }
    }

    public async Deregister(clientId: string, tenantId: string): Promise<void>
    {
        await this.client.DeregisterClient(OrgParentRealm.RealmIdOf(clientId), ParentIdpProvisioner.ClientIdOf(tenantId))
    }

    public async ConnectHyperscaler(clientId: string, upstream: HyperscalerUpstream): Promise<HyperscalerConnection>
    {
        const Reg = ParentIdpProvisioner
        const realmId = OrgParentRealm.RealmIdOf(clientId)
        // Idempotent and display-name-preserving when the org realm already exists (provisioned at signup, T-B1); creates
        // it from the org's client id when it somehow does not, so connect-your-IdP is self-sufficient.
        await this.client.EnsureRealm(realmId, clientId)
        const secretName = upstream.kind + Reg.SecretNameSuffix
        await this.client.PutSecret(realmId, secretName, upstream.secret)
        const settings = { ...upstream.settings, [Reg.ClientSecretSetting]: Reg.SecretRefPrefix + secretName }
        await this.client.ConfigureSource(realmId, upstream.kind, settings)
        return { realmId, callbackUrl: this.CallbackFor(realmId, upstream.kind) }
    }

    /** The broker callback at the parent realm's public issuer (`<issuer>/broker/<source>/callback`): what the org
     *  registers as the redirect URI for the Pragmatic OAuth client at its provider. */
    private CallbackFor(realmId: string, kind: string): string
    {
        const Reg = ParentIdpProvisioner
        return this.publicIssuerBase + Reg.RealmsSegment + encodeURIComponent(realmId) + Reg.BrokerSegment + encodeURIComponent(kind) + Reg.CallbackSegment
    }

    public static ClientIdOf(tenantId: string): string
    {
        return ParentIdpProvisioner.ClientIdPrefix + tenantId
    }

    private RedirectUriFor(tenantId: string, hiveId: string): string
    {
        // hiveId is an RFC 1123 label (K8sManifestBuilder.AssertValidHiveId), safe in the host; tenantId sits in the path
        // and is percent-encoded like IdpAdminClient does for realm ids, so no path/query/fragment can be slipped in.
        const Reg = ParentIdpProvisioner
        return Reg.Scheme + hiveId + Reg.IdpHostSuffix + this.hiveIdpZone + Reg.RealmsSegment + encodeURIComponent(tenantId) + Reg.BrokerCallbackSuffix
    }
}
