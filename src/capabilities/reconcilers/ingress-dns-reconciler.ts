import { CapabilityKind } from '../capability.js'
import type { CapabilityReconciliation, ICapabilityReconciler } from '../capability-reconciler.js'

/** The slice of the hive-DNS publisher this adapter folds behind the capability seam: its idempotent reconcile pass.
 *  `HiveDnsPublisher.Reconcile` returns the four counts `CapabilityReconciliation` needs, so it satisfies this
 *  structurally — the adapter wraps it without the capability layer importing the DNS module. */
interface IReconcilableDns
{
    Reconcile(): Promise<CapabilityReconciliation>
}

/**
 * Folds the existing hive-DNS reconcile loop in as the Ingress capability's reconciler (the first reconciler behind
 * the capability seam). It adds no DNS behaviour of its own — the live zone reconciliation stays exactly what
 * `HiveDnsPublisher` already does (and its tests still prove); this only presents it under `ICapabilityReconciler`
 * so the generalised capability reconcile loop can drive it alongside future kinds (persistence, identity, …).
 */
export class IngressDnsReconciler implements ICapabilityReconciler
{
    public readonly Kind = CapabilityKind.Ingress

    public constructor(private readonly dns: IReconcilableDns)
    {
    }

    public Reconcile(): Promise<CapabilityReconciliation>
    {
        return this.dns.Reconcile()
    }
}
