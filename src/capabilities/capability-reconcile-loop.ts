import type { CapabilityReconcilerRegistry } from './capability-reconciler.js'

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
export class CapabilityReconcileLoop
{
    /** The periodic cadence, matching the hive-DNS loop this generalises (five minutes). */
    public static readonly IntervalMs = 5 * 60_000
    private static readonly LogPrefix = '[capabilities] '
    private static readonly ReconcileFailedLine = 'reconcile failed: '
    private interval: NodeJS.Timeout | undefined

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

    /** One pass over every registered reconciler, in registration order, one at a time. Never rejects. */
    public async ReconcileAll(): Promise<void>
    {
        for (const reconciler of this.registry.All())
        {
            try
            {
                await reconciler.Reconcile()
            }
            catch (error)
            {
                this.log(CapabilityReconcileLoop.LogPrefix + CapabilityReconcileLoop.ReconcileFailedLine + CapabilityReconcileLoop.Describe(error))
            }
        }
    }

    private static Describe(error: unknown): string
    {
        return error instanceof Error ? error.name : typeof error
    }
}
