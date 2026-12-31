import { describe, it } from 'node:test'
import { strict as assert } from 'node:assert'
import { CapabilityKind } from '../capability.js'
import { CapabilityReconcilerRegistry, type CapabilityReconciliation, type ICapabilityReconciler } from '../capability-reconciler.js'
import { CapabilityReconcileLoop } from '../capability-reconcile-loop.js'

/** Records each reconcile call; optionally throws, to prove one failure does not stop the others. */
class CountingReconciler implements ICapabilityReconciler
{
    public Calls = 0
    public constructor(
        public readonly Kind: CapabilityKind,
        private readonly fail = false,
        private readonly counts: CapabilityReconciliation = { Created: 0, Updated: 0, Deleted: 0, Failed: 0 })
    {
    }

    public async Reconcile(): Promise<CapabilityReconciliation>
    {
        this.Calls++
        if (this.fail)
        {
            throw new Error('boom')
        }
        return this.counts
    }
}

/** Lets a test wait for the loop's fire-and-forget initial pass to settle. */
function tick(): Promise<void>
{
    return new Promise(resolve => setImmediate(resolve))
}

describe('CapabilityReconcileLoop', () =>
{
    it('reconciles every registered reconciler once on start', async () =>
    {
        const ingress = new CountingReconciler(CapabilityKind.Ingress)
        const persistence = new CountingReconciler(CapabilityKind.Persistence)
        const loop = new CapabilityReconcileLoop(new CapabilityReconcilerRegistry([ingress, persistence]), 60_000, () => {})
        loop.Start()
        await tick()
        loop.Stop()
        assert.equal(ingress.Calls, 1)
        assert.equal(persistence.Calls, 1)
    })

    it('a throwing reconciler is logged and does not stop the others', async () =>
    {
        const failing = new CountingReconciler(CapabilityKind.Ingress, true)
        const after = new CountingReconciler(CapabilityKind.Persistence)
        const lines: string[] = []
        const loop = new CapabilityReconcileLoop(new CapabilityReconcilerRegistry([failing, after]), 60_000, line => lines.push(line))
        await loop.ReconcileAll()
        assert.equal(failing.Calls, 1)
        assert.equal(after.Calls, 1)
        assert.equal(lines.length, 1)
        assert.match(lines[0], /reconcile failed/)
    })

    it('an empty registry reconciles nothing and does not throw', async () =>
    {
        const loop = new CapabilityReconcileLoop(new CapabilityReconcilerRegistry([]), 60_000, () => {})
        await loop.ReconcileAll()
    })

    it('Stop is safe before Start and a second Start is a no-op', async () =>
    {
        const ingress = new CountingReconciler(CapabilityKind.Ingress)
        const loop = new CapabilityReconcileLoop(new CapabilityReconcilerRegistry([ingress]), 60_000, () => {})
        loop.Stop()
        loop.Start()
        loop.Start()
        await tick()
        loop.Stop()
        assert.equal(ingress.Calls, 1)
    })

    it('Status is empty before the first pass', () =>
    {
        const loop = new CapabilityReconcileLoop(new CapabilityReconcilerRegistry([new CountingReconciler(CapabilityKind.Ingress)]), 60_000, () => {})
        assert.deepEqual(loop.Status(), [])
    })

    it('Status records each reconciler in order with its counts and a timestamp', async () =>
    {
        const ingress = new CountingReconciler(CapabilityKind.Ingress, false, { Created: 1, Updated: 2, Deleted: 0, Failed: 0 })
        const persistence = new CountingReconciler(CapabilityKind.Persistence, false, { Created: 0, Updated: 0, Deleted: 3, Failed: 0 })
        const loop = new CapabilityReconcileLoop(new CapabilityReconcilerRegistry([ingress, persistence]), 60_000, () => {})
        await loop.ReconcileAll()
        const status = loop.Status()
        assert.equal(status.length, 2)
        assert.equal(status[0].Kind, CapabilityKind.Ingress)
        assert.equal(status[0].Errored, false)
        assert.deepEqual(status[0].Reconciliation, { Created: 1, Updated: 2, Deleted: 0, Failed: 0 })
        assert.ok(!Number.isNaN(Date.parse(status[0].At)))
        assert.equal(status[1].Kind, CapabilityKind.Persistence)
        assert.deepEqual(status[1].Reconciliation, { Created: 0, Updated: 0, Deleted: 3, Failed: 0 })
    })

    it('Status marks a reconciler whose pass threw as errored with no counts', async () =>
    {
        const failing = new CountingReconciler(CapabilityKind.Ingress, true)
        const ok = new CountingReconciler(CapabilityKind.Persistence)
        const loop = new CapabilityReconcileLoop(new CapabilityReconcilerRegistry([failing, ok]), 60_000, () => {})
        await loop.ReconcileAll()
        const status = loop.Status()
        assert.equal(status[0].Errored, true)
        assert.equal(status[0].Reconciliation, undefined)
        assert.equal(status[1].Errored, false)
    })

    it('a later pass replaces the status of the earlier one', async () =>
    {
        const ingress = new CountingReconciler(CapabilityKind.Ingress)
        const loop = new CapabilityReconcileLoop(new CapabilityReconcilerRegistry([ingress]), 60_000, () => {})
        await loop.ReconcileAll()
        const first = loop.Status()
        await loop.ReconcileAll()
        const second = loop.Status()
        assert.equal(second.length, 1)
        assert.notEqual(second, first)
    })
})
