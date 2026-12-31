import type { CapabilityKind } from './capability.js'
import type { CapabilityReconcilerRegistry, CapabilityReconciliation } from './capability-reconciler.js'

/** The outcome of one reconciler's most recent pass, for the operations surface. */
export interface CapabilityReconcileStatus
{
    readonly Kind: CapabilityKind
    /** When the pass ran (ISO 8601). */
    readonly At: string
    /** The pass's counts, absent when the pass threw. */
    readonly Reconciliation?: CapabilityReconciliation
    /** The `Reconcile()` call itself threw (distinct from a pass that reported a non-zero `Failed`). */
    readonly Errored: boolean
}

/** A read of the last reconcile pass per registered reconciler — what the operations surface reports. */
export interface ICapabilityReconcileStatusSource
{
    Status(): readonly CapabilityReconcileStatus[]
}

/**
 * The generalised driving loop over the {@link CapabilityReconcilerRegistry}: it runs every registered reconciler's
 * idempotent pass once at start and then on a fixed interval, one at a time. This is the single periodic driver the
 * capability model converges on — a new reconciler (persistence, identity, …) joins it by being registered, instead
 * of hand-rolling its own timer. It replaces the per-capability timer the hive-DNS publisher ran for ingress; that
 * publisher's fast on-change path (`Changed()`, wired through the hive channel) is unaffected and still fires a
 * reconcile soon after an enrolment or placement change, so the loop keeps the same periodic + on-change behaviour.
 *
 * The interval timer is `unref`'d, so it never holds the process open; a reconcile never rejects (each reconciler's
 * own pass swallows its failures and reports them as the `Failed` count), and a reconciler that throws anyway is
 * logged and does not stop the others.
 */
export class CapabilityReconcileLoop implements ICapabilityReconcileStatusSource
{
    /** The periodic cadence, matching the hive-DNS loop this generalises (five minutes). */
    public static readonly IntervalMs = 5 * 60_000
    private static readonly LogPrefix = '[capabilities] '
    private static readonly ReconcileFailedLine = 'reconcile failed: '
    private interval: NodeJS.Timeout | undefined
    private lastStatus: readonly CapabilityReconcileStatus[] = []

    public constructor(
        private readonly registry: CapabilityReconcilerRegistry,
        private readonly intervalMs: number = CapabilityReconcileLoop.IntervalMs,
        private readonly log: (line: string) => void = line => console.error(line))
    {
    }

    /** Runs an initial pass, then reconciles on the interval. A second call while running is a no-op. */
    public Start(): void
    {
        if (this.interval === undefined)
        {
            this.interval = setInterval(() => void this.ReconcileAll(), this.intervalMs)
            this.interval.unref()
            void this.ReconcileAll()
        }
    }

    /** Stops the interval. Safe to call when not started. */
    public Stop(): void
    {
        clearInterval(this.interval)
        this.interval = undefined
    }

    /** The last pass's outcome per registered reconciler, in registration order. Empty until the first pass runs. */
    public Status(): readonly CapabilityReconcileStatus[]
    {
        return this.lastStatus
    }

    /**
     * One pass over every registered reconciler, in registration order, one at a time. Never rejects; records each
     * reconciler's outcome for {@link Status}, swapped in atomically at the end so a reader never sees a half-done pass.
     */
    public async ReconcileAll(): Promise<void>
    {
        const status: CapabilityReconcileStatus[] = []
        for (const reconciler of this.registry.All())
        {
            const at = new Date().toISOString()
            try
            {
                const reconciliation = await reconciler.Reconcile()
                status.push({ Kind: reconciler.Kind, At: at, Reconciliation: reconciliation, Errored: false })
            }
            catch (error)
            {
                this.log(CapabilityReconcileLoop.LogPrefix + CapabilityReconcileLoop.ReconcileFailedLine + CapabilityReconcileLoop.Describe(error))
                status.push({ Kind: reconciler.Kind, At: at, Errored: true })
            }
        }
        this.lastStatus = status
    }

    private static Describe(error: unknown): string
    {
        return error instanceof Error ? error.name : typeof error
    }
}
