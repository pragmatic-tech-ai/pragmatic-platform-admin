import { ControlPlaneIntentStatus } from '../control-plane/control-plane-upgrade-intent.js'
import type { IHostOperations } from './control-plane-host-operations.js'

/** The fields of a verified upgrade order the roll acts on (the decoded `ControlPlaneUpgrade` body). */
export interface IRollOrder
{
    /** The control-plane component to roll. */
    Component: string
    /** The exact image (`sha256:…`) the component must end on. */
    TargetDigest: string
    /** The version the digest publishes as (names the pre-roll dump). */
    TargetVersion: string
    /** Whether a pre-roll state dump is taken before the swap. */
    DumpBeforeRoll: boolean
}

/**
 * Where the roll publishes each lifecycle transition it makes, so the console's status read reflects the roll as it
 * happens. `runningDigest` is the image the component was running when the roll began — the engine reports it with every
 * transition so a later manual rollback has the recorded previous image to target, even if the roll fails.
 */
export interface IRollReporter
{
    /** `reason` is set only on a terminal failure report (`Failed`, or the `RolledBack` that names why the roll was
     *  abandoned); it names the step that failed and the host error, so the status read can show why a roll did not land. */
    Report(status: ControlPlaneIntentStatus, runningDigest: string, reason?: string): Promise<void>
}

/**
 * The health-gated roll of one control-plane component to a verified target image, with automatic rollback. It drives
 * the host steps in the runbook's order — pre-roll dump, Quadlet snapshot, image swap, restart, health gate — and, if
 * the component does not come healthy within the gate's timeout (or any step after the snapshot throws), restores the
 * snapshot and rolls back, so the plane is never left on a failed image. It owns the whole sequence over the host-
 * operations seam and its own in-flight state (the previous digest, the taken snapshot): because the executor runs as a
 * separate host unit, this keeps running while the component it rolls restarts, so a component that never comes healthy
 * cannot strand the roll — the engine still restores and reports. The target digest is the platform-signed, pinned
 * image; the engine re-pulls it (through the swap) and never resolves a tag, so the running image is exactly the order's.
 */
export class ControlPlaneRoll
{
    /** The free space a roll requires before its pull, so it refuses early instead of failing mid-unpack (~1.5 GiB). */
    private static readonly DefaultMinFreeBytes = 1_610_612_736
    /** The reason a roll records when it refuses before the pull for want of disk — the one failure with no exception. */
    private static readonly InsufficientDiskReason = 'insufficient free disk to pull the target image'
    /** The reason a roll records when the target image came up but never passed its health gate (no exception thrown). */
    private static readonly HealthGateReason = 'the target image did not pass its health gate'
    /** The reason a roll records when the restored snapshot itself never came healthy after a rollback. */
    private static readonly RollbackUnhealthyReason = 'the restored image did not pass its health gate after rollback'
    private static readonly DumpStep = 'pre-roll dump'
    private static readonly SnapshotStep = 'quadlet snapshot'
    private static readonly SwapStep = 'image swap or restart'
    private static readonly RestoreStep = 'rollback restore'
    private static readonly StepSeparator = ' failed: '
    /** Reasons are stored and cross the report wire; a runaway host error is clamped so one report never blows the body limit. */
    private static readonly MaxReasonLength = 500

    public constructor(private readonly host: IHostOperations, private readonly reporter: IRollReporter, private readonly minFreeBytes: number = ControlPlaneRoll.DefaultMinFreeBytes)
    {
    }

    /**
     * Runs the verified order to a terminal status: `Done` when the component came healthy on the target image,
     * `RolledBack` when the roll failed its health gate and the snapshot was restored healthy, or `Failed` when the roll
     * was abandoned before any image change or the rollback itself did not come healthy. Idempotent: an order for the
     * image the component already runs is a no-op `Done`.
     */
    public async Run(order: IRollOrder): Promise<ControlPlaneIntentStatus>
    {
        const from = await this.host.RunningDigest(order.Component)
        if (from === order.TargetDigest)
        {
            await this.reporter.Report(ControlPlaneIntentStatus.Done, from)
            return ControlPlaneIntentStatus.Done
        }
        if (await this.host.FreeBytes(order.Component) < this.minFreeBytes)
        {
            // Refuse before any dump or pull: too little disk to unpack the image, which would otherwise fail mid-unpack
            // (`no space left on device`) after the snapshot and force a rollback. Fail clean, leaving the component untouched.
            return this.Failed(from, ControlPlaneRoll.InsufficientDiskReason)
        }
        if (order.DumpBeforeRoll && !await this.Dump(order, from))
        {
            return ControlPlaneIntentStatus.Failed
        }
        try
        {
            await this.host.Snapshot(order.Component)
        }
        catch (error)
        {
            // No snapshot was taken and the image is unchanged: abandon without a rollback.
            return this.Failed(from, ControlPlaneRoll.ReasonOf(ControlPlaneRoll.SnapshotStep, error))
        }
        return this.SwapAndGate(order, from)
    }

    private async Dump(order: IRollOrder, from: string): Promise<boolean>
    {
        await this.reporter.Report(ControlPlaneIntentStatus.Dumping, from)
        try
        {
            await this.host.Dump(order.Component, order.TargetVersion)
            return true
        }
        catch (error)
        {
            // The dump failed before any image change: abandon the roll, leaving the component untouched.
            await this.reporter.Report(ControlPlaneIntentStatus.Failed, from, ControlPlaneRoll.ReasonOf(ControlPlaneRoll.DumpStep, error))
            return false
        }
    }

    /**
     * Removes the superseded images after a successful roll, keeping the new target and the image it replaced (so a later
     * `platform.control-plane.rollback` still has its local image). Best-effort: the roll is already `Done`, so a failed
     * reap never changes its outcome.
     */
    private async Reap(order: IRollOrder, from: string): Promise<void>
    {
        try
        {
            await this.host.Reap(order.Component, [order.TargetDigest, from])
        }
        catch
        {
            // Housekeeping only: a store that could not be pruned is left as it is; the component is healthy on the target.
        }
    }

    private async SwapAndGate(order: IRollOrder, from: string): Promise<ControlPlaneIntentStatus>
    {
        // The cause the rollback records when it reports `RolledBack`: the health gate by default, the host error if a step threw.
        let cause = ControlPlaneRoll.HealthGateReason
        try
        {
            await this.reporter.Report(ControlPlaneIntentStatus.Swapping, from)
            await this.host.Swap(order.Component, order.TargetDigest)
            await this.reporter.Report(ControlPlaneIntentStatus.Restarting, from)
            await this.host.Apply(order.Component)
            if (await this.host.AwaitHealthy(order.Component))
            {
                await this.reporter.Report(ControlPlaneIntentStatus.Healthy, from)
                await this.reporter.Report(ControlPlaneIntentStatus.Done, from)
                await this.Reap(order, from)
                return ControlPlaneIntentStatus.Done
            }
        }
        catch (error)
        {
            // Fall through to the rollback: the snapshot was taken, so the image may be swapped — restore it.
            cause = ControlPlaneRoll.ReasonOf(ControlPlaneRoll.SwapStep, error)
        }
        return this.Rollback(order, from, cause)
    }

    private async Rollback(order: IRollOrder, from: string, cause: string): Promise<ControlPlaneIntentStatus>
    {
        try
        {
            await this.host.Restore(order.Component)
        }
        catch (error)
        {
            return this.Failed(from, ControlPlaneRoll.ReasonOf(ControlPlaneRoll.RestoreStep, error))
        }
        if (await this.host.AwaitHealthy(order.Component))
        {
            // The plane is healthy again on the previous image; the recorded reason is why the roll was abandoned.
            await this.reporter.Report(ControlPlaneIntentStatus.RolledBack, from, cause)
            return ControlPlaneIntentStatus.RolledBack
        }
        return this.Failed(from, ControlPlaneRoll.RollbackUnhealthyReason)
    }

    private async Failed(from: string, reason: string): Promise<ControlPlaneIntentStatus>
    {
        await this.reporter.Report(ControlPlaneIntentStatus.Failed, from, reason)
        return ControlPlaneIntentStatus.Failed
    }

    /** Composes a failure reason from the step that failed and the host error's message, clamped to a storable length. */
    private static ReasonOf(step: string, error: unknown): string
    {
        const C = ControlPlaneRoll
        const message = error instanceof Error ? error.message : String(error)
        const full = step + C.StepSeparator + message
        return full.length > C.MaxReasonLength ? full.slice(0, C.MaxReasonLength) : full
    }
}
