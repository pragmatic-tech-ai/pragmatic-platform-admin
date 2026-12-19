import { ObjectKind, ObjectTags, type IObjectTagSource, type ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { IEnvironmentTagStore } from './tenant-plane/index.js'

/** What the object-tag source reads a tenant's and a hive's tags from. The platform directory satisfies it; a narrow
 *  shape keeps the source testable without the whole directory. */
export interface IRecordTagLookup
{
    GetTenant(id: string): { tags?: readonly ObjectTag[] } | undefined
    GetHive(id: string): { tags?: readonly ObjectTag[] } | undefined
}

/** Resolves a platform object's automation tags for the gate (object-tag ceilings, B-tag-2): a tenant and hive from the
 *  directory, an environment from the environment tag store. Every result is filtered through ObjectTags.Parse, so a
 *  stored value that is not a known tag is dropped rather than trusted; an unknown object yields no tags. The gate reads
 *  no-tags as production (the supervised floor), so a missing object or a lookup gap fails closed. */
export class PlatformObjectTagSource implements IObjectTagSource
{
    public constructor(
        private readonly records: IRecordTagLookup,
        private readonly environments: Pick<IEnvironmentTagStore, 'Get'>)
    {
    }

    public async TagsOf(kind: ObjectKind, id: string): Promise<readonly ObjectTag[]>
    {
        return PlatformObjectTagSource.Known(this.RawTagsOf(kind, id))
    }

    private RawTagsOf(kind: ObjectKind, id: string): readonly ObjectTag[] | undefined
    {
        switch (kind)
        {
            case ObjectKind.Tenant:
                return this.records.GetTenant(id)?.tags
            case ObjectKind.Hive:
                return this.records.GetHive(id)?.tags
            case ObjectKind.Environment:
                return this.environments.Get(id)?.tags
            default:
                return undefined
        }
    }

    /** The known tags of a stored list: each value that parses to an ObjectTag, anything else dropped. */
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
            if (tag !== undefined)
            {
                known.push(tag)
            }
        }
        return known
    }
}
