import { type ControlPlaneIntentKind, type ControlPlaneIntentStatus, type ControlPlaneUpgradeIntent } from './control-plane-upgrade-intent.js'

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
 * was redeemed under, the lifecycle status the executor last reported, and the content digest of the signed core. The
 * signed envelope text, the detached signature and the signing-key reference are deliberately omitted — those are the
 * executor's to pull and verify, never the console's status surface to echo.
 */
export type ControlPlaneIntentView =
{
    id: string
    component: string
    kind: ControlPlaneIntentKind
    /** The target index digest for an upgrade; null for a rollback. */
    targetDigest: string | null
    /** The target release version for an upgrade; null for a rollback. */
    targetVersion: string | null
    dumpBeforeRoll: boolean
    reason: string
    publishedBy: string
    status: ControlPlaneIntentStatus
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

    private static For(component: string, intents: readonly ControlPlaneUpgradeIntent[]): ControlPlaneComponentStatus
    {
        const history = intents
            .filter(intent => intent.component === component)
            .sort(ControlPlaneComponentStatuses.Newest)
            .map(intent => ControlPlaneComponentStatuses.ViewOf(intent))
        return {
            component,
            // No executor is enrolled yet, so the console cannot know the running image or the component's health.
            runningDigest: null,
            health: ControlPlaneComponentHealth.Unknown,
            latest: history[0] ?? null,
            history,
        }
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
            kind: intent.kind,
            targetDigest: intent.targetDigest,
            targetVersion: intent.targetVersion,
            dumpBeforeRoll: intent.dumpBeforeRoll,
            reason: intent.reason,
            publishedBy: intent.publishedBy,
            status: intent.status,
            digest: intent.digest,
            issuedAt: intent.issuedAt,
            expiresAt: intent.expiresAt,
            approvalId: intent.approvalId,
        }
    }
}
