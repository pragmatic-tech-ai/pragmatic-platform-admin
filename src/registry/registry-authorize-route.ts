import { BadRequestProblem, HttpMethod, JsonApi, RouteAuth, type InternalApiGuard, type RequestContext, type RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { RegistryAuthorizer } from './registry-authorizer.js'

/**
 * `POST /internal/v1/registry/authorize` on the console's internal listener (C3.5), under the internal bearer: the image
 * proxy asks whether a hive may pull a manifest digest. The body is `{ HiveId, Repository, Digest }` (a hive id, a
 * `pragmatic-tech-ai/<app>` repository and a `sha256:` digest, nothing else), the answer `{ Allowed, Reason? }`. A
 * body that is not exactly that is a 400 before anything is looked up.
 */
export class RegistryAuthorizeRoute
{
    public static readonly Path = '/internal/v1/registry/authorize'
    public static readonly BodyLimit = 4096
    private static readonly StatusOk = 200
    private static readonly HiveIdField = 'HiveId'
    private static readonly RepositoryField = 'Repository'
    private static readonly DigestField = 'Digest'
    private static readonly HiveIdPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
    private static readonly RepositoryPattern = /^pragmatic-tech-ai\/[a-z0-9]+(?:[._-][a-z0-9]+)*$/
    private static readonly DigestPattern = /^sha256:[0-9a-f]{64}$/
    private static readonly BadBody = 'Body must be { HiveId, Repository, Digest }'

    public constructor(private readonly authorizer: RegistryAuthorizer)
    {
    }

    public MountOn(routes: RouteTable, guard: InternalApiGuard): void
    {
        routes.Add({
            Method: HttpMethod.Post,
            Pattern: RegistryAuthorizeRoute.Path,
            Auth: RouteAuth.Public,
            BodyLimit: RegistryAuthorizeRoute.BodyLimit,
            Handler: async (context: RequestContext) =>
            {
                guard.Require(context)
                const R = RegistryAuthorizeRoute
                const body = await JsonApi.ReadJsonObject(context.Request, R.BodyLimit)
                const hiveId = body[R.HiveIdField]
                const repository = body[R.RepositoryField]
                const digest = body[R.DigestField]
                if (Object.keys(body).length !== 3 || typeof hiveId !== 'string' || !R.HiveIdPattern.test(hiveId)
                    || typeof repository !== 'string' || !R.RepositoryPattern.test(repository) || typeof digest !== 'string' || !R.DigestPattern.test(digest))
                {
                    throw new BadRequestProblem(R.BadBody)
                }
                context.WriteJson(R.StatusOk, (await this.authorizer.Authorize(hiveId, repository, digest)).ToJson())
            },
        })
    }
}
