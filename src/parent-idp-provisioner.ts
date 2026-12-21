import { randomBytes } from 'node:crypto'
import { IdpAdminClient, type IdpAdminAccount } from './tenant-plane/index.js'

/**
 * Raised when an operator-management call targets the org-admin operator group — the single control-plane-wide group every
 * tenant realm maps to `admin`, so a member of it is admin on *every* one of the org's tenants (staff included). That group
 * is provisioned and managed only by signup (`EnsureOrgRealm`); the agent-triggered operator actions refuse it, so a seeded
 * operator can never gain org-wide admin, only the reach of whatever per-tenant group a tenant realm maps. The message is a
 * fixed safe label and never carries the group name.
 */
export class ReservedOperatorGroupError extends Error
{
    private static readonly ErrorName = 'ReservedOperatorGroupError'
    private static readonly Label = 'only a per-tenant operator group may be managed through this action; the org-admin group and other groups are reserved'

    public constructor()
    {
        super(ReservedOperatorGroupError.Label)
        this.name = ReservedOperatorGroupError.ErrorName
    }
}

/** The account a federated operator is seeded as in an org parent realm (a local/password account the parent authenticates). */
export type ParentOperatorSeed = IdpAdminAccount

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
 * tenant realm delegates human sign-in to and the operator `groups` that map to the tenant `admin` role — the org-admin
 * group (every tenant maps it, so its members are admin on any of the org's tenants) and this tenant's own per-tenant
 * admin group (only this tenant maps it): the two-tier model. The issuer always names the realm the broker client is
 * registered in, so the two can never drift.
 */
export interface ParentLinkProvision extends BrokerClientCredential
{
    issuer: string
    groups: string[]
    groupsClaim: string | undefined
    /** The private CA (PEM) the parent's TLS chains to, present only when the provisioner was built over a per-call parent target
     *  (a throwaway parent): delivered to the hive so the tenant realm trusts that parent, and only that parent. Absent for the
     *  control plane's own configured parent, which chains to a public root. */
    ca?: string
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

    /**
     * Updates the tenant's broker client's single allowed `redirect_uri` at its org parent realm to the tenant realm's
     * ACTUAL serving IdP host (`<servingLabel>-idp.<zone>`), keeping the already-minted `secret` (so the secret the hive
     * was delivered is preserved — no rotation). The redirect `Register` set is PROVISIONAL: the serving host is a random
     * placement label not known until the hive enrols, so this corrects it once the serving host is known. Idempotent.
     */
    SetBrokerRedirect(clientId: string, tenantId: string, servingLabel: string, secret: string): Promise<void>

    /** Removes the tenant's broker client at its org's parent realm. Idempotent: a client that is already absent is not an error. */
    Deregister(clientId: string, tenantId: string): Promise<void>

    /**
     * Attaches a hyperscaler upstream to the org's parent realm (`org-<clientId>`): ensures the realm, stores the client
     * secret, and configures the source live. Returns the broker callback the org registers at its provider. Re-connecting
     * the same provider rotates its secret and settings. A configuration the parent IdP rejects throws (IdpAdminError).
     */
    ConnectHyperscaler(clientId: string, upstream: HyperscalerUpstream): Promise<HyperscalerConnection>

    /** The per-tenant admin group for a tenant (`<tenantGroupPrefix><tenantId>`) — the group only this tenant's realm maps to `admin`. Server-authoritative; a caller never supplies a group name. */
    PerTenantGroupOf(tenantId: string): string

    /** Ensures a per-tenant operator group exists in the org's parent realm. Refuses any non-per-tenant group — the org-admin group included (ReservedOperatorGroupError). Idempotent. */
    EnsureOperatorGroup(clientId: string, group: string): Promise<void>

    /** Seeds (or refreshes the display name of) a local operator account in the org's parent realm. Idempotent; never resets an existing account's password. */
    SeedOperator(clientId: string, account: ParentOperatorSeed): Promise<void>

    /** Adds an operator account to a per-tenant operator group in the org's parent realm. Refuses any non-per-tenant group (org-admin included); IdpAdminError 404 when the group is absent. */
    AddOperatorToGroup(clientId: string, principalId: string, group: string): Promise<void>

    /** Removes an operator account from a per-tenant operator group in the org's parent realm. Refuses any non-per-tenant group (org-admin included). Idempotent. */
    RemoveOperatorFromGroup(clientId: string, principalId: string, group: string): Promise<void>

    /** Disables or enables an operator account in the org's parent realm (teardown disables; a disabled account's sessions end). */
    SetOperatorDisabled(clientId: string, principalId: string, disabled: boolean): Promise<void>

    /** Removes a per-tenant operator group and its memberships from the org's parent realm (teardown). Refuses any non-per-tenant group (org-admin included). Idempotent. */
    RemoveOperatorGroup(clientId: string, group: string): Promise<void>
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
 * `https://<label>-idp.<hiveZone>/realms/<tenantId>/broker/parent/callback` (`parent` is the T-A2 source kind), where
 * `<label>` is the first label of the hive's serving console host. A hosted hive serves at a RANDOM placement label
 * (`<tenantId>-<suffix>`) assigned at placement, after `Register` runs — so `Register` can only set a PROVISIONAL redirect
 * (from the supplied hive id); the real serving host is set later with `SetBrokerRedirect`, once the hive that serves the
 * tenant has enrolled. (Before that fix the registered redirect could never match what the enrolled hive sent and the
 * parent rejected federated login with `redirect_uri is not registered`.)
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

    /** The default per-tenant admin group prefix: `/tenant-admins/<tenantId>` is the group only this tenant's realm maps to `admin`. */
    public static readonly DefaultTenantGroupPrefix = '/tenant-admins/'

    public constructor(
        private readonly client: IdpAdminClient,
        private readonly hiveIdpZone: string,
        private readonly publicIssuerBase: string,
        /** The org-admin operator group every tenant realm maps to `admin` (shared across the org). */
        private readonly operatorGroup: string,
        /** The prefix of each tenant's own per-tenant admin group (`<prefix><tenantId>`), mapped only by that tenant's realm. */
        private readonly tenantGroupPrefix: string,
        private readonly groupsClaim: string | undefined,
        /** The PEM CA of a per-call parent target, delivered with the parent link; undefined for the control plane's own parent. */
        private readonly privateCa?: string)
    {
    }

    /** This tenant's own per-tenant admin group path in the org parent realm (two-tier: mapped to `admin` only by this tenant's realm). */
    public PerTenantGroupOf(tenantId: string): string
    {
        return this.tenantGroupPrefix + tenantId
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
        // Provisional: the hive's real serving label is a random placement label not known until it enrols. SetBrokerRedirect
        // corrects this to `<servingLabel>-idp.<zone>` once the serving hive has enrolled (see the class comment).
        const redirectUri = this.RedirectUriFor(tenantId, hiveId)
        await this.client.RegisterClient(orgRealm, { clientId: brokerClientId, redirectUris: [redirectUri], secret })
        // The per-tenant admin group this tenant's realm maps to `admin` (two-tier). Created empty and idempotently beside the
        // broker client; the org-admin group was created by EnsureOrgRealm. A seeded operator placed in the per-tenant group
        // is admin on this tenant only; a member of the org-admin group is admin on every tenant of the org.
        const tenantGroup = this.PerTenantGroupOf(tenantId)
        await this.client.EnsureGroup(orgRealm, tenantGroup)
        // The issuer names the org parent realm the client was just registered in, so the tenant realm delegates to exactly
        // the directory that holds the broker client — issuer and registration realm can never drift.
        return { clientId: brokerClientId, secret, redirectUri, issuer: this.publicIssuerBase + Reg.RealmsSegment + orgRealm, groups: [this.operatorGroup, tenantGroup], groupsClaim: this.groupsClaim, ...(this.privateCa === undefined ? {} : { ca: this.privateCa }) }
    }

    public async SetBrokerRedirect(clientId: string, tenantId: string, servingLabel: string, secret: string): Promise<void>
    {
        const Reg = ParentIdpProvisioner
        const orgRealm = OrgParentRealm.RealmIdOf(clientId)
        // Re-register the same broker client with its existing secret and the real serving-host redirect: an upsert by
        // client id (RegisterClient), so only the allowed redirect changes and the delivered secret is kept intact.
        await this.client.RegisterClient(orgRealm, { clientId: Reg.ClientIdOf(tenantId), redirectUris: [this.RedirectUriFor(tenantId, servingLabel)], secret })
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

    public async EnsureOperatorGroup(clientId: string, group: string): Promise<void>
    {
        this.AssertManageableGroup(group)
        await this.client.EnsureGroup(OrgParentRealm.RealmIdOf(clientId), group)
    }

    public async SeedOperator(clientId: string, account: ParentOperatorSeed): Promise<void>
    {
        await this.client.SeedAccount(OrgParentRealm.RealmIdOf(clientId), account)
    }

    public async AddOperatorToGroup(clientId: string, principalId: string, group: string): Promise<void>
    {
        this.AssertManageableGroup(group)
        await this.client.AddGroupMember(OrgParentRealm.RealmIdOf(clientId), group, principalId)
    }

    public async RemoveOperatorFromGroup(clientId: string, principalId: string, group: string): Promise<void>
    {
        this.AssertManageableGroup(group)
        await this.client.RemoveGroupMember(OrgParentRealm.RealmIdOf(clientId), group, principalId)
    }

    public async SetOperatorDisabled(clientId: string, principalId: string, disabled: boolean): Promise<void>
    {
        await this.client.SetAccountDisabled(OrgParentRealm.RealmIdOf(clientId), principalId, disabled)
    }

    public async RemoveOperatorGroup(clientId: string, group: string): Promise<void>
    {
        this.AssertManageableGroup(group)
        await this.client.RemoveGroup(OrgParentRealm.RealmIdOf(clientId), group)
    }

    /** The load-bearing safety invariant: a per-tenant operator action may manage ONLY a per-tenant operator group — one
     *  named `<tenantGroupPrefix><tenantId>`. This is an allow-list, not a single deny: the org-admin group (the one group
     *  every tenant realm maps to `admin`) and every other shared or unknown group are refused outright, so an
     *  agent-triggered seed/teardown can never grant an operator admin on every tenant of the org (staff included). Only
     *  signup (`EnsureOrgRealm`) manages the org-admin group. An exact-string deny of just the org-admin group would be
     *  bypassable: the accepted-input pattern permits uppercase, so a case-variant (`/Operators`) or any other
     *  non-prefixed name would slip past it and reach a group an IdP with case-insensitive names could fold to the
     *  org-admin group — the allow-list closes that off because only a genuine per-tenant group is ever manageable. */
    private AssertManageableGroup(group: string): void
    {
        if (!group.startsWith(this.tenantGroupPrefix) || group.length <= this.tenantGroupPrefix.length)
        {
            throw new ReservedOperatorGroupError()
        }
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

    /** The tenant realm's broker callback on the hive IdP served at `<hostLabel>-idp.<zone>`. `hostLabel` is a serving-host
     *  label — a hive id (provisional, at Register) or a placement's console label (real, at SetBrokerRedirect); both are
     *  RFC 1123 labels, safe in the host. `tenantId` sits in the path, percent-encoded like IdpAdminClient does for realm
     *  ids, so no path/query/fragment can be slipped in. */
    private RedirectUriFor(tenantId: string, hostLabel: string): string
    {
        const Reg = ParentIdpProvisioner
        return Reg.Scheme + hostLabel + Reg.IdpHostSuffix + this.hiveIdpZone + Reg.RealmsSegment + encodeURIComponent(tenantId) + Reg.BrokerCallbackSuffix
    }
}
