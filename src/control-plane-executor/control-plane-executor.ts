import type { SignedEnvelopeJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { ControlPlaneIntentStatus } from '../control-plane/control-plane-upgrade-intent.js'
import type { ControlPlaneOrderVerifier } from './control-plane-order-verifier.js'
import type { IHostOperations } from './control-plane-host-operations.js'
import { ControlPlaneRoll, type IRollReporter } from './control-plane-roll.js'

/** One pending self-upgrade order as the executor pulls it: the record id to report against and its signed envelope. */
export interface PendingControlPlaneOrder
{
    /** The intent record id the executor reports lifecycle transitions against. */
    Id: string
    /** The component the order's record names (cross-checked against the signed body). */
    Component: string
    /** The platform-signed `MessageKind.ControlPlaneUpgrade` envelope the executor verifies before acting. */
    Envelope: SignedEnvelopeJson
}

/**
 * The executor's transport to the control plane: pulls the pending orders for the components it owns and reports each
 * lifecycle transition back. The co-located executor reaches the admin's localhost listener; how it is enrolled to pull
 * and report (the credential, the route) is the deployment seam this interface hides, so the executor's logic is the
 * same whatever the channel. The admin returns only non-terminal orders, so a terminal report retires an order and a
 * later pull does not return it again.
 */
export interface IUpgradeChannel
{
    /** The pending (non-terminal) orders the admin holds for `components`, oldest first. */
    PullPending(components: readonly string[]): Promise<readonly PendingControlPlaneOrder[]>
    /** Reports a transition for one order; `runningDigest` is the pre-roll image, omitted when the order never verified. */
    Report(id: string, status: ControlPlaneIntentStatus, runningDigest?: string): Promise<void>
}

/** A pause between report retries, a seam so the loop is testable without real time. */
export interface ISleep
{
    (ms: number): Promise<void>
}

export interface ControlPlaneExecutorOptions
{
    Channel: IUpgradeChannel
    Verifier: ControlPlaneOrderVerifier
    Host: IHostOperations
    /** The components this executor owns (platform-admin, for now). */
    Components: readonly string[]
    /** How many times a report is attempted before the transition is dropped (the admin restart window needs a few). */
    ReportAttempts?: number
    /** The backoff between report attempts; default real time. */
    Sleep?: ISleep
}

/**
 * The frontdoor host executor: on each pass it pulls the pending self-upgrade orders for the components it owns,
 * verifies each against the platform trust root (an order that does not verify is never acted on — it is reported
 * `Failed`), and runs the health-gated roll with automatic rollback. It processes one order at a time and never re-runs
 * an order it has already handled this lifetime; because the admin returns only non-terminal orders and the roll is
 * idempotent (an order for the running image is a no-op), it also does not re-roll across a restart. Each transition is
 * reported with a bounded retry so a terminal status still lands through the window in which the executor restarts the
 * very admin it reports to (the self-upgrade-independence case) — the roll completes on the engine's own held state
 * regardless of whether the admin is up mid-roll.
 */
export class ControlPlaneExecutor
{
    private static readonly DefaultReportAttempts = 5
    private static readonly FirstBackoffMs = 1_000
    private readonly seen = new Set<string>()
    private readonly reportAttempts: number
    private readonly sleep: ISleep

    public constructor(private readonly options: ControlPlaneExecutorOptions)
    {
        this.reportAttempts = options.ReportAttempts ?? ControlPlaneExecutor.DefaultReportAttempts
        this.sleep = options.Sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
    }

    /** One pass: pull the pending orders and roll each new one to a terminal status, oldest first. */
    public async RunOnce(): Promise<void>
    {
        const pending = await this.options.Channel.PullPending(this.options.Components)
        for (const order of pending)
        {
            if (!this.seen.has(order.Id))
            {
                this.seen.add(order.Id)
                await this.Handle(order)
            }
        }
    }

    private async Handle(order: PendingControlPlaneOrder): Promise<void>
    {
        const verified = await this.Verify(order)
        if (verified === undefined)
        {
            return
        }
        const reporter: IRollReporter = { Report: (status, runningDigest) => this.Deliver(order.Id, status, runningDigest) }
        await new ControlPlaneRoll(this.options.Host, reporter).Run(verified)
    }

    private async Verify(order: PendingControlPlaneOrder): Promise<{ Component: string; TargetDigest: string; TargetVersion: string; DumpBeforeRoll: boolean } | undefined>
    {
        try
        {
            const body = (await this.options.Verifier.Verify(order.Envelope)).Body
            if (body.Component !== order.Component)
            {
                // The signed component must match the record the order was pulled under; a mismatch is never acted on.
                await this.Deliver(order.Id, ControlPlaneIntentStatus.Failed)
                return undefined
            }
            return body
        }
        catch
        {
            // A mis-signed, tampered, expired or replayed order is never rolled; it is reported failed and left alone.
            await this.Deliver(order.Id, ControlPlaneIntentStatus.Failed)
            return undefined
        }
    }

    private async Deliver(id: string, status: ControlPlaneIntentStatus, runningDigest?: string): Promise<void>
    {
        const C = ControlPlaneExecutor
        let backoff = C.FirstBackoffMs
        for (let attempt = 1; attempt <= this.reportAttempts; attempt++)
        {
            try
            {
                await this.options.Channel.Report(id, status, runningDigest)
                return
            }
            catch
            {
                if (attempt === this.reportAttempts)
                {
                    return
                }
                await this.sleep(backoff)
                backoff *= 2
            }
        }
    }
}
