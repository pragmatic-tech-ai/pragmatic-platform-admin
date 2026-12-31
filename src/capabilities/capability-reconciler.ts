import type { CapabilityKind } from './capability.js'

/**
 * What one reconciliation pass did, as counts. The narrow summary a capability reconcile loop reports — the same
 * four counts the hive-DNS loop already reports, so an existing record-driven loop satisfies it structurally.
 */
export interface CapabilityReconciliation
{
    readonly Created: number
    readonly Updated: number
    readonly Deleted: number
    readonly Failed: number
}

/**
 * A capability's reconcile loop: it drives the live state of one `CapabilityKind` toward the platform's declared
 * desired set, idempotently. This is the reconcile shape the capability model generalises — the same declarative +
 * idempotent + retried pattern the hive-DNS publisher already runs for ingress — rather than a per-deploy one-shot.
 * The deploy path updates the records the loop reads; the loop converges.
 */
export interface ICapabilityReconciler
{
    readonly Kind: CapabilityKind
    Reconcile(): Promise<CapabilityReconciliation>
}

/**
 * The reconcilers the platform runs, grouped by capability kind. A kind may have more than one (e.g. ingress across
 * several zones), so this holds a list rather than one per kind — unlike the provider registry, which resolves a
 * single per-kind procurement primitive. The driving loop (periodic + on-change) is composed on top of this; the
 * registry itself only holds and resolves.
 */
export class CapabilityReconcilerRegistry
{
    private readonly reconcilers: readonly ICapabilityReconciler[]

    public constructor(reconcilers: readonly ICapabilityReconciler[])
    {
        this.reconcilers = [...reconcilers]
    }

    /** Every registered reconciler, in registration order. */
    public All(): readonly ICapabilityReconciler[]
    {
        return this.reconcilers
    }

    /** The reconcilers for one capability kind (empty when none is registered — no kind is reconciled by default). */
    public ForKind(kind: CapabilityKind): readonly ICapabilityReconciler[]
    {
        return this.reconcilers.filter(reconciler => reconciler.Kind === kind)
    }
}
