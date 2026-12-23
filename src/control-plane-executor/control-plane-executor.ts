import type { SignedEnvelopeJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import type { ControlPlaneHostHealthWire } from '../control-plane/control-plane-executor-link.js'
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
    /** Reports a transition for one order; `runningDigest` is the pre-roll image, omitted when the order never verified;
     *  `reason` is set only on a terminal failure, naming the step and host error that abandoned the roll. */
    Report(id: string, status: ControlPlaneIntentStatus, runningDigest?: string, reason?: string): Promise<void>
    /** The console's view of a hosting machine's agent: whether it is fresh, and when it last reported. */
    HostHealth(machine: string): Promise<ControlPlaneHostHealthWire>
}

/** A pause between report retries, a seam so the loop is testable without real time. */
export interface ISleep
{
    (ms: number): Promise<void>
}

/** Where the executor logs report-delivery outcomes a silent give-up would otherwise hide; default `console.warn`. */
export interface IExecutorLog
{
    (line: string): void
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
    /** Where report-delivery give-ups and terminal re-deliveries are logged; default `console.warn`. */
    Log?: IExecutorLog
}

/**
 * The frontdoor host executor: on each pass it pulls the pending self-upgrade orders for the components it owns,
 * verifies each against the platform trust root (an order that does not verify is never acted on — it is reported
 * `Failed`), and runs the health-gated roll with automatic rollback. It processes one order at a time and rolls each
 * order at most once per lifetime: the roll's terminal status is remembered, so an order the admin keeps re-offering
 * because its terminal report did not land (the self-upgrade-independence window, where the executor restarts the very
 * admin it reports to) is not re-rolled — a later pass simply re-delivers the remembered terminal status until the admin
 * retires the order. An order the executor has never driven to terminal this lifetime (a fresh order, or one whose roll
 * was interrupted) is handled from the start, which the idempotent roll makes safe (an order for the running image is a
 * no-op `Done`). A report that still cannot land after its bounded retry is logged rather than dropped silently, and the
 * order it belongs to stays eligible for re-delivery on the next pass, so it is never invisibly stranded.
 */
export class ControlPlaneExecutor
{
    private static readonly DefaultReportAttempts = 5
    private static readonly FirstBackoffMs = 1_000
    private static readonly GaveUpPrefix = '[control-plane-executor] report for order '
    private static readonly GaveUpStatusOpen = ' ('
    private static readonly GaveUpStatusClose = ') did not land after attempts: '
    private static readonly RedeliverPrefix = '[control-plane-executor] re-offered already-handled order '
    private static readonly RedeliverStatusOpen = ' ('
    private static readonly RedeliverStatusClose = '); re-delivering its terminal report'
    /** Each order already driven to a terminal status this lifetime, with the pre-roll digest its terminal carried. */
    private readonly terminal = new Map<string, { Status: ControlPlaneIntentStatus; RunningDigest: string | undefined; Reason: string | undefined }>()
    private readonly reportAttempts: number
    private readonly sleep: ISleep
    private readonly log: IExecutorLog

    public constructor(private readonly options: ControlPlaneExecutorOptions)
    {
        this.reportAttempts = options.ReportAttempts ?? ControlPlaneExecutor.DefaultReportAttempts
        this.sleep = options.Sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
        this.log = options.Log ?? (line => console.warn(line))
    }

    /** One pass: pull the pending orders and, oldest first, roll each new one to a terminal status or re-deliver the
     *  terminal status of one the admin is still re-offering because its earlier report never landed. */
    public async RunOnce(): Promise<void>
    {
        const C = ControlPlaneExecutor
        const pending = await this.options.Channel.PullPending(this.options.Components)
        this.Forget(pending)
        for (const order of pending)
        {
            const recorded = this.terminal.get(order.Id)
            if (recorded === undefined)
            {
                await this.Handle(order)
            }
            else
            {
                // The admin re-offering an order the executor already drove to terminal is authoritative that the
                // terminal report never landed; re-deliver that status rather than re-rolling (which, for a failed or
                // rolled-back order, would mean re-restarting the live plane). It retires once the report lands.
                this.log(C.RedeliverPrefix + order.Id + C.RedeliverStatusOpen + recorded.Status + C.RedeliverStatusClose)
                await this.Deliver(order.Id, recorded.Status, recorded.RunningDigest, recorded.Reason)
            }
        }
    }

    /** Drops remembered terminals the admin no longer offers (it retired them), so the map tracks the live pending set. */
    private Forget(pending: readonly PendingControlPlaneOrder[]): void
    {
        const offered = new Set(pending.map(order => order.Id))
        for (const id of [...this.terminal.keys()])
        {
            if (!offered.has(id))
            {
                this.terminal.delete(id)
            }
        }
    }

    private async Handle(order: PendingControlPlaneOrder): Promise<void>
    {
        const verified = await this.Verify(order)
        if (verified === undefined)
        {
            // Verify has already reported Failed; remember it so a re-offer re-delivers Failed, never re-verifies.
            this.terminal.set(order.Id, { Status: ControlPlaneIntentStatus.Failed, RunningDigest: undefined, Reason: undefined })
            return
        }
        let runningDigest: string | undefined
        let reason: string | undefined
        const reporter: IRollReporter = { Report: (status, digest, why) => { runningDigest = digest; reason = why ?? reason; return this.Deliver(order.Id, status, digest, why) } }
        const status = await new ControlPlaneRoll(this.options.Host, reporter).Run(verified)
        this.terminal.set(order.Id, { Status: status, RunningDigest: runningDigest, Reason: reason })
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

    private async Deliver(id: string, status: ControlPlaneIntentStatus, runningDigest?: string, reason?: string): Promise<void>
    {
        const C = ControlPlaneExecutor
        let backoff = C.FirstBackoffMs
        for (let attempt = 1; attempt <= this.reportAttempts; attempt++)
        {
            try
            {
                await this.options.Channel.Report(id, status, runningDigest, reason)
                return
            }
            catch
            {
                if (attempt === this.reportAttempts)
                {
                    // The report did not land this pass. Rather than drop it silently, log it: the order stays
                    // non-terminal in the admin, which keeps re-offering it, so a later pass re-delivers this status.
                    this.log(C.GaveUpPrefix + id + C.GaveUpStatusOpen + status + C.GaveUpStatusClose + String(this.reportAttempts))
                    return
                }
                await this.sleep(backoff)
                backoff *= 2
            }
        }
    }
}
