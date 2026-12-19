import type { ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { EnvironmentRecord } from './environment-record.js'
import type { EnvironmentRegistry } from './environment-registry.js'

/** Reads and writes an environment's automation tags (object-tag ceilings, B-tag-2). The set-tags route writes through it
 *  and the object-tag source reads through it; both see the same records the environment registry keeps. Kept narrow so a
 *  set-tags host does not have to take the whole IEnvironmentService (its many methods and their fakes). */
export interface IEnvironmentTagStore
{
    /** The environment record by name, or undefined when there is none. */
    Get(name: string): EnvironmentRecord | undefined
    /** Writes the environment's tags (an empty list removes them), returning the updated record; throws
     *  UnknownEnvironmentError for an unknown name. */
    SetTags(name: string, tags: readonly ObjectTag[]): Promise<EnvironmentRecord>
}

/** Raised when a tag write names an environment the registry does not hold. */
export class UnknownEnvironmentError extends Error
{
    private static readonly ErrorName = 'UnknownEnvironmentError'
    private static readonly MessagePrefix = 'no environment with id '

    public constructor(name: string)
    {
        super(UnknownEnvironmentError.MessagePrefix + name)
        this.name = UnknownEnvironmentError.ErrorName
    }
}

/** The environment tag store over the environment registry. Tags are not reconcile-owned (only `status` is), so a tag
 *  write survives the registry's reconcile; the record is re-read and written through the registry's own serialised
 *  writes, so a concurrent status reconcile is not lost. */
export class EnvironmentTagStore implements IEnvironmentTagStore
{
    public constructor(private readonly registry: EnvironmentRegistry)
    {
    }

    public Get(name: string): EnvironmentRecord | undefined
    {
        return this.registry.Get(name)
    }

    public async SetTags(name: string, tags: readonly ObjectTag[]): Promise<EnvironmentRecord>
    {
        const record = this.registry.Get(name)
        if (record === undefined)
        {
            throw new UnknownEnvironmentError(name)
        }
        const { tags: _previous, ...rest } = record
        const updated: EnvironmentRecord = tags.length === 0 ? rest : { ...rest, tags: [...tags] }
        await this.registry.Put(updated)
        return updated
    }
}
