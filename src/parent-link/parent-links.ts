import type { ParentLinkMaterial } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import type { ISealedSecrets, TenantRecord } from '../tenant-plane/index.js'

/** The records the parent-link lookup reads: a hive's tenant id, and that tenant's parent-link descriptor. */
export interface IParentLinkRecords
{
    GetHive(id: string): { tenantId: string } | undefined
    GetTenant(id: string): TenantRecord | undefined
}

/** A requesting hive's tenant-realm parent link, or null when the tenant has none (local-only) or it is incomplete. */
export interface IParentLinks
{
    ForHive(hiveId: string): Promise<ParentLinkMaterial | null>
}

/**
 * Assembles a hive's parent link (T-B5) from the stored tenant descriptor and the sealed broker secret: hive → its
 * tenant → the tenant's parent-link fields, with the live secret read from the sealed store by its ref at grant time (so
 * a rotated secret is picked up on the next grant). Null — a local-only tenant — when the hive or tenant is unknown, the
 * descriptor is absent or incomplete, or the sealed secret the ref names is missing.
 */
export class PlatformParentLinks implements IParentLinks
{
    public constructor(private readonly records: IParentLinkRecords, private readonly credentials: ISealedSecrets)
    {
    }

    public async ForHive(hiveId: string): Promise<ParentLinkMaterial | null>
    {
        const hive = this.records.GetHive(hiveId)
        if (hive === undefined)
        {
            return null
        }
        const tenant = this.records.GetTenant(hive.tenantId)
        if (tenant?.parentIssuer === undefined || tenant.brokerClientId === undefined || tenant.brokerSecretRef === undefined
            || tenant.operatorGroups === undefined || tenant.operatorGroups.length === 0)
        {
            return null
        }
        const secret = await this.credentials.Get(tenant.brokerSecretRef)
        if (secret === undefined)
        {
            return null
        }
        return {
            Issuer: tenant.parentIssuer,
            ClientId: tenant.brokerClientId,
            ClientSecret: secret.toString('utf8'),
            Groups: tenant.operatorGroups,
            GroupsClaim: tenant.operatorGroupsClaim,
            ...(tenant.parentCa === undefined ? {} : { Ca: tenant.parentCa })
        }
    }
}
