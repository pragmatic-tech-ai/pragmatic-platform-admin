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

    /** Registers the tenant's broker client at the parent and returns its minted parent link. Re-registering rotates the secret. */
    Register(tenantId: string, hiveId: string): Promise<ParentLinkProvision>

    /** Removes the tenant's broker client at the parent. Idempotent: a client that is already absent is not an error. */
    Deregister(tenantId: string): Promise<void>
}

/**
 * Provisions per-org parent realms and per-tenant broker clients at the org parent IdP, over the injected `IdpAdminClient`
 * — the mesh-only, CA-pinned, bearer-authenticated `/_admin` seam (federated-parent IdP). Only the control plane holds this
 * client; hives never reach the parent's admin.
 *
 * `EnsureOrgRealm` provisions the org's parent realm (`org-<clientId>`) on the public tier. Broker clients are registered
 * under the configured parent realm (`central` today; its role is kept while per-org parents are layered on). The broker
 * client's one allowed redirect is the tenant realm's own broker callback on its hive IdP —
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

    public constructor(
        private readonly client: IdpAdminClient,
        private readonly parentRealm: string,
        private readonly hiveIdpZone: string,
        private readonly issuerBase: string,
        private readonly operatorGroup: string,
        private readonly groupsClaim: string | undefined)
    {
    }

    public async EnsureOrgRealm(clientId: string, displayName: string): Promise<void>
    {
        await this.client.EnsureRealm(OrgParentRealm.RealmIdOf(clientId), displayName)
    }

    public async Register(tenantId: string, hiveId: string): Promise<ParentLinkProvision>
    {
        const Reg = ParentIdpProvisioner
        const clientId = Reg.ClientIdOf(tenantId)
        const secret = randomBytes(Reg.SecretBytes).toString(Reg.SecretEncoding)
        const redirectUri = this.RedirectUriFor(tenantId, hiveId)
        await this.client.RegisterClient(this.parentRealm, { clientId, redirectUris: [redirectUri], secret })
        // The issuer names the realm the client was just registered in, so the tenant realm delegates to exactly the
        // directory that holds the broker client — they cannot drift when `parentRealm` later becomes a per-org realm.
        return { clientId, secret, redirectUri, issuer: this.issuerBase + Reg.RealmsSegment + this.parentRealm, group: this.operatorGroup, groupsClaim: this.groupsClaim }
    }

    public async Deregister(tenantId: string): Promise<void>
    {
        await this.client.DeregisterClient(this.parentRealm, ParentIdpProvisioner.ClientIdOf(tenantId))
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
