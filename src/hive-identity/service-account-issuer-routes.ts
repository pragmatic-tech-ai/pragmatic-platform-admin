import { HttpMethod, HttpProblem, RouteAuth, type InternalApiGuard, type RequestContext, type RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { ServiceAccountIssuers } from './service-account-issuers.js'

/**
 * The internal routes the edge relays a Hosted hive's public issuer to, under the internal bearer:
 * `GET /internal/v1/hives/<label>/sa/openid-configuration` (the discovery document) and
 * `GET /internal/v1/hives/<label>/sa/keys` (the JWKS). A label no key set was reported for is a 404, the same
 * answer as an unknown hive, so the routes disclose nothing about which hives exist.
 */
export class ServiceAccountIssuerRoutes
{
    public static readonly DiscoveryPath = '/internal/v1/hives/:label/sa/openid-configuration'
    public static readonly KeysPath = '/internal/v1/hives/:label/sa/keys'
    private static readonly LabelParam = 'label'
    private static readonly StatusOk = 200
    private static readonly StatusNotFound = 404
    private static readonly NotFoundText = 'No such issuer'
    private static readonly NotFoundCode = 'not-found'

    public constructor(private readonly issuers: ServiceAccountIssuers)
    {
    }

    public MountOn(routes: RouteTable, guard: InternalApiGuard): void
    {
        const R = ServiceAccountIssuerRoutes
        routes.Add({
            Method: HttpMethod.Get,
            Pattern: R.DiscoveryPath,
            Auth: RouteAuth.Public,
            Handler: async (context: RequestContext) =>
            {
                guard.Require(context)
                context.WriteJson(R.StatusOk, R.Found(this.issuers.DiscoveryOf(context.Param(R.LabelParam))))
            },
        })
        routes.Add({
            Method: HttpMethod.Get,
            Pattern: R.KeysPath,
            Auth: RouteAuth.Public,
            Handler: async (context: RequestContext) =>
            {
                guard.Require(context)
                context.WriteJson(R.StatusOk, R.Found(this.issuers.JwksOf(context.Param(R.LabelParam))))
            },
        })
    }

    private static Found<T>(document: T | undefined): T
    {
        if (document === undefined)
        {
            throw new HttpProblem(ServiceAccountIssuerRoutes.StatusNotFound, ServiceAccountIssuerRoutes.NotFoundText, ServiceAccountIssuerRoutes.NotFoundCode)
        }
        return document
    }
}
