import { TenantIdpTargetHandover } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { StoredIdpTarget } from './stored-idp-target.js'
import type { HiveRecord } from './platform-records.js'

/** A tenant IdP admin target + credential, read back from the platform's sealed store. Mirrors the setup actions' request DTO. */
export interface TenantIdpTarget
{
    idpTarget: { adminUrl: string; publicIssuerBase: string }
    idpTargetCredential: { adminToken: string; ca: string }
}

/** The label of the hosted hive a tenant is currently SERVED from (`<tenant>-<suffix>`), or undefined when it is not serving. */
export interface IServingLabels
{
    LabelOfHive(hiveId: string): string | undefined
}

/** Where a tenant's handed-over IdP target is read: the platform's sealed secret store. */
export interface IIdpTargetReadStore
{
    Get(ref: string): Promise<Buffer | undefined>
}

/** The tenant's IdP is not reachable from the platform: the hive is down, not serving, or has not yet handed its target over. */
export class TenantIdpUnreachableError extends Error
{
    public static readonly DefaultMessage = 'The tenant IdP is not reachable from the platform.'
    public constructor()
    {
        super(TenantIdpUnreachableError.DefaultMessage)
        this.name = 'TenantIdpUnreachableError'
    }
}

/** The tenant IdP's stored admin credential could not be read. Carries a fixed message, never content. */
export class TenantIdpCredentialUnreadableError extends Error
{
    public static readonly DefaultMessage = 'The tenant IdP admin credential could not be read.'
    public constructor()
    {
        super(TenantIdpCredentialUnreadableError.DefaultMessage)
        this.name = 'TenantIdpCredentialUnreadableError'
    }
}

/**
 * Reads back, for a disposable tenant, its own IdP admin target + credential from the platform's sealed store — the
 * inverse of the federated-login SETUP actions (which take the target from the caller). The admin token and CA are the
 * ones the tenant's serving hive handed over sealed (`IdpTargetHandoverHandler`); the external admin/issuer host is the
 * hive's SERVING label host `<servingLabel>-idp.<zone>` — the same host the broker redirect is corrected to
 * post-enrolment, not the internal Service-DNS origin.
 *
 * The read is synchronous and local: no cluster-admin kube call over the hive mesh (the fragile path the handover
 * replaces). The caller (ControlPlaneHost) enforces the disposable-tenant guard; this reader only resolves the serving
 * host and reads the sealed store. It leaks no secret material in any error message. A tenant whose hive has not yet
 * handed its target over reads as not-reachable (retryable), so the autonomous driver may retry while the hive's IdP
 * finishes coming up and reporting.
 */
export class TenantIdpTargetReader
{
    private static readonly IdpHostInfix = '-idp.'
    private static readonly Scheme = 'https://'

    public constructor(
        private readonly store: IIdpTargetReadStore,
        private readonly servingLabels: IServingLabels,
        /** The DNS zone a hosted hive's IdP is served under (`<label>-idp.<zone>`); from the parent-IdP settings. */
        private readonly hiveIdpZone: string | undefined,
    )
    {
    }

    /** Reads the tenant's IdP admin target + credential from the sealed store. Throws when the tenant is not serving or unreadable. */
    public async Read(tenantId: string, hive: HiveRecord): Promise<TenantIdpTarget>
    {
        const label = this.servingLabels.LabelOfHive(hive.id)
        if (label === undefined || this.hiveIdpZone === undefined)
        {
            throw new TenantIdpUnreachableError()
        }
        const base = TenantIdpTargetReader.Scheme + label + TenantIdpTargetReader.IdpHostInfix + this.hiveIdpZone
        const stored = await this.Stored(tenantId)
        return { idpTarget: { adminUrl: base, publicIssuerBase: base }, idpTargetCredential: { adminToken: stored.AdminToken, ca: stored.Ca } }
    }

    /**
     * The tenant's stored IdP target. Absent (no handover yet) means the IdP is not reachable from the platform, which
     * the autonomous driver may retry; a stored value that does not read (tampered or legacy) means the credential is
     * unreadable. Neither carries any secret material.
     */
    private async Stored(tenantId: string): Promise<StoredIdpTarget>
    {
        let bytes: Buffer | undefined
        try
        {
            bytes = await this.store.Get(TenantIdpTargetHandover.ReferenceFor(tenantId))
        }
        catch
        {
            throw new TenantIdpCredentialUnreadableError()
        }
        if (bytes === undefined)
        {
            throw new TenantIdpUnreachableError()
        }
        try
        {
            return StoredIdpTarget.Parse(bytes)
        }
        catch
        {
            throw new TenantIdpCredentialUnreadableError()
        }
        finally
        {
            bytes.fill(0)
        }
    }
}
