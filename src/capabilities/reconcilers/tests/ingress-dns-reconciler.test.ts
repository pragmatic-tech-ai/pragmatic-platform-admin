import { describe, it } from 'node:test'
import { strict as assert } from 'node:assert'
import { CapabilityKind } from '../../capability.js'
import { CapabilityReconcilerRegistry, type CapabilityReconciliation, type ICapabilityReconciler } from '../../capability-reconciler.js'
import { IngressDnsReconciler } from '../ingress-dns-reconciler.js'
import type { HiveDnsPublisher } from '../../../dns/hive-dns-publisher.js'

/** A stand-in for the hive-DNS publisher's reconcile pass: records the call and returns fixed counts. */
class FakeDns
{
    public Calls = 0
    public async Reconcile(): Promise<CapabilityReconciliation>
    {
        this.Calls++
        return { Created: 1, Updated: 2, Deleted: 0, Failed: 0 }
    }
}

/** A second reconciler of another kind, to prove the registry groups by kind. */
class FakePersistenceReconciler implements ICapabilityReconciler
{
    public readonly Kind = CapabilityKind.Persistence
    public async Reconcile(): Promise<CapabilityReconciliation>
    {
        return { Created: 0, Updated: 0, Deleted: 0, Failed: 0 }
    }
}

describe('IngressDnsReconciler', () =>
{
    it('reports the Ingress kind and delegates reconciliation to the wrapped DNS loop', async () =>
    {
        const dns = new FakeDns()
        const reconciler = new IngressDnsReconciler(dns)
        assert.equal(reconciler.Kind, CapabilityKind.Ingress)
        const result = await reconciler.Reconcile()
        assert.equal(dns.Calls, 1)
        assert.deepEqual({ ...result }, { Created: 1, Updated: 2, Deleted: 0, Failed: 0 })
    })

    it('folds the live hive-DNS publisher in as the ingress reconciler (compile-time structural fit)', () =>
    {
        // This only compiles if HiveDnsPublisher satisfies the adapter's source contract — the fold-in is proven
        // here without constructing a publisher (it needs live DNS/record dependencies). If the shapes diverge,
        // this stops compiling.
        const foldIn: (publisher: HiveDnsPublisher) => IngressDnsReconciler = publisher => new IngressDnsReconciler(publisher)
        assert.equal(typeof foldIn, 'function')
    })
})

describe('CapabilityReconcilerRegistry', () =>
{
    it('holds reconcilers and resolves them by kind', () =>
    {
        const ingress = new IngressDnsReconciler(new FakeDns())
        const persistence = new FakePersistenceReconciler()
        const registry = new CapabilityReconcilerRegistry([ingress, persistence])
        assert.deepEqual(registry.All(), [ingress, persistence])
        assert.deepEqual(registry.ForKind(CapabilityKind.Ingress), [ingress])
        assert.deepEqual(registry.ForKind(CapabilityKind.Persistence), [persistence])
        assert.deepEqual(registry.ForKind(CapabilityKind.Graph), [])
    })

    it('groups more than one reconciler of the same kind', () =>
    {
        const a = new IngressDnsReconciler(new FakeDns())
        const b = new IngressDnsReconciler(new FakeDns())
        const registry = new CapabilityReconcilerRegistry([a, b])
        assert.deepEqual(registry.ForKind(CapabilityKind.Ingress), [a, b])
    })
})
