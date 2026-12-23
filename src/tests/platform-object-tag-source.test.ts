import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { ObjectKind, ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { EnvironmentRecord } from '../tenant-plane/index.js'
import { PlatformObjectTagSource, type IRecordTagLookup } from '../platform-object-tag-source.js'

type TenantFake = { tags?: readonly ObjectTag[] }
type HiveFake = { tags?: readonly ObjectTag[]; tenantId?: string }
type EnvFake = { tags?: readonly ObjectTag[]; tenantId?: string; hiveId?: string }

/** A record lookup and environment store over plain maps, so the fold can be exercised without the whole directory. */
class Lookup implements IRecordTagLookup
{
    public readonly tenants = new Map<string, TenantFake>()
    public readonly hives = new Map<string, HiveFake>()
    public readonly envs = new Map<string, EnvFake>()

    public GetTenant(id: string): TenantFake | undefined
    {
        return this.tenants.get(id)
    }

    public GetHive(id: string): HiveFake | undefined
    {
        return this.hives.get(id)
    }

    public Environments(): { Get(name: string): EnvironmentRecord | undefined }
    {
        return { Get: (name: string) => this.envs.get(name) as EnvironmentRecord | undefined }
    }

    public Source(): PlatformObjectTagSource
    {
        return new PlatformObjectTagSource(this, this.Environments())
    }
}

function sorted(tags: readonly ObjectTag[]): ObjectTag[]
{
    return [...tags].sort()
}

test('a tenant resolves to its own tags; an untagged or unknown tenant yields none', async () =>
{
    const l = new Lookup()
    l.tenants.set('t', { tags: [ObjectTag.Temporary] })
    l.tenants.set('tprod', {})
    const source = l.Source()
    assert.deepEqual(await source.TagsOf(ObjectKind.Tenant, 't'), [ObjectTag.Temporary])
    assert.deepEqual(await source.TagsOf(ObjectKind.Tenant, 'tprod'), [])
    assert.deepEqual(await source.TagsOf(ObjectKind.Tenant, 'missing'), [])
})

test('a hive under a disposable tenant inherits its tags, even when the hive record itself is untagged', async () =>
{
    const l = new Lookup()
    l.tenants.set('tdisp', { tags: [ObjectTag.Temporary, ObjectTag.Teardown] })
    l.hives.set('h', { tenantId: 'tdisp' })
    assert.deepEqual(sorted(await l.Source().TagsOf(ObjectKind.Hive, 'h')), [ObjectTag.Teardown, ObjectTag.Temporary])
})

test('a hive under a production (untagged) tenant stays untagged — the fold adds nothing, fail-closed', async () =>
{
    const l = new Lookup()
    l.tenants.set('tprod', {})
    l.hives.set('h', { tenantId: 'tprod' })
    assert.deepEqual(await l.Source().TagsOf(ObjectKind.Hive, 'h'), [])
})

test('an explicit production tag on the hive is kept in the fold even under a disposable tenant, so the gate can floor it', async () =>
{
    const l = new Lookup()
    l.tenants.set('tdisp', { tags: [ObjectTag.Temporary, ObjectTag.Teardown] })
    l.hives.set('h', { tags: [ObjectTag.Production], tenantId: 'tdisp' })
    assert.equal((await l.Source().TagsOf(ObjectKind.Hive, 'h')).includes(ObjectTag.Production), true)
})

test('the hive\'s own and its tenant\'s tags are unioned and deduplicated', async () =>
{
    const l = new Lookup()
    l.tenants.set('tdisp', { tags: [ObjectTag.Temporary] })
    l.hives.set('h', { tags: [ObjectTag.Teardown, ObjectTag.Temporary], tenantId: 'tdisp' })
    assert.deepEqual(sorted(await l.Source().TagsOf(ObjectKind.Hive, 'h')), [ObjectTag.Teardown, ObjectTag.Temporary])
})

test('an environment inherits its owning tenant\'s tags by its recorded tenant', async () =>
{
    const l = new Lookup()
    l.tenants.set('tdisp', { tags: [ObjectTag.Teardown] })
    l.envs.set('e', { tenantId: 'tdisp' })
    assert.deepEqual(await l.Source().TagsOf(ObjectKind.Environment, 'e'), [ObjectTag.Teardown])
})

test('an environment with only a hive recorded resolves its tenant through the hive', async () =>
{
    const l = new Lookup()
    l.tenants.set('tdisp', { tags: [ObjectTag.Temporary, ObjectTag.Teardown] })
    l.hives.set('h', { tenantId: 'tdisp' })
    l.envs.set('e', { hiveId: 'h' })
    assert.deepEqual(sorted(await l.Source().TagsOf(ObjectKind.Environment, 'e')), [ObjectTag.Teardown, ObjectTag.Temporary])
})

test('an unknown stored value is dropped, and an unknown object yields no tags', async () =>
{
    const l = new Lookup()
    l.tenants.set('t', { tags: ['nonsense' as ObjectTag, ObjectTag.Temporary] })
    l.hives.set('h', { tenantId: 't' })
    assert.deepEqual(await l.Source().TagsOf(ObjectKind.Hive, 'h'), [ObjectTag.Temporary])
    assert.deepEqual(await l.Source().TagsOf(ObjectKind.Hive, 'missing'), [])
})
