import {
    ApprovalStatus,
    AuthorizationOutcome,
    AutomationCeiling,
    AutomationPrincipal,
    ClaimsAuthorizer,
    HttpMethod,
    RouteAuth,
    type AutomationGate,
    type RequestContext,
    type RouteTable,
    type SessionRecord,
} from '@pragmatic-tech-ai/pragmatic-app-host'
import type { GroupApproval } from './group-approval.js'
import { CanonicalJson } from './canonical-json.js'
import { GroupDecisionKind, GroupRedeemKind, type GroupApprovalGate, type GroupExecutionReport, type GroupItemRequest } from './group-approval-gate.js'

/** Who may read every group and resolve one: a tenant role and/or this application's role (mirrors the single-approval
 *  endpoint's resolver). */
export interface GroupApprovalEndpointOptions
{
    Console: string
    Resolver: { Role?: string | readonly string[], AppRole?: string | readonly string[] }
}

/**
 * The group-approval surface of a console, mounted beside the single-approval endpoint: queue a group (the service
 * principal, Autonomous — the governance is the group's own approval), read groups, and approve / refuse / redeem one.
 * Approve and refuse are catalogued `None`, so the gate keeps every service principal out and only a human holding the
 * Resolver role runs them; queue and redeem are the service principal's and refuse any human (a human has no agent
 * principal id). State is the group gate's own. This layer validates input and projects views; the freeze, digest,
 * one-shot redeem and ceiling checks are the gate's.
 */
export class GroupApprovalEndpoint
{
    private static readonly DefaultPrefix = '/api/automation'
    private static readonly GroupsPath = '/groups'
    private static readonly GroupPath = '/groups/:id'
    private static readonly RedeemPath = '/groups/:id/redeem'
    private static readonly ApprovePath = '/groups/:id/approve'
    private static readonly RefusePath = '/groups/:id/refuse'
    private static readonly IdParam = 'id'
    private static readonly StatusQuery = 'status'
    private static readonly ActionIdInfix = '.automation.'
    private static readonly QueueVerb = 'group-queue'
    private static readonly RedeemVerb = 'group-redeem'
    private static readonly ApproveVerb = 'group-approve'
    private static readonly RefuseVerb = 'group-refuse'

    private static readonly StatusOk = 200
    private static readonly StatusAccepted = 202
    private static readonly StatusBadRequest = 400
    private static readonly StatusForbidden = 403
    private static readonly StatusNotFound = 404
    private static readonly StatusConflict = 409
    private static readonly StatusUnprocessable = 422
    private static readonly ListLimit = 200
    private static readonly ReasonMin = 1
    private static readonly ReasonMax = 500

    private static readonly ItemsField = 'items'
    private static readonly MethodField = 'method'
    private static readonly PathField = 'path'
    private static readonly BodyField = 'body'
    private static readonly ReasonField = 'reason'
    private static readonly ErrorField = 'error'
    private static readonly ProblemsField = 'problems'
    private static readonly GroupField = 'group'
    private static readonly GroupsField = 'groups'
    private static readonly ReportField = 'report'
    private static readonly IndexField = 'index'
    private static readonly ActionField = 'action'
    private static readonly CeilingField = 'ceiling'
    private static readonly GroupIdField = 'groupId'
    private static readonly ResolvedByField = 'resolvedBy'
    private static readonly ExecutedField = 'executed'
    private static readonly FailedField = 'failed'
    private static readonly SkippedField = 'skipped'
    private static readonly OutcomeField = 'outcome'
    private static readonly StatusField = 'status'

    private static readonly InvalidGroupError = 'invalid_group'
    private static readonly RefusedError = 'group_refused'
    private static readonly ConflictError = 'group_conflict'
    private static readonly NotPendingError = 'group_not_pending'
    private static readonly NotFoundError = 'not_found'
    private static readonly ForbiddenError = 'forbidden'
    private static readonly InvalidReasonError = 'invalid_reason'

    private static readonly NoItems = 'the group must carry an items array'
    private static readonly BadItem = 'each item needs a string method and path; body, when present, is an object or array'
    private static readonly ApprovedNoteSuffix = ' approved'
    private static readonly RefusedNoteSuffix = ' refused'
    private static readonly GroupNotePrefix = 'group '
    private static readonly RedeemedNoteInfix = ' redeemed: executed '
    private static readonly RedeemedNoteFailed = ', failed '
    private static readonly RedeemedNoteSkipped = ', skipped '

    private readonly resolverAuthorizer = new ClaimsAuthorizer()

    public constructor(
        private readonly groups: GroupApprovalGate,
        private readonly automation: AutomationGate,
        private readonly options: GroupApprovalEndpointOptions)
    {
    }

    public Register(table: RouteTable, prefix: string = GroupApprovalEndpoint.DefaultPrefix): void
    {
        const K = GroupApprovalEndpoint
        const resolver = this.options.Resolver
        const id = (verb: string): string => this.options.Console + K.ActionIdInfix + verb
        table
            .Add({ Method: HttpMethod.Post, Pattern: prefix + K.GroupsPath, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole, ActionId: id(K.QueueVerb), Ceiling: AutomationCeiling.Autonomous, Handler: ctx => this.Queue(ctx) })
            .Add({ Method: HttpMethod.Get, Pattern: prefix + K.GroupsPath, Auth: RouteAuth.Session, Role: ClaimsAuthorizer.AnySignedIn, Handler: ctx => this.List(ctx) })
            .Add({ Method: HttpMethod.Get, Pattern: prefix + K.GroupPath, Auth: RouteAuth.Session, Role: ClaimsAuthorizer.AnySignedIn, Handler: ctx => this.Get(ctx) })
            .Add({ Method: HttpMethod.Post, Pattern: prefix + K.RedeemPath, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole, ActionId: id(K.RedeemVerb), Ceiling: AutomationCeiling.Autonomous, Handler: ctx => this.Redeem(ctx) })
            .Add({ Method: HttpMethod.Post, Pattern: prefix + K.ApprovePath, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole, ActionId: id(K.ApproveVerb), Ceiling: AutomationCeiling.None, Handler: ctx => this.Approve(ctx) })
            .Add({ Method: HttpMethod.Post, Pattern: prefix + K.RefusePath, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole, ActionId: id(K.RefuseVerb), Ceiling: AutomationCeiling.None, Handler: ctx => this.Refuse(ctx) })
    }

    private async Queue(ctx: RequestContext): Promise<void>
    {
        const K = GroupApprovalEndpoint
        const session = ctx.RequireSession()
        if (!AutomationPrincipal.IsService(session))
        {
            ctx.WriteJson(K.StatusForbidden, { [K.ErrorField]: K.ForbiddenError })
            return
        }
        const principal = AutomationPrincipal.IdOf(session)
        const raw = await ctx.ReadJsonObject()
        const requests = K.ParseItems(raw)
        if (typeof requests === 'string')
        {
            ctx.WriteJson(K.StatusBadRequest, { [K.ErrorField]: K.InvalidGroupError, [K.ProblemsField]: [requests] })
            return
        }
        const decision = await this.groups.Queue(principal, requests)
        if (decision.Kind === GroupDecisionKind.Queued)
        {
            const now = this.automation.Clock()
            ctx.WriteJson(K.StatusAccepted, { [K.GroupField]: decision.Group.ToView(now, this.groups.LinkFor(decision.Group)) })
            return
        }
        ctx.WriteJson(K.StatusUnprocessable, {
            [K.ErrorField]: K.RefusedError,
            [K.ReasonField]: decision.Reason,
            [K.IndexField]: decision.Index,
            [K.ActionField]: decision.ActionId,
            [K.CeilingField]: decision.Ceiling,
        })
    }

    private async List(ctx: RequestContext): Promise<void>
    {
        const K = GroupApprovalEndpoint
        const session = ctx.RequireSession()
        let principal: string | undefined
        if (AutomationPrincipal.IsService(session))
        {
            principal = AutomationPrincipal.IdOf(session)
        }
        else if (!this.IsResolver(session))
        {
            ctx.WriteJson(K.StatusForbidden, { [K.ErrorField]: K.ForbiddenError })
            return
        }
        const status = K.ParseStatus(ctx.Query.get(K.StatusQuery))
        const now = this.automation.Clock()
        const list = await this.groups.Groups.List(status, now, K.ListLimit, principal)
        ctx.WriteJson(K.StatusOk, { [K.GroupsField]: list.map(group => this.View(group, now)) })
    }

    private async Get(ctx: RequestContext): Promise<void>
    {
        const K = GroupApprovalEndpoint
        const session = ctx.RequireSession()
        const now = this.automation.Clock()
        const group = await this.groups.Groups.Get(ctx.Param(K.IdParam))
        if (AutomationPrincipal.IsService(session))
        {
            if (group === undefined || group.Principal !== AutomationPrincipal.IdOf(session))
            {
                ctx.WriteJson(K.StatusNotFound, { [K.ErrorField]: K.NotFoundError })
                return
            }
            ctx.WriteJson(K.StatusOk, this.View(group, now))
            return
        }
        if (!this.IsResolver(session))
        {
            ctx.WriteJson(K.StatusForbidden, { [K.ErrorField]: K.ForbiddenError })
            return
        }
        if (group === undefined)
        {
            ctx.WriteJson(K.StatusNotFound, { [K.ErrorField]: K.NotFoundError })
            return
        }
        ctx.WriteJson(K.StatusOk, this.View(group, now))
    }

    private async Approve(ctx: RequestContext): Promise<void>
    {
        const K = GroupApprovalEndpoint
        const id = ctx.Param(K.IdParam)
        const now = this.automation.Clock()
        const policy = await this.automation.Policies.Load()
        const ticketExpiresAt = new Date(now.getTime() + policy.TicketLifetimeMs)
        const ok = await this.groups.Groups.Resolve(id, ApprovalStatus.Approved, this.ActorOf(ctx), undefined, ticketExpiresAt, now)
        if (!ok)
        {
            ctx.WriteJson(K.StatusConflict, { [K.ErrorField]: K.NotPendingError })
            return
        }
        ctx.NoteAudit(K.GroupNotePrefix + id + K.ApprovedNoteSuffix)
        await this.WriteGroup(ctx, id, now)
    }

    private async Refuse(ctx: RequestContext): Promise<void>
    {
        const K = GroupApprovalEndpoint
        const id = ctx.Param(K.IdParam)
        const body = await ctx.ReadJsonObject()
        const reason = body[K.ReasonField]
        if (typeof reason !== 'string' || reason.length < K.ReasonMin || reason.length > K.ReasonMax)
        {
            ctx.WriteJson(K.StatusBadRequest, { [K.ErrorField]: K.InvalidReasonError })
            return
        }
        const now = this.automation.Clock()
        const ok = await this.groups.Groups.Resolve(id, ApprovalStatus.Refused, this.ActorOf(ctx), reason, undefined, now)
        if (!ok)
        {
            ctx.WriteJson(K.StatusConflict, { [K.ErrorField]: K.NotPendingError })
            return
        }
        ctx.NoteAudit(K.GroupNotePrefix + id + K.RefusedNoteSuffix)
        await this.WriteGroup(ctx, id, now)
    }

    private async Redeem(ctx: RequestContext): Promise<void>
    {
        const K = GroupApprovalEndpoint
        const session = ctx.RequireSession()
        if (!AutomationPrincipal.IsService(session))
        {
            ctx.WriteJson(K.StatusForbidden, { [K.ErrorField]: K.ForbiddenError })
            return
        }
        const principal = AutomationPrincipal.IdOf(session)
        const id = ctx.Param(K.IdParam)
        const decision = await this.groups.Redeem(principal, { Actor: session.Subject, Session: session }, id, undefined)
        if (decision.Kind === GroupRedeemKind.Conflict)
        {
            ctx.WriteJson(K.StatusConflict, { [K.ErrorField]: K.ConflictError, [K.ReasonField]: decision.Reason })
            return
        }
        const report = decision.Report
        ctx.NoteAudit(K.GroupNotePrefix + id + K.RedeemedNoteInfix + report.Executed + K.RedeemedNoteFailed + report.Failed + K.RedeemedNoteSkipped + report.Skipped)
        ctx.WriteJson(K.StatusOk, { [K.ReportField]: K.ReportView(report) })
    }

    /** Reads one group after a resolve and writes its view, or 404 if it vanished (a prune between resolve and read). */
    private async WriteGroup(ctx: RequestContext, id: string, now: Date): Promise<void>
    {
        const K = GroupApprovalEndpoint
        const group = await this.groups.Groups.Get(id)
        if (group === undefined)
        {
            ctx.WriteJson(K.StatusNotFound, { [K.ErrorField]: K.NotFoundError })
            return
        }
        ctx.WriteJson(K.StatusOk, this.View(group, now))
    }

    /** The group's view with its console link (when the gate has links). */
    private View(group: GroupApproval, now: Date): Record<string, unknown>
    {
        return group.ToView(now, this.groups.LinkFor(group))
    }

    /** The human resolving: the session's subject (becomes the group's ResolvedBy). */
    private ActorOf(ctx: RequestContext): string
    {
        return ctx.RequireSession().Subject
    }

    // Reuses the same options.Resolver roles the Resolver routes use, so this in-handler human check matches route-level authorization.
    private IsResolver(session: SessionRecord): boolean
    {
        const resolver = this.options.Resolver
        const route = { Method: HttpMethod.Get, Auth: RouteAuth.Session, Role: resolver.Role, AppRole: resolver.AppRole }
        return this.resolverAuthorizer.Authorize(route, session) === AuthorizationOutcome.Allowed
    }

    /** The status named by exactly one of the enum's values; anything else (or absent) is undefined. */
    private static ParseStatus(raw: string | null): ApprovalStatus | undefined
    {
        return Object.values(ApprovalStatus).find(status => status === raw)
    }

    /** The ordered item requests of a `{ items: [{ method, path, body? }] }` body, or a problem string. Each item's
     *  body is frozen to canonical bytes so the group digest is stable across queue and redeem. */
    private static ParseItems(raw: Record<string, unknown>): readonly GroupItemRequest[] | string
    {
        const K = GroupApprovalEndpoint
        const items = raw[K.ItemsField]
        if (!Array.isArray(items) || items.length === 0)
        {
            return K.NoItems
        }
        const requests: GroupItemRequest[] = []
        for (const entry of items)
        {
            if (entry === null || typeof entry !== 'object' || Array.isArray(entry))
            {
                return K.BadItem
            }
            const record = entry as Record<string, unknown>
            const method = record[K.MethodField]
            const path = record[K.PathField]
            const body = record[K.BodyField]
            if (typeof method !== 'string' || typeof path !== 'string')
            {
                return K.BadItem
            }
            if (body !== undefined && (body === null || typeof body !== 'object'))
            {
                return K.BadItem
            }
            requests.push({ Method: method, Path: path, Body: body === undefined ? undefined : CanonicalJson.Bytes(body) })
        }
        return requests
    }

    private static ReportView(report: GroupExecutionReport): Record<string, unknown>
    {
        const K = GroupApprovalEndpoint
        return {
            [K.GroupIdField]: report.GroupId,
            [K.ResolvedByField]: report.ResolvedBy,
            [K.ExecutedField]: report.Executed,
            [K.FailedField]: report.Failed,
            [K.SkippedField]: report.Skipped,
            [K.ItemsField]: report.Items.map(item => ({
                [K.IndexField]: item.Index,
                [K.ActionField]: item.ActionId,
                [K.MethodField]: item.Method,
                [K.PathField]: item.Path,
                [K.OutcomeField]: item.Outcome,
                [K.StatusField]: item.Status,
                [K.ReasonField]: item.Error,
            })),
        }
    }
}
