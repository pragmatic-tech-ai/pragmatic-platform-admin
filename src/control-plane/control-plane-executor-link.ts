import type { SignedEnvelopeJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { ControlPlaneIntentStatus } from './control-plane-upgrade-intent.js'

/** One pending order on the wire: the record id the executor reports against, the component the record names, and the
 *  platform-signed `MessageKind.ControlPlaneUpgrade` envelope the executor verifies before acting. */
export interface ControlPlaneOrderWire
{
    id: string
    component: string
    envelope: SignedEnvelopeJson
}

/** The pull reply: the pending (non-terminal) orders the console holds for the requested components, oldest first. */
export interface ControlPlanePullReplyWire
{
    orders: readonly ControlPlaneOrderWire[]
}

/** The report request body: a lifecycle transition for one order, with the pre-roll running image when the roll began. */
export interface ControlPlaneReportWire
{
    id: string
    status: ControlPlaneIntentStatus
    runningDigest?: string
    /** Set only on a terminal failure: the step and host error that abandoned the roll, for the status read to surface. */
    reason?: string
}

/**
 * The contract of the console's control-plane executor link: the two internal routes the co-located host executor
 * reaches on the admin's internal listener (pull the pending self-upgrade orders it owns, report each lifecycle
 * transition back), the components query parameter, and the HMAC link label that keys the executor's bearer apart from
 * every other internal caller's. Both ends — the admin route (`ControlPlaneExecutorRoutes`) and the host channel
 * (`HttpUpgradeChannel`) — build their shapes from this one place, so the wire stays in step without a shared-package
 * release (both ship in the platform-admin image). The routes are loopback/mesh only, under the executor bearer; the
 * order's authority is the signed envelope the executor verifies end to end, never anything the console asserts here.
 */
export class ControlPlaneExecutorLink
{
    /** The HMAC label the executor's bearer is derived under — distinct from the edge's, so the same secret still keys a
     *  different bearer and the executor can never present the edge's credential, or the reverse. */
    public static readonly CredentialLabel = 'pragmatic-control-plane-executor/v1'
    /** GET: the pending orders the executor pulls for the components it owns (oldest first). */
    public static readonly PendingPath = '/internal/v1/control-plane/orders'
    /** POST: one lifecycle transition the executor reports for an order it pulled. */
    public static readonly ReportPath = '/internal/v1/control-plane/orders/report'
    /** The components to pull for, comma-separated (e.g. `platform-admin`). */
    public static readonly ComponentsParam = 'components'
    private static readonly ComponentSeparator = ','

    /** Joins the components for the pull query. */
    public static JoinComponents(components: readonly string[]): string
    {
        return components.join(ControlPlaneExecutorLink.ComponentSeparator)
    }

    /** Splits the pull query's components, dropping blanks (a missing or empty parameter yields no components). */
    public static SplitComponents(raw: string | undefined): readonly string[]
    {
        if (raw === undefined)
        {
            return []
        }
        return raw.split(ControlPlaneExecutorLink.ComponentSeparator).map(each => each.trim()).filter(each => each.length > 0)
    }
}
