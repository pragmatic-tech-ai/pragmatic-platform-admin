import { randomBytes } from 'node:crypto'
import { IdpAdminClient } from './tenant-plane/index.js'

/** The broker client a tenant realm uses to delegate human login to its org parent. The secret is minted here, once. */
export interface BrokerClientCredential
{
    clientId: string
    secret: string
    redirectUri: string
}

/** Registers (and removes) a per-tenant broker client at the parent IdP. The provisioning seam's only caller-facing surface. */
export interface IBrokerClientRegistrar
{
    /** Registers the tenant's broker client at the parent and returns its minted credential. Re-registering rotates the secret. */
    Register(tenantId: string, hiveId: string): Promise<BrokerClientCredential>

    /** Removes the tenant's broker client at the parent. Idempotent: a client that is already absent is not an error. */
    Deregister(tenantId: string): Promise<void>
}

/**
 * Registers a per-tenant broker client at the org parent IdP (`central` today), so the tenant realm can delegate human
 * login to it (federated-parent IdP, task T-B2). The client's one allowed redirect is the tenant realm's own broker
 * callback on its hive IdP — `https://<hiveId>-idp.<hiveZone>/realms/<tenantId>/broker/parent/callback` (`parent` is the
 * T-A2 source kind), the origin the hive's sign-in service answers at (C5.2, the same `<label>-idp.<hiveZone>` form the
 * operator realm issuer uses). Reaches the parent over the injected `IdpAdminClient` — the mesh-only, CA-pinned,
 * bearer-authenticated `/_admin` seam. Only the control plane holds this client; hives never reach the parent's admin.
 */
export class ParentBrokerRegistrar implements IBrokerClientRegistrar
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
        private readonly hiveIdpZone: string)
    {
    }

    public async Register(tenantId: string, hiveId: string): Promise<BrokerClientCredential>
    {
        const clientId = ParentBrokerRegistrar.ClientIdOf(tenantId)
        const secret = randomBytes(ParentBrokerRegistrar.SecretBytes).toString(ParentBrokerRegistrar.SecretEncoding)
        const redirectUri = this.RedirectUriFor(tenantId, hiveId)
        await this.client.RegisterClient(this.parentRealm, { clientId, redirectUris: [redirectUri], secret })
        return { clientId, secret, redirectUri }
    }

    public async Deregister(tenantId: string): Promise<void>
    {
        await this.client.DeregisterClient(this.parentRealm, ParentBrokerRegistrar.ClientIdOf(tenantId))
    }

    public static ClientIdOf(tenantId: string): string
    {
        return ParentBrokerRegistrar.ClientIdPrefix + tenantId
    }

    private RedirectUriFor(tenantId: string, hiveId: string): string
    {
        // hiveId is an RFC 1123 label (K8sManifestBuilder.AssertValidHiveId), safe in the host; tenantId sits in the path
        // and is percent-encoded like IdpAdminClient does for realm ids, so no path/query/fragment can be slipped in.
        const Reg = ParentBrokerRegistrar
        return Reg.Scheme + hiveId + Reg.IdpHostSuffix + this.hiveIdpZone + Reg.RealmsSegment + encodeURIComponent(tenantId) + Reg.BrokerCallbackSuffix
    }
}
