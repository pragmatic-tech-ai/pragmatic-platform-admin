import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PlacementHiveLink, type IHostedHives, type IServingHostListener } from '../placement-hive-link.js'
import type { PlacementRegistry } from '../placement-registry.js'
import { PlacementState, type PlacementRecord } from '../placement-record.js'
import type { PlatformHiveRecord } from '../../platform-records.js'

class FakeHostedHives implements IHostedHives
{
    public attached: Array<{ hiveId: string; placementId: string }> = []
    public constructor(private readonly present: boolean)
    {
    }

    public GetHive(id: string): PlatformHiveRecord | undefined
    {
        return this.present ? ({ id } as unknown as PlatformHiveRecord) : undefined
    }

    public async AttachHostedCluster(hiveId: string, placementId: string): Promise<PlatformHiveRecord>
    {
        this.attached.push({ hiveId, placementId })
        return { id: hiveId } as unknown as PlatformHiveRecord
    }
}

class RecordingListener implements IServingHostListener
{
    public readonly calls: Array<{ tenantId: string; label: string }> = []
    public async OnServingHost(tenantId: string, servingLabel: string): Promise<void>
    {
        this.calls.push({ tenantId, label: servingLabel })
    }
}

/** A placement with the fields Apply reads; the rest of PlacementRecord is irrelevant here. */
function placement(fields: Partial<PlacementRecord> & { id: string; tenantId: string; state: PlacementState }): PlacementRecord
{
    return fields as unknown as PlacementRecord
}

function link(hives: IHostedHives, listener?: IServingHostListener): PlacementHiveLink
{
    return new PlacementHiveLink(undefined as unknown as PlacementRegistry, hives, listener)
}

test('Apply offers the serving-host label to the listener once the placement is placed and its hive attached', async () =>
{
    const hives = new FakeHostedHives(true)
    const listener = new RecordingListener()
    await link(hives, listener).Apply(placement({ id: 'p1', tenantId: 't1', state: PlacementState.Placed, hiveId: 'h9', label: 't1-7g2k' }))
    assert.deepEqual(hives.attached, [{ hiveId: 'h9', placementId: 'p1' }])
    assert.deepEqual(listener.calls, [{ tenantId: 't1', label: 't1-7g2k' }])
})

test('Apply does not offer to the listener (but still attaches) when the placement has no label yet', async () =>
{
    const hives = new FakeHostedHives(true)
    const listener = new RecordingListener()
    await link(hives, listener).Apply(placement({ id: 'p1', tenantId: 't1', state: PlacementState.Placed, hiveId: 'h9' }))
    assert.deepEqual(hives.attached, [{ hiveId: 'h9', placementId: 'p1' }])
    assert.equal(listener.calls.length, 0)
})

test('Apply does nothing before the placement is placed (no attach, no listener)', async () =>
{
    const hives = new FakeHostedHives(true)
    const listener = new RecordingListener()
    await link(hives, listener).Apply(placement({ id: 'p1', tenantId: 't1', state: PlacementState.Scheduled, hiveId: 'h9', label: 't1-7g2k' }))
    assert.equal(hives.attached.length, 0)
    assert.equal(listener.calls.length, 0)
})

test('Apply does nothing when the placement has no hive, or its hive record is absent', async () =>
{
    const listener = new RecordingListener()
    await link(new FakeHostedHives(true), listener).Apply(placement({ id: 'p1', tenantId: 't1', state: PlacementState.Placed, label: 't1-7g2k' }))
    await link(new FakeHostedHives(false), listener).Apply(placement({ id: 'p1', tenantId: 't1', state: PlacementState.Placed, hiveId: 'h9', label: 't1-7g2k' }))
    assert.equal(listener.calls.length, 0)
})

test('Apply works with no listener wired (parent seam off): it attaches and does not throw', async () =>
{
    const hives = new FakeHostedHives(true)
    await assert.doesNotReject(() => link(hives).Apply(placement({ id: 'p1', tenantId: 't1', state: PlacementState.Placed, hiveId: 'h9', label: 't1-7g2k' })))
    assert.deepEqual(hives.attached, [{ hiveId: 'h9', placementId: 'p1' }])
})
