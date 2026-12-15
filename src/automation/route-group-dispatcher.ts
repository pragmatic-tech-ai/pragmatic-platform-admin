import type { IncomingMessage, ServerResponse } from 'node:http'
import { AuthorizationOutcome, ClaimsAuthorizer, JsonApi, RequestContext, RouteCatalogue, type AuditTrail, type Route, type RouteTable, type SessionRecord } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { GroupItem } from './group-approval.js'
import type { GroupExecutionContext, GroupItemExecution, GroupResolution, IGroupActionExecutor, IGroupActionResolver } from './group-action-dispatch.js'

/**
 * Captures a handler's single JSON write (status and parsed body) in place of a real socket. JsonApi.WriteJson calls
 * exactly `writeHead` then `end`, so those two are all a group item's handler can reach through `ctx.Response`.
 */
class CapturingResponse
{
    private static readonly DefaultStatus = 200
    private static readonly Utf8 = 'utf8'

    public Status = CapturingResponse.DefaultStatus
    public Payload: unknown
    /** Whether the handler wrote a status; false lets Execute record a server error for a handler that threw first. */
    public Wrote = false

    public writeHead(status: number): this
    {
        this.Status = status
        this.Wrote = true
        return this
    }

    public end(body?: string | Buffer): void
    {
        if (body === undefined)
        {
            return
        }
        const text = typeof body === 'string' ? body : body.toString(CapturingResponse.Utf8)
        try
        {
            this.Payload = JSON.parse(text)
        }
        catch
        {
            this.Payload = text
        }
    }
}

/** A request stand-in for internal dispatch: the only method a catalogued handler reaches on it is `resume` (via
 *  JsonApi.Drain), because the body is supplied to RequestContext as bytes. */
class DrainableRequest
{
    public resume(): void
    {
    }
}

/**
 * Resolves and runs a frozen group item through the console's own route table, as if the service principal had called
 * it — the one place that turns a group item into the exact handler the route would run, with no duplicated routing or
 * business logic. The resolver is a pure lookup over the live table and catalogue; the executor dispatches to the
 * handler with a captured response and audits the result as the service principal, noting the group id.
 */
export class RouteGroupDispatcher implements IGroupActionResolver, IGroupActionExecutor
{
    private static readonly DefaultBodyLimit = 1_048_576
    private static readonly Utf8 = 'utf8'
    private static readonly ClientAddress = 'group-redeem'
    private static readonly NotFoundStatus = 404
    private static readonly ServerErrorStatus = 500
    private static readonly RouteGoneMessage = 'RouteGroupDispatcher: the group item route is no longer declared: '
    private static readonly GroupNotePrefix = 'group '

    public constructor(private readonly table: RouteTable, private readonly audit: AuditTrail | undefined, private readonly authorizer: ClaimsAuthorizer)
    {
    }

    public Resolve(method: string, pathname: string, query: string, body: Buffer | undefined): GroupResolution | undefined
    {
        const route = this.Governed(method, pathname)
        if (route === undefined)
        {
            return undefined
        }
        const match = this.table.Match(method, pathname)
        const resolved = RouteCatalogue.Resolve(route, { Params: match.Params, Body: RouteGroupDispatcher.ProbeBody(body) })
        if (resolved.ActionId === undefined || resolved.Ceiling === undefined)
        {
            return undefined
        }
        return { ActionId: resolved.ActionId, Ceiling: resolved.Ceiling, Sensitive: route.Definition.Sensitive ?? [] }
    }

    public Permits(method: string, pathname: string, session: SessionRecord): boolean
    {
        const route = this.Governed(method, pathname)
        if (route === undefined)
        {
            return false
        }
        return this.authorizer.Authorize(route.Definition, session) === AuthorizationOutcome.Allowed
    }

    public async Execute(item: GroupItem, context: GroupExecutionContext, groupId: string): Promise<GroupItemExecution>
    {
        const D = RouteGroupDispatcher
        const route = this.Governed(item.Method, item.Path)
        const match = this.table.Match(item.Method, item.Path)
        if (route === undefined)
        {
            // The catalogue was re-checked by the gate immediately before this; a route vanishing here is a wiring fault.
            throw new Error(D.RouteGoneMessage + item.Method + ' ' + item.Path)
        }
        const response = new CapturingResponse()
        const bodyLimit = route.Definition.BodyLimit ?? D.DefaultBodyLimit
        const context_ = new RequestContext(
            new DrainableRequest() as unknown as IncomingMessage,
            response as unknown as ServerResponse,
            item.Path,
            match.Params,
            new URLSearchParams(item.Query),
            context.Session,
            D.ClientAddress,
            bodyLimit,
            item.Body)
        try
        {
            await route.Definition.Handler(context_)
            return { Status: response.Status, Body: response.Payload }
        }
        catch (err)
        {
            // A handler that threw before writing a status is a server error; audit it as that, then let the gate record
            // the item as a failure (no rollback). Auditing in `finally` matches the direct-call pipeline's own guarantee
            // that every mutation reaches the audit trail, success or throw.
            if (!response.Wrote)
            {
                response.Status = D.ServerErrorStatus
            }
            throw err
        }
        finally
        {
            await this.Audit(context, item, response.Status, groupId, context_.AuditNote)
        }
    }

    private async Audit(context: GroupExecutionContext, item: GroupItem, status: number, groupId: string, handlerNote: string | undefined): Promise<void>
    {
        const D = RouteGroupDispatcher
        const note = handlerNote === undefined ? D.GroupNotePrefix + groupId : D.GroupNotePrefix + groupId + '; ' + handlerNote
        await this.audit?.Record(context.Actor, item.Method, item.Path, status, note)
    }

    /** The governed, catalogued mutation declared for (method, pathname), or undefined (no match, a read, or an
     *  exempt route). A group item can only ever run a governed route. */
    private Governed(method: string, pathname: string): Route | undefined
    {
        const match = this.table.Match(method, pathname)
        if (match.Route === undefined || !RouteCatalogue.Governs(match.Route))
        {
            return undefined
        }
        return match.Route
    }

    /** The parsed body for an action probe: a plain JSON object, else undefined (a non-object or unparseable body). */
    private static ProbeBody(body: Buffer | undefined): Record<string, unknown> | undefined
    {
        if (body === undefined)
        {
            return undefined
        }
        try
        {
            const parsed: unknown = JsonApi.ParseJson(body.toString(RouteGroupDispatcher.Utf8))
            return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined
        }
        catch
        {
            return undefined
        }
    }
}
