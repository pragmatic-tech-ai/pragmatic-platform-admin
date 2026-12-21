import { ControlPlaneIntentStatus, type ControlPlaneUpgradeIntent } from './control-plane-upgrade-intent.js'

/**
 * The health a frontdoor component's running workload last reported to the control plane. `Unknown` is the only value
 * until a host executor is enrolled (Option A, gated off): with nothing acting on the signed intents, the console
 * observes no component's liveness. The executor (Task 3) reports `Healthy`/`Unhealthy` after it rolls a component and
 * passes (or fails) its health gate.
 */
export enum ControlPlaneComponentHealth
{
    /** No executor has reported the component's health yet (the only value until one is enrolled). */
    Unknown = 'unknown',
    /** The component's workload passed its health gate after the last roll. */
    Healthy = 'healthy',
    /** The component's workload is failing its health gate. */
    Unhealthy = 'unhealthy',
}

/**
 * One recorded control-plane intent as the status read exposes it: its coordinates, who published it, the approval it
 * was redeemed under, the lifecycle status the executor last reported, and the content digest of the signed envelope.
 * The signed envelope itself is deliberately omitted — it is the executor's to pull and verify, never the console's
 * status surface to echo.
 */
export type ControlPlaneIntentView =
{
    id: string
    component: string
    /** The target index digest the component must end on. */
    targetDigest: string
    /** The target release version the digest publishes as. */
    targetVersion: string
    dumpBeforeRoll: boolean
    reason: string
    publishedBy: string
    status: ControlPlaneIntentStatus
    /** Why the roll did not land, set only on a terminal failure (`Failed`/`RolledBack`); null otherwise. */
    failureReason: string | null
    /** `sha256:<hex>` of the signed core (safe to show; the signed bytes themselves are not exposed). */
    digest: string
    issuedAt: string
    expiresAt: string
    /** The approval this intent was redeemed under when it was gated (Supervised); null for a direct operator call. */
    approvalId: string | null
}

/**
 * One frontdoor component's control-plane status as the console read serves it: the index digest it is running now and
 * its health (both unknown until a host executor reports them — the gated-off state), the most recent intent recorded
 * for it, and its full intent history newest first.
 */
export type ControlPlaneComponentStatus =
{
    component: string
    /** The index digest the component is running now; null until a host executor reports it (no executor yet). */
    runningDigest: string | null
    health: ControlPlaneComponentHealth
    /** The most recent intent recorded for the component (newest by issue time), or null when none has been recorded. */
    latest: ControlPlaneIntentView | null
    /** Every recorded intent for the component, newest first. */
    history: readonly ControlPlaneIntentView[]
}

/**
 * Projects recorded self-upgrade intents into the per-component status the console read serves. It is a pure read: it
 * groups a flat list of intents by component, orders each component's intents newest first (by issue time, the id as a
 * stable tie-break), exposes the newest as `latest`, and strips the signed envelope to the view shape. The running-image
 * digest and health are not known in process until a host executor is enrolled (Option A, gated off), so every component
 * carries the `null`/`Unknown` placeholders the executor (Task 3) will fill. Nothing here reaches a host or a deploy path.
 */
export class ControlPlaneComponentStatuses
{
    public static Project(components: readonly string[], intents: readonly ControlPlaneUpgradeIntent[]): readonly ControlPlaneComponentStatus[]
    {
        return components.map(component => ControlPlaneComponentStatuses.For(component, intents))
    }

    /** The lifecycle statuses that end a roll — the running image and health are read from the newest of these. */
    private static readonly Terminal: ReadonlySet<ControlPlaneIntentStatus> = new Set([
        ControlPlaneIntentStatus.Healthy,
        ControlPlaneIntentStatus.Done,
        ControlPlaneIntentStatus.RolledBack,
        ControlPlaneIntentStatus.Failed,
    ])

    private static For(component: string, intents: readonly ControlPlaneUpgradeIntent[]): ControlPlaneComponentStatus
    {
        const ordered = intents
            .filter(intent => intent.component === component)
            .sort(ControlPlaneComponentStatuses.Newest)
        const history = ordered.map(intent => ControlPlaneComponentStatuses.ViewOf(intent))
        // The running image and health are what the newest roll that reached a terminal status left behind; until a host
        // executor reports one, both stay the gated-off placeholders (null / unknown).
        const settled = ordered.find(intent => ControlPlaneComponentStatuses.Terminal.has(intent.status))
        return {
            component,
            runningDigest: settled === undefined ? null : ControlPlaneComponentStatuses.RunningDigestOf(settled),
            health: settled === undefined ? ControlPlaneComponentHealth.Unknown : ControlPlaneComponentStatuses.HealthOf(settled),
            latest: history[0] ?? null,
            history,
        }
    }

    /** The image a settled roll left running: the target on a success, the recorded previous image after a rollback or failure. */
    private static RunningDigestOf(intent: ControlPlaneUpgradeIntent): string | null
    {
        const C = ControlPlaneComponentStatuses
        const advanced = intent.status === ControlPlaneIntentStatus.Healthy || intent.status === ControlPlaneIntentStatus.Done
        return advanced ? intent.targetDigest : intent.runningDigest
    }

    /** The component's health from a settled roll: healthy when the roll landed or rolled back cleanly, unknown on a failure. */
    private static HealthOf(intent: ControlPlaneUpgradeIntent): ControlPlaneComponentHealth
    {
        return intent.status === ControlPlaneIntentStatus.Failed ? ControlPlaneComponentHealth.Unknown : ControlPlaneComponentHealth.Healthy
    }

    /** Newest first: the later issue time wins, with the id as a stable tie-break for intents issued in the same instant. */
    private static Newest(a: ControlPlaneUpgradeIntent, b: ControlPlaneUpgradeIntent): number
    {
        if (a.issuedAt !== b.issuedAt)
        {
            return a.issuedAt < b.issuedAt ? 1 : -1
        }
        return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0)
    }

    private static ViewOf(intent: ControlPlaneUpgradeIntent): ControlPlaneIntentView
    {
        return {
            id: intent.id,
            component: intent.component,
            targetDigest: intent.targetDigest,
            targetVersion: intent.targetVersion,
            dumpBeforeRoll: intent.dumpBeforeRoll,
            reason: intent.reason,
            publishedBy: intent.publishedBy,
            status: intent.status,
            failureReason: intent.failureReason ?? null,
            digest: intent.digest,
            issuedAt: intent.issuedAt,
            expiresAt: intent.expiresAt,
            approvalId: intent.approvalId,
        }
    }
}
