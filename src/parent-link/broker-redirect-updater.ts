import type { IServingHostListener } from '../placement/placement-hive-link.js'
import type { IParentIdpProvisioner } from '../parent-idp-provisioner.js'
import type { ISealedSecrets, TenantRecord } from '../tenant-plane/index.js'

/** The tenant records the broker-redirect update reads (PlatformDirectory). */
export interface IBrokerRedirectRecords
{
    GetTenant(id: string): TenantRecord | undefined
}

/** What a broker-redirect update did. */
export enum BrokerRedirectResult
{
    /** The tenant has no parent-IdP link (local-only): nothing to update. */
    NotFederated = 'not-federated',
    /** Federated, but the delivered broker secret could not be read back (left for a later retry). */
    SecretMissing = 'secret-missing',
    /** The broker client's redirect was set to the serving host. */
    Updated = 'updated',
}

/**
 * Corrects a federated tenant's parent broker redirect to the host that actually serves its IdP, once that host is known
 * (its placement label). `Register` could only set a provisional redirect at provision time, so federated login was broken
 * as provisioned; this re-registers the broker client with its existing (already delivered) secret and the real
 * `<label>-idp.<zone>` redirect — an upsert by client id that keeps the secret intact.
 *
 * As the placed-hive serving-host listener (`OnServingHost`) it drives the control plane's OWN configured parent and is
 * re-offered on every scheduler tick: it dedupes by (tenant, serving label) so it writes once per serving host, and
 * swallows its own failures so a transient parent error heals on a later tick and never breaks placement. `Set` is the
 * same core against an explicitly supplied parent (the per-call throwaway target a governed action carries), where the
 * caller handles the result and any error.
 */
export class BrokerRedirectUpdater implements IServingHostListener
{
    private static readonly KeySeparator = '\n'
    private readonly updated = new Set<string>()

    public constructor(
        private readonly records: IBrokerRedirectRecords,
        private readonly credentials: ISealedSecrets,
        /** The control plane's own configured parent, driven by the placed-hive listener. */
        private readonly parentIdp: IParentIdpProvisioner,
        /** Told of a swallowed listener failure (left to retry); without it failures are silent. */
        private readonly log?: (tenantId: string, error: unknown) => void)
    {
    }

    public async OnServingHost(tenantId: string, servingLabel: string): Promise<void>
    {
        const key = tenantId + BrokerRedirectUpdater.KeySeparator + servingLabel
        if (this.updated.has(key))
        {
            return
        }
        try
        {
            if (await this.Set(tenantId, servingLabel, this.parentIdp) === BrokerRedirectResult.Updated)
            {
                this.updated.add(key)
            }
        }
        catch (error)
        {
            // Swallowed so a parent-reachability failure never breaks placement; not marked done, so it is re-offered next tick.
            this.log?.(tenantId, error)
        }
    }

    /**
     * Sets the broker redirect for a federated tenant to its serving host at the supplied parent, keeping the delivered
     * secret. Returns NotFederated / SecretMissing without touching the parent; a parent error propagates to the caller.
     */
    public async Set(tenantId: string, servingLabel: string, parentIdp: IParentIdpProvisioner): Promise<BrokerRedirectResult>
    {
        const tenant = this.records.GetTenant(tenantId)
        if (tenant?.brokerClientId === undefined || tenant.brokerSecretRef === undefined)
        {
            return BrokerRedirectResult.NotFederated
        }
        const secret = await this.credentials.Get(tenant.brokerSecretRef)
        if (secret === undefined)
        {
            return BrokerRedirectResult.SecretMissing
        }
        await parentIdp.SetBrokerRedirect(tenant.clientId, tenantId, servingLabel, secret.toString('utf8'))
        return BrokerRedirectResult.Updated
    }
}
