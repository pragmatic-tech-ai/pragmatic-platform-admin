import { ObjectKind, ObjectTags, type IObjectTagSource, type ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { IEnvironmentTagStore } from './tenant-plane/index.js'

/** What the object-tag source reads a tenant's and a hive's tags from. The platform directory satisfies it; a narrow
 *  shape keeps the source testable without the whole directory. A hive also surfaces its owning tenant id, so the source
 *  can fold the tenant's tags into the hive's (object-tag ceilings, B-tag-2). */
export interface IRecordTagLookup
{
    GetTenant(id: string): { tags?: readonly ObjectTag[] } | undefined
    GetHive(id: string): { tags?: readonly ObjectTag[]; tenantId?: string } | undefined
}

/** Resolves a platform object's automation tags for the gate (object-tag ceilings, B-tag-2): a tenant and hive from the
 *  directory, an environment from the environment tag store. A hive's and an environment's tags are folded with their
 *  OWNING TENANT's tags, so a disposable (temporary/teardown) tenant's hive and environments are themselves disposable —
 *  live at decision time, with no enrolment-order window and no record backfill. Every result is filtered through
 *  ObjectTags.Parse, so a stored value that is not a known tag is dropped rather than trusted; an unknown object yields no
 *  tags. The gate reads no-tags as production (the supervised floor), so a missing object or a lookup gap fails closed.
 *
 *  Folding is safe by the grant model: an untagged (production) tenant contributes nothing, so a child under it resolves
 *  exactly as its own tags do; and a child explicitly tagged `production` keeps `production` in the union, which
 *  ObjectTags.GrantFor floors to Supervised — an explicitly protected object stays protected even under a disposable
 *  tenant. A disposable tenant can only have become disposable through the governed set-tags path, so inheriting its
 *  disposability onto its own children never escalates beyond what the tenant already legitimately holds. */
export class PlatformObjectTagSource implements IObjectTagSource
{
    public constructor(
        private readonly records: IRecordTagLookup,
        private readonly environments: Pick<IEnvironmentTagStore, 'Get'>)
    {
    }

    public async TagsOf(kind: ObjectKind, id: string): Promise<readonly ObjectTag[]>
    {
        switch (kind)
        {
            case ObjectKind.Tenant:
                return PlatformObjectTagSource.Known(this.records.GetTenant(id)?.tags)
            case ObjectKind.Hive:
            {
                const hive = this.records.GetHive(id)
                return PlatformObjectTagSource.Known(PlatformObjectTagSource.Union(hive?.tags, this.TenantTagsOf(hive?.tenantId)))
            }
            case ObjectKind.Environment:
            {
                const env = this.environments.Get(id)
                return PlatformObjectTagSource.Known(PlatformObjectTagSource.Union(env?.tags, this.TenantTagsOf(this.TenantOfEnvironment(env))))
            }
            default:
                return []
        }
    }

    /** The owning tenant id of an environment: its recorded tenant, or the tenant of its hive when only the hive is
     *  recorded. Undefined when neither is known, so the environment resolves to its own tags alone. */
    private TenantOfEnvironment(env: { tenantId?: string; hiveId?: string } | undefined): string | undefined
    {
        if (env === undefined)
        {
            return undefined
        }
        if (env.tenantId !== undefined)
        {
            return env.tenantId
        }
        return env.hiveId === undefined ? undefined : this.records.GetHive(env.hiveId)?.tenantId
    }

    /** The owning tenant's raw tags for a (possibly undefined) tenant id; undefined when there is no owning tenant. */
    private TenantTagsOf(tenantId: string | undefined): readonly ObjectTag[] | undefined
    {
        return tenantId === undefined ? undefined : this.records.GetTenant(tenantId)?.tags
    }

    /** The concatenation of a child's own tags and its owning tenant's tags (either may be absent); undefined when both
     *  are. Deduplication and unknown-value filtering happen in Known. */
    private static Union(own: readonly ObjectTag[] | undefined, inherited: readonly ObjectTag[] | undefined): readonly ObjectTag[] | undefined
    {
        if (own === undefined)
        {
            return inherited
        }
        if (inherited === undefined)
        {
            return own
        }
        return [...own, ...inherited]
    }

    /** The known tags of a stored list: each value that parses to an ObjectTag, deduplicated, anything else dropped. */
    private static Known(stored: readonly ObjectTag[] | undefined): readonly ObjectTag[]
    {
        if (stored === undefined)
        {
            return []
        }
        const known: ObjectTag[] = []
        for (const value of stored)
        {
            const tag = ObjectTags.Parse(value)
            if (tag !== undefined && !known.includes(tag))
            {
                known.push(tag)
            }
        }
        return known
    }
}
