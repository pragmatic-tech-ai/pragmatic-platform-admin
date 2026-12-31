import { AutomationCeiling, HttpMethod, JsonApi, RouteAuth, type RequestContext, type RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { CreateEnvironment, CreateGraph, DeployComponent, DeployParameter, DeployTemplate, EnvironmentPurpose, IntentActions, ProtocolDecodeError, UndeployTemplate } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { OperatorRoleClaims } from '../operator-sessions.js'
import type { IntentOutbox } from './intent-outbox.js'
import { IntentPublisher, IntentRefusal, IntentRefusedError } from './intent-publisher.js'
import type { IntentRecord } from './intent-record.js'

/** One intent as the operator portal shows it (no envelope, no signature). */
export type OperatorIntentDto = {
    id: string
    sequence: number
    level: string
    action: Record<string, unknown>
    issuedAt: string
    expiresAt: string
    expired: boolean
    progress: string | null
    failure: string | null
    decision: IntentRecord['decision']
    supersededBy: string | null
    reissues: string | null
    publishedBy: string
}

/** One component of a deploy-template intent as the caller resolves it from the template payload (a chart, optionally
 *  pinned by digest). Mapped to the protocol's DeployComponent, which bounds and validates each field. */
export interface DeployComponentSpec
{
    name: string
    chart: string
    digest?: string
}

/** One resolved deploy-template parameter value (name and its string value), already validated against the template's
 *  parameter schema by the caller. Mapped to the protocol's DeployParameter. */
export interface DeployParameterSpec
{
    name: string
    value: string
}

/** Moves a hive's release selection (PlatformDeploymentRegistry.SelectTarget: for a hive managed by pulls, its intents). */
export interface IReleaseSelection
{
    SelectTarget(hiveId: string, version: string): Promise<void>
}

/**
 * The operator's intents for hives managed by pulls (C3.4), on the operator API: `GET /api/hives/:id/intents` (both
 * operator roles) lists the hive's intents with their progress, decision and expiry; `POST /api/hives/:id/intents`
 * `{ action, lifetimeDays? }` publishes one (operator.full: environments, repairs, hive-key and console-certificate
 * rotations only, else `kind-not-allowed`; component versions come from a release selection, a trust-root rotation
 * from none); `POST /api/intents/:id/reissue` reissues one under a new
 * id (operator.full); `POST /api/hives/:id/release` `{ version }` moves the hive to a release, announced as one
 * component-at-version intent per changed engine component (operator.full). Refusals are `{ error, code }` (IntentRefusedError.Status): `hive-takes-no-intents`,
 * `not-reissuable` and `too-many-open` 409, `malformed` and `kind-not-allowed` 400, an unknown hive or intent 404.
 */
export class OperatorIntentRoutes
{
    public static readonly HiveIntentsPath = '/api/hives/:id/intents'
    public static readonly ReissuePath = '/api/intents/:id/reissue'
    public static readonly HiveReleasePath = '/api/hives/:id/release'
    private static readonly VersionField = 'version'
    private static readonly StatusNoContent = 204
    public static readonly MaxBodyBytes = 16_384
    private static readonly IdParam = 'id'
    private static readonly ActionField = 'action'
    private static readonly LifetimeField = 'lifetimeDays'
    private static readonly ActionPath = 'action'
    private static readonly OperatorPrefix = 'operator:'
    private static readonly StatusOk = 200
    private static readonly StatusCreated = 201
    private static readonly PublishActionId = 'platform.intents.publish'
    private static readonly ReleaseSelectActionId = 'platform.intents.release-select'
    private static readonly ReissueActionId = 'platform.intents.reissue'

    public constructor(private readonly publisher: IntentPublisher, private readonly outbox: IntentOutbox, private readonly releases: IReleaseSelection)
    {
    }

    public Register(table: RouteTable): void
    {
        const R = OperatorIntentRoutes
        table.Add({ Method: HttpMethod.Get, Pattern: R.HiveIntentsPath, Auth: RouteAuth.Session, AppRole: OperatorRoleClaims.Any, Handler: async ctx => this.Run(ctx, () => this.List(ctx)) })
        table.Add({ Method: HttpMethod.Post, Pattern: R.HiveIntentsPath, Auth: RouteAuth.Session, AppRole: OperatorRoleClaims.Full, ActionId: R.PublishActionId, Ceiling: AutomationCeiling.Supervised, BodyLimit: R.MaxBodyBytes, Handler: async ctx => this.Run(ctx, () => this.Publish(ctx)) })
        table.Add({ Method: HttpMethod.Post, Pattern: R.HiveReleasePath, Auth: RouteAuth.Session, AppRole: OperatorRoleClaims.Full, ActionId: R.ReleaseSelectActionId, Ceiling: AutomationCeiling.Supervised, BodyLimit: R.MaxBodyBytes, Handler: async ctx => this.Run(ctx, () => this.SelectRelease(ctx)) })
        table.Add({ Method: HttpMethod.Post, Pattern: R.ReissuePath, Auth: RouteAuth.Session, AppRole: OperatorRoleClaims.Full, ActionId: R.ReissueActionId, Ceiling: AutomationCeiling.Supervised, Handler: async ctx => this.Run(ctx, () => this.Reissue(ctx)) })
    }

    public Dto(record: IntentRecord): OperatorIntentDto
    {
        return {
            id: record.id, sequence: record.sequence, level: record.level, action: record.action, issuedAt: record.issuedAt, expiresAt: record.expiresAt,
            expired: this.outbox.IsExpired(record), progress: record.progress, failure: record.failure, decision: record.decision,
            supersededBy: record.supersededBy, reissues: record.reissues, publishedBy: record.publishedBy,
        }
    }

    /**
     * Publishes (or dedupes to) a create-environment intent on the hive, for the operator / automation
     * environment-create action. `purpose` defaults to `development` (the authoring environment the graph-viewer
     * journey needs); `runtime` is also accepted, any other value is refused Malformed. Mirrors the customer API's
     * RequestEnvironment issuance: a hive with an open create of the same environment answers that same intent (one
     * open for another purpose is refused ConflictingRequest). Throws IntentRefusedError on refusal; the caller maps it.
     */
    public RequestEnvironment(hiveId: string, environment: string, purpose: string | undefined, publishedBy: string): Promise<IntentRecord>
    {
        const resolved = OperatorIntentRoutes.ResolvePurpose(purpose)
        return this.publisher.ForHive(hiveId, async () =>
            this.publisher.OpenCreateOf(hiveId, environment, resolved)
            ?? await this.publisher.PublishInTurn(hiveId, new CreateEnvironment(environment, resolved, null), publishedBy))
    }

    /**
     * Publishes (or dedupes to) a create-graph intent on the hive, for the operator / automation graph-create action:
     * the console the hive forwards it to creates the graph in `environment` (a development environment), as its tenant
     * API's create does. Mirrors RequestEnvironment: a hive with an open create of the same graph in the same environment
     * answers that same intent (one open with another description is refused ConflictingRequest). Throws
     * IntentRefusedError on refusal; the caller maps it.
     */
    public RequestGraph(hiveId: string, environment: string, name: string, description: string, publishedBy: string): Promise<IntentRecord>
    {
        const action = OperatorIntentRoutes.GraphAction(environment, name, description)
        return this.publisher.ForHive(hiveId, async () =>
            this.publisher.OpenCreateGraphOf(hiveId, environment, name, description)
            ?? await this.publisher.PublishInTurn(hiveId, action, publishedBy))
    }

    /**
     * Publishes a deploy-template intent on the hive, for the operator / automation deploy-template action: the hive's
     * AGENT installs each component's chart (with the parameters as values) into `environment` — a deploy-template is
     * never forwarded to the console. `components` come straight from the resolved template payload; `parameters` are the
     * schema-validated values the caller has already resolved. Throws IntentRefusedError on refusal; the caller maps it.
     */
    public RequestDeployTemplate(hiveId: string, template: string, environment: string, components: readonly DeployComponentSpec[], parameters: readonly DeployParameterSpec[], publishedBy: string): Promise<IntentRecord>
    {
        const action = OperatorIntentRoutes.DeployTemplateAction(template, environment, components, parameters)
        return this.publisher.ForHive(hiveId, () => this.publisher.PublishInTurn(hiveId, action, publishedBy))
    }

    /**
     * Publishes an undeploy-template intent on the hive, for the operator / automation instance-delete action: the
     * hive's AGENT uninstalls each of the template's `components` from `environment` — an undeploy-template is never
     * forwarded to the console, the mirror of deploy-template. `components` are the component names of the resolved
     * template payload. Throws IntentRefusedError on refusal; the caller maps it.
     */
    public RequestUndeployTemplate(hiveId: string, environment: string, components: readonly string[], publishedBy: string): Promise<IntentRecord>
    {
        const action = OperatorIntentRoutes.UndeployTemplateAction(environment, components)
        return this.publisher.ForHive(hiveId, () => this.publisher.PublishInTurn(hiveId, action, publishedBy))
    }

    /** The undeploy-template action, its closed shape validated here (a non-empty, unique list of component labels in
     *  `environment`) so a malformed one is refused Malformed before it is signed, never left stuck as an intent the
     *  hive's agent cannot parse. */
    private static UndeployTemplateAction(environment: string, components: readonly string[]): UndeployTemplate
    {
        const action = new UndeployTemplate(environment, [...components])
        try
        {
            IntentActions.Parse(action.ToJson(), OperatorIntentRoutes.ActionPath)
        }
        catch (error)
        {
            if (error instanceof ProtocolDecodeError)
            {
                throw new IntentRefusedError(IntentRefusal.Malformed)
            }
            throw error
        }
        return action
    }

    /** The deploy-template action, its closed shape validated here (component names, chart refs, parameter names and
     *  values all within the protocol's bounds) so a malformed one is refused Malformed before it is signed, never left
     *  stuck as an intent the hive's agent cannot parse. */
    private static DeployTemplateAction(template: string, environment: string, components: readonly DeployComponentSpec[], parameters: readonly DeployParameterSpec[]): DeployTemplate
    {
        const action = new DeployTemplate(
            template,
            environment,
            components.map(component => new DeployComponent(component.name, component.chart, component.digest ?? null)),
            parameters.map(parameter => new DeployParameter(parameter.name, parameter.value)))
        try
        {
            IntentActions.Parse(action.ToJson(), OperatorIntentRoutes.ActionPath)
        }
        catch (error)
        {
            if (error instanceof ProtocolDecodeError)
            {
                throw new IntentRefusedError(IntentRefusal.Malformed)
            }
            throw error
        }
        return action
    }

    /** The create-graph action, its own closed shape validated here (name a label, description within length) so a
     *  malformed one is refused before it is signed, never left stuck as an intent the hive cannot parse. */
    private static GraphAction(environment: string, name: string, description: string): CreateGraph
    {
        try
        {
            IntentActions.Parse(new CreateGraph(environment, name, description).ToJson(), OperatorIntentRoutes.ActionPath)
        }
        catch (error)
        {
            if (error instanceof ProtocolDecodeError)
            {
                throw new IntentRefusedError(IntentRefusal.Malformed)
            }
            throw error
        }
        return new CreateGraph(environment, name, description)
    }

    /** The requested environment purpose: `development` when omitted, else a known EnvironmentPurpose, else Malformed. */
    private static ResolvePurpose(purpose: string | undefined): EnvironmentPurpose
    {
        if (purpose === undefined)
        {
            return EnvironmentPurpose.Development
        }
        if (!(Object.values(EnvironmentPurpose) as string[]).includes(purpose))
        {
            throw new IntentRefusedError(IntentRefusal.Malformed)
        }
        return purpose as EnvironmentPurpose
    }

    private async List(ctx: RequestContext): Promise<void>
    {
        const R = OperatorIntentRoutes
        const hiveId = ctx.Param(R.IdParam)
        this.publisher.RequireKnown(hiveId)
        ctx.WriteJson(R.StatusOk, { intents: this.outbox.ForHive(hiveId).map(record => this.Dto(record)).reverse() })
    }

    private async Publish(ctx: RequestContext): Promise<void>
    {
        const R = OperatorIntentRoutes
        const body = await JsonApi.ReadJsonObject(ctx.Request, R.MaxBodyBytes)
        let action
        try
        {
            action = IntentActions.Parse(body[R.ActionField], R.ActionPath)
        }
        catch (error)
        {
            if (error instanceof ProtocolDecodeError)
            {
                throw new IntentRefusedError(IntentRefusal.Malformed)
            }
            throw error
        }
        if (!IntentPublisher.ByHand(action))
        {
            throw new IntentRefusedError(IntentRefusal.KindNotAllowed)
        }
        const lifetime = body[R.LifetimeField] ?? IntentPublisher.DefaultLifetimeDays
        if (typeof lifetime !== 'number' || !Number.isInteger(lifetime))
        {
            throw new IntentRefusedError(IntentRefusal.Malformed)
        }
        const record = await this.publisher.Publish(ctx.Param(R.IdParam), action, R.PublishedBy(ctx), lifetime)
        ctx.NoteAudit(record.kind)
        ctx.WriteJson(R.StatusCreated, this.Dto(record))
    }

    private async Reissue(ctx: RequestContext): Promise<void>
    {
        const R = OperatorIntentRoutes
        JsonApi.Drain(ctx.Request)
        const record = await this.publisher.Reissue(ctx.Param(R.IdParam), R.PublishedBy(ctx))
        ctx.NoteAudit(record.reissues ?? record.id)
        ctx.WriteJson(R.StatusCreated, this.Dto(record))
    }

    private async SelectRelease(ctx: RequestContext): Promise<void>
    {
        const R = OperatorIntentRoutes
        const body = await JsonApi.ReadJsonObject(ctx.Request, R.MaxBodyBytes)
        const version = body[R.VersionField]
        if (typeof version !== 'string' || version.length === 0)
        {
            throw new IntentRefusedError(IntentRefusal.Malformed)
        }
        const hive = this.publisher.RequireTakesIntents(ctx.Param(R.IdParam))
        await this.releases.SelectTarget(hive.id, version)
        ctx.NoteAudit(version)
        ctx.Response.writeHead(R.StatusNoContent)
        ctx.Response.end()
    }

    private async Run(ctx: RequestContext, run: () => Promise<void>): Promise<void>
    {
        try
        {
            await run()
        }
        catch (error)
        {
            if (error instanceof IntentRefusedError)
            {
                ctx.WriteJson(error.Status, { error: error.message, code: error.Code })
                return
            }
            throw error
        }
    }

    private static PublishedBy(ctx: RequestContext): string
    {
        return OperatorIntentRoutes.OperatorPrefix + OperatorRoleClaims.PrincipalOf(ctx.RequireSession()).email
    }
}
