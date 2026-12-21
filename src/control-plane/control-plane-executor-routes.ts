import { BadRequestProblem, HttpMethod, JsonFields, RouteAuth, type InternalApiGuard, type RequestContext, type RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ControlPlaneExecutorLink, type ControlPlaneOrderWire, type ControlPlanePullReplyWire } from './control-plane-executor-link.js'
import { ControlPlaneIntentStatus, ControlPlaneUpgradeRefusedError } from './control-plane-upgrade-intent.js'

/** What the executor link needs of the in-process control-plane service: the pending orders to hand out, and a place to
 *  apply a lifecycle report. `ControlPlaneUpgrades` satisfies it. */
export interface IControlPlaneOrderService
{
    /** The pending (non-terminal) orders for `components`, oldest first. */
    PendingOrders(components: readonly string[]): readonly ControlPlaneOrderWire[]
    /** Applies a host executor's lifecycle report to a recorded intent; refuses an unknown id. */
    Report(id: string, status: ControlPlaneIntentStatus, runningDigest?: string): Promise<unknown>
}

/**
 * The console's two internal routes for the co-located frontdoor host executor (Task 4): `GET …/orders` hands out the
 * pending self-upgrade orders for the components the executor names, and `POST …/orders/report` applies one lifecycle
 * transition back. Both are loopback/mesh only, under the executor's own HMAC bearer (a distinct link label, so the
 * executor can never present the edge's credential or the reverse) — the enrolment seam the design (§7) resolves as a
 * dedicated localhost credential, since the executor is co-located and reaches the admin's internal listener directly.
 * These routes only move the already-signed order and record the executor's say on its progress; the order's authority
 * is the platform-signed envelope the executor verifies end to end, never anything asserted here. A malformed report is
 * refused before the service is touched; an unknown-intent report answers the service's 404.
 */
export class ControlPlaneExecutorRoutes
{
    private static readonly StatusOk = 200
    private static readonly MaxReportBytes = 2048
    private static readonly IdField = 'id'
    private static readonly StatusField = 'status'
    private static readonly RunningDigestField = 'runningDigest'
    private static readonly DigestPattern = /^sha256:[0-9a-f]{64}$/
    private static readonly OkBody = { ok: true }
    private static readonly BadReportBody = 'Body must be { id, status, runningDigest? } with a known status and a sha256 digest'
    private static readonly Statuses: ReadonlySet<string> = new Set(Object.values(ControlPlaneIntentStatus))

    public constructor(private readonly service: IControlPlaneOrderService)
    {
    }

    public MountOn(routes: RouteTable, guard: InternalApiGuard): void
    {
        const C = ControlPlaneExecutorRoutes
        routes.Add({
            Method: HttpMethod.Get,
            Pattern: ControlPlaneExecutorLink.PendingPath,
            Auth: RouteAuth.Public,
            Handler: async (context: RequestContext) =>
            {
                guard.Require(context)
                const components = ControlPlaneExecutorLink.SplitComponents(context.Query.get(ControlPlaneExecutorLink.ComponentsParam) ?? undefined)
                const reply: ControlPlanePullReplyWire = { orders: this.service.PendingOrders(components) }
                context.WriteJson(C.StatusOk, reply)
            },
        })
        routes.Add({
            Method: HttpMethod.Post,
            Pattern: ControlPlaneExecutorLink.ReportPath,
            Auth: RouteAuth.Public,
            BodyLimit: C.MaxReportBytes,
            Handler: async (context: RequestContext) =>
            {
                guard.Require(context)
                await this.HandleReport(context)
            },
        })
    }

    private async HandleReport(context: RequestContext): Promise<void>
    {
        const C = ControlPlaneExecutorRoutes
        const report = C.ReportOf(await context.ReadJson())
        try
        {
            await this.service.Report(report.id, report.status, report.runningDigest)
        }
        catch (error)
        {
            if (error instanceof ControlPlaneUpgradeRefusedError)
            {
                context.WriteJson(error.Status, { error: error.message, code: error.Code })
                return
            }
            throw error
        }
        context.WriteJson(C.StatusOk, C.OkBody)
    }

    private static ReportOf(body: unknown): { id: string; status: ControlPlaneIntentStatus; runningDigest?: string }
    {
        const C = ControlPlaneExecutorRoutes
        if (!JsonFields.IsObject(body))
        {
            throw new BadRequestProblem(C.BadReportBody)
        }
        const id = body[C.IdField]
        const status = body[C.StatusField]
        const runningDigest = body[C.RunningDigestField]
        if (typeof id !== 'string' || id.length === 0 || typeof status !== 'string' || !C.Statuses.has(status))
        {
            throw new BadRequestProblem(C.BadReportBody)
        }
        if (runningDigest !== undefined && (typeof runningDigest !== 'string' || !C.DigestPattern.test(runningDigest)))
        {
            throw new BadRequestProblem(C.BadReportBody)
        }
        return { id, status: status as ControlPlaneIntentStatus, ...(runningDigest === undefined ? {} : { runningDigest }) }
    }
}
