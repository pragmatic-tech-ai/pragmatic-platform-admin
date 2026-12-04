import { AutomationCeiling, HttpMethod, JsonApi, RouteAuth, type RequestContext, type RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { OperatorRoleClaims } from '../operator-sessions.js'

/** Where the registry revocation of a hive is kept (PlatformDirectory). */
export interface IRegistryRevocations
{
    /** Sets or clears the hive's revocation; an unknown hive raises UnknownHiveError. */
    SetRegistryRevoked(hiveId: string, revoked: boolean): Promise<unknown>
}

/**
 * The operator's control of a hive's image pull (C3.5), on the operator API (`operator.full`):
 * `POST /api/hives/:id/registry/revoke` stops the image proxy serving the hive (within the proxy's 60 s authorisation
 * cache) and stops new grants; `POST /api/hives/:id/registry/restore` undoes it. Both answer 204; an unknown hive is a 404.
 */
export class RegistryOperatorRoutes
{
    public static readonly RevokePath = '/api/hives/:id/registry/revoke'
    public static readonly RestorePath = '/api/hives/:id/registry/restore'
    private static readonly IdParam = 'id'
    private static readonly StatusNoContent = 204
    private static readonly RevokedAudit = 'registry-revoked'
    private static readonly RestoredAudit = 'registry-restored'
    private static readonly RevokeActionId = 'platform.registry.revoke'
    private static readonly RestoreActionId = 'platform.registry.restore'

    public constructor(private readonly revocations: IRegistryRevocations)
    {
    }

    public Register(table: RouteTable): void
    {
        const R = RegistryOperatorRoutes
        table.Add({ Method: HttpMethod.Post, Pattern: R.RevokePath, Auth: RouteAuth.Session, AppRole: OperatorRoleClaims.Full, ActionId: R.RevokeActionId, Ceiling: AutomationCeiling.Supervised, Handler: async ctx => this.Set(ctx, true) })
        table.Add({ Method: HttpMethod.Post, Pattern: R.RestorePath, Auth: RouteAuth.Session, AppRole: OperatorRoleClaims.Full, ActionId: R.RestoreActionId, Ceiling: AutomationCeiling.Supervised, Handler: async ctx => this.Set(ctx, false) })
    }

    private async Set(ctx: RequestContext, revoked: boolean): Promise<void>
    {
        const R = RegistryOperatorRoutes
        JsonApi.Drain(ctx.Request)
        await this.revocations.SetRegistryRevoked(ctx.Param(R.IdParam), revoked)
        ctx.NoteAudit(revoked ? R.RevokedAudit : R.RestoredAudit)
        ctx.Response.writeHead(R.StatusNoContent)
        ctx.Response.end()
    }
}
