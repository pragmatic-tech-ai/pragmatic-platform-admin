import { BadRequestProblem, HttpMethod, JsonFields, RouteAuth, type InternalApiGuard, type RequestContext, type RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { HostRegistry } from '../hosts/host-registry.js'
import type { HostRecord } from '../hosts/host-record.js'
import { ControlPlaneExecutorLink, type ControlPlaneHostHealthWire, type ControlPlaneOrderWire, type ControlPlanePullReplyWire } from './control-plane-executor-link.js'
import { ControlPlaneIntentStatus, ControlPlaneUpgradeRefusedError } from './control-plane-upgrade-intent.js'

/** What the executor link needs of the in-process control-plane service: the pending orders to hand out, and a place to
 *  apply a lifecycle report. `ControlPlaneUpgrades` satisfies it. */
export interface IControlPlaneOrderService
{
    /** The pending (non-terminal) orders for `components`, oldest first. */
    PendingOrders(components: readonly string[]): readonly ControlPlaneOrderWire[]
    /** Applies a host executor's lifecycle report to a recorded intent; refuses an unknown id. `reason` is set only on a
     *  terminal failure, naming the step and host error that abandoned the roll. */
    Report(id: string, status: ControlPlaneIntentStatus, runningDigest?: string, reason?: string): Promise<unknown>
}

/** What the executor link needs of the enrolled hosts: their records. `HostRegistry` satisfies it. */
export interface IControlPlaneHostDirectory
{
    /** Every enrolled host. */
    List(): readonly HostRecord[]
}

/**
 * The console's internal routes for the co-located frontdoor host executor (Task 4): `GET …/orders` hands out the
 * pending self-upgrade orders for the components the executor names, and `POST …/orders/report` applies one lifecycle
 * transition back. Both are loopback/mesh only, under the executor's own HMAC bearer (a distinct link label, so the
 * executor can never present the edge's credential or the reverse) — the enrolment seam the design (§7) resolves as a
 * dedicated localhost credential, since the executor is co-located and reaches the admin's internal listener directly.
 * These routes only move the already-signed order and record the executor's say on its progress; the order's authority
 * is the platform-signed envelope the executor verifies end to end, never anything asserted here. A malformed report is
 * refused before the service is touched; an unknown-intent report answers the service's 404. Given the host directory,
 * `GET …/host-health` also answers what the console last heard from one machine's agent (404 for an unknown machine),
 * which the executor's health gate reads after it recreates a host agent.
 */
export class ControlPlaneExecutorRoutes
{
    private static readonly StatusOk = 200
    private static readonly StatusNotFound = 404
    private static readonly UnknownHostBody = { error: 'No host is enrolled under that machine name' }
    private static readonly MaxReportBytes = 2048
    private static readonly IdField = 'id'
    private static readonly StatusField = 'status'
    private static readonly RunningDigestField = 'runningDigest'
    private static readonly ReasonField = 'reason'
    private static readonly MaxReasonLength = 1024
    private static readonly DigestPattern = /^sha256:[0-9a-f]{64}$/
    private static readonly OkBody = { ok: true }
    private static readonly BadReportBody = 'Body must be { id, status, runningDigest?, reason? } with a known status, a sha256 digest and a reason of at most 1024 characters'
    private static readonly Statuses: ReadonlySet<string> = new Set(Object.values(ControlPlaneIntentStatus))

    public constructor(private readonly service: IControlPlaneOrderService, private readonly hosts?: IControlPlaneHostDirectory, private readonly now: () => Date = () => new Date())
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
        const hosts = this.hosts
        if (hosts !== undefined)
        {
            routes.Add({
                Method: HttpMethod.Get,
                Pattern: ControlPlaneExecutorLink.HostHealthPath,
                Auth: RouteAuth.Public,
                Handler: async (context: RequestContext) =>
                {
                    guard.Require(context)
                    this.HandleHostHealth(context, hosts)
                },
            })
        }
    }

    private HandleHostHealth(context: RequestContext, hosts: IControlPlaneHostDirectory): void
    {
        const C = ControlPlaneExecutorRoutes
        const machine = context.Query.get(ControlPlaneExecutorLink.MachineParam)
        const host = C.NewestOf(hosts.List().filter(each => each.machine === machine))
        if (host === undefined)
        {
            context.WriteJson(C.StatusNotFound, C.UnknownHostBody)
            return
        }
        const reply: ControlPlaneHostHealthWire = { fresh: HostRegistry.IsFresh(host, this.now()), lastReportAt: host.lastReportAt ?? null, agentVersion: host.agentVersion ?? null }
        context.WriteJson(C.StatusOk, reply)
    }

    /** The record that reported last: a machine enrolled again with a new host code leaves its old record behind. */
    private static NewestOf(records: readonly HostRecord[]): HostRecord | undefined
    {
        let newest: HostRecord | undefined
        for (const record of records)
        {
            if (newest === undefined || (record.lastReportAt ?? '') > (newest.lastReportAt ?? ''))
            {
                newest = record
            }
        }
        return newest
    }

    private async HandleReport(context: RequestContext): Promise<void>
    {
        const C = ControlPlaneExecutorRoutes
        const report = C.ReportOf(await context.ReadJson())
        try
        {
            await this.service.Report(report.id, report.status, report.runningDigest, report.reason)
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

    private static ReportOf(body: unknown): { id: string; status: ControlPlaneIntentStatus; runningDigest?: string; reason?: string }
    {
        const C = ControlPlaneExecutorRoutes
        if (!JsonFields.IsObject(body))
        {
            throw new BadRequestProblem(C.BadReportBody)
        }
        const id = body[C.IdField]
        const status = body[C.StatusField]
        const runningDigest = body[C.RunningDigestField]
        const reason = body[C.ReasonField]
        if (typeof id !== 'string' || id.length === 0 || typeof status !== 'string' || !C.Statuses.has(status))
        {
            throw new BadRequestProblem(C.BadReportBody)
        }
        if (runningDigest !== undefined && (typeof runningDigest !== 'string' || !C.DigestPattern.test(runningDigest)))
        {
            throw new BadRequestProblem(C.BadReportBody)
        }
        if (reason !== undefined && (typeof reason !== 'string' || reason.length === 0 || reason.length > C.MaxReasonLength))
        {
            throw new BadRequestProblem(C.BadReportBody)
        }
        return { id, status: status as ControlPlaneIntentStatus, ...(runningDigest === undefined ? {} : { runningDigest }), ...(reason === undefined ? {} : { reason }) }
    }
}
