import { InternalApiRoutes } from '@pragmatic-tech-ai/pragmatic-platform-link'
import type { IDesktopDiscoveryBackend } from '@pragmatic-tech-ai/pragmatic-platform-link'
import { AppHost, AppHostConfig, BadRequestProblem, HttpMethod, InternalApiGuard, JsonFields, ProblemMapper, RouteAuth, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { RequestContext } from '@pragmatic-tech-ai/pragmatic-app-host'
import { CustomerCallAuthenticator, EntitlementReceiver } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { ICentralLoginVerifier, IEntitlementSink } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { CustomerApiRoutes } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import type { ICustomerApiService } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import type { IAgentChannel } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { AgentExchangeRoute } from '../hive-channel/agent-exchange-route.js'
import { ServiceAccountIssuerRoutes } from '../hive-identity/service-account-issuer-routes.js'
import type { ServiceAccountIssuers } from '../hive-identity/service-account-issuers.js'
import { TunnelAdmitRoute } from '../hive-names/tunnel-admit-route.js'
import type { TunnelAdmission } from '../hive-names/tunnel-admission.js'
import { RegistryAuthorizeRoute } from '../registry/registry-authorize-route.js'
import type { RegistryAuthorizer } from '../registry/registry-authorizer.js'
import { ControlPlaneExecutorRoutes, type IControlPlaneHostDirectory, type IControlPlaneOrderService } from '../control-plane/control-plane-executor-routes.js'
import { InternalSettings } from './internal-settings.js'

/** What the internal listener answers with. The entitlements and customer parts are needed only for their links: a
 *  link whose setting is on without its part refuses the start (InternalLinkPartMissingError), naming the setting. */
export interface InternalHostParts
{
    Discovery: IDesktopDiscoveryBackend
    Sink?: IEntitlementSink
    Customer?: ICustomerApiService
    Verifier?: ICentralLoginVerifier
    /** The signed agent exchange (C3.3); absent when the console has no https agent channel URL to answer with. */
    Exchange?: IAgentChannel
    /** The Hosted hives' service-account issuers (workload identity); absent, their routes are absent (404). */
    Issuers?: ServiceAccountIssuers
    /** Admission of the agents' tunnels (C5.2); absent, `/internal/v1/tunnel/admit` is absent (404). */
    Tunnels?: TunnelAdmission
    /** The image proxy's authorisation (C3.5); absent, `/internal/v1/registry/authorize` is absent (404). */
    Registry?: RegistryAuthorizer
    /** The frontdoor control-plane self-upgrade service (Option A): its orders the co-located host executor pulls and
     *  reports on. Absent, the executor routes are absent — the executor link is off. */
    ControlPlaneExecutor?: IControlPlaneOrderService
    /** The enrolled hosts the executor link reads host health from; absent, its host-health route is absent (404). */
    Hosts?: IControlPlaneHostDirectory
}

/** A link's setting is on but the composition gave the host no part to answer it with. */
export class InternalLinkPartMissingError extends Error
{
    private static readonly ErrorName = 'InternalLinkPartMissingError'
    private static readonly Suffix = ' is set, but the internal listener was composed without the part that answers its link'

    public constructor(setting: string)
    {
        super(setting + InternalLinkPartMissingError.Suffix)
        this.name = InternalLinkPartMissingError.ErrorName
    }
}

/** The links an internal listener carries (for its start log). */
export enum InternalLink
{
    InternalApi = 'internal-api',
    Entitlements = 'entitlements',
    CustomerApi = 'customer-api',
    AgentExchange = 'agent-exchange',
    ServiceAccountIssuers = 'service-account-issuers',
    TunnelAdmit = 'tunnel-admit',
    RegistryAuthorize = 'registry-authorize',
    ControlPlaneExecutor = 'control-plane-executor',
}

/**
 * The console's internal listener (loopback, or the mesh; never public) on AppHost, carrying one link per caller, each
 * with its own bearer: the edge's internal API (desktop discovery, carried verbatim: the reply's own
 * Status is inside the 200 body), the ledger's entitlement statements (EntitlementReceiver) and the customer API the
 * edge relays (CustomerApiRoutes, which verifies the customer's central-login token itself), and the signed agent
 * exchange (AgentExchangeRoute, under the internal bearer; the envelope is verified end to end), and the Hosted hives' public
 * service-account issuers (ServiceAccountIssuerRoutes, under the internal bearer). Without a link's setting
 * its routes are absent (404). Every credential is read when the host is composed, so a bad secret file refuses the
 * start, naming its setting.
 */
export class InternalHost
{
    public static readonly DiscoverBodyLimit = 4096
    private static readonly ApiPrefix = '/internal/'
    private static readonly StatusOk = 200
    private static readonly MaxEmailLength = 254
    private static readonly EmailField = 'email'
    private static readonly BadDiscoverRequest = 'Body must be { email }'
    private static readonly OkBody = { ok: true }
    private static readonly LogPrefix = '[internal-api]'
    private static readonly FallbackErrorName = 'Error'

    private readonly app: AppHost
    public readonly Links: readonly InternalLink[]

    public constructor(private readonly settings: InternalSettings, private readonly parts: InternalHostParts)
    {
        const routes = new RouteTable()
        const links: InternalLink[] = [InternalLink.InternalApi]
        const guard = new InternalApiGuard(settings.InternalCredential())
        this.MountInternalApi(routes, guard)
        if (parts.Exchange !== undefined)
        {
            new AgentExchangeRoute(parts.Exchange).MountOn(routes, guard)
            links.push(InternalLink.AgentExchange)
        }
        if (parts.Issuers !== undefined)
        {
            new ServiceAccountIssuerRoutes(parts.Issuers).MountOn(routes, guard)
            links.push(InternalLink.ServiceAccountIssuers)
        }
        if (parts.Tunnels !== undefined)
        {
            new TunnelAdmitRoute(parts.Tunnels).MountOn(routes, guard)
            links.push(InternalLink.TunnelAdmit)
        }
        if (parts.Registry !== undefined)
        {
            new RegistryAuthorizeRoute(parts.Registry).MountOn(routes, guard)
            links.push(InternalLink.RegistryAuthorize)
        }
        const entitlements = settings.EntitlementsCredential()
        if (entitlements !== undefined)
        {
            if (parts.Sink === undefined)
            {
                throw new InternalLinkPartMissingError(InternalSettings.EntitlementsSecretEnvVar)
            }
            new EntitlementReceiver(entitlements, parts.Sink).MountOn(routes)
            links.push(InternalLink.Entitlements)
        }
        const customer = settings.CustomerApiCredential()
        if (customer !== undefined)
        {
            if (parts.Customer === undefined || parts.Verifier === undefined)
            {
                throw new InternalLinkPartMissingError(InternalSettings.CustomerApiSecretEnvVar)
            }
            new CustomerApiRoutes(parts.Customer, new CustomerCallAuthenticator(customer, parts.Verifier)).MountOn(routes)
            links.push(InternalLink.CustomerApi)
        }
        const executor = settings.ControlPlaneExecutorCredential()
        if (executor !== undefined)
        {
            if (parts.ControlPlaneExecutor === undefined)
            {
                throw new InternalLinkPartMissingError(InternalSettings.ControlPlaneExecutorSecretEnvVar)
            }
            new ControlPlaneExecutorRoutes(parts.ControlPlaneExecutor, parts.Hosts).MountOn(routes, new InternalApiGuard(executor))
            links.push(InternalLink.ControlPlaneExecutor)
        }
        this.Links = links
        const problems = new ProblemMapper(err => console.error(InternalHost.LogPrefix, err instanceof Error ? err.name : InternalHost.FallbackErrorName))
        this.app = new AppHost(new AppHostConfig({ ApiPrefix: InternalHost.ApiPrefix, AllowedHosts: settings.HostNames }), { Routes: routes, Problems: problems })
    }

    public Listen(): Promise<void>
    {
        return this.app.Listen(this.settings.Port, this.settings.Bind)
    }

    public Close(): Promise<void>
    {
        return this.app.Close()
    }

    public Address(): { address: string, port: number }
    {
        return this.app.Address()
    }

    private MountInternalApi(routes: RouteTable, guard: InternalApiGuard): void
    {
        const I = InternalHost
        routes.Add({
            Method: HttpMethod.Get,
            Pattern: InternalApiRoutes.Healthz,
            Auth: RouteAuth.Public,
            Handler: async (context: RequestContext) =>
            {
                context.WriteJson(I.StatusOk, I.OkBody)
            },
        })
        routes.Add({
            Method: HttpMethod.Post,
            Pattern: InternalApiRoutes.Discover,
            Auth: RouteAuth.Public,
            BodyLimit: I.DiscoverBodyLimit,
            Handler: async (context: RequestContext) =>
            {
                guard.Require(context)
                const email = I.EmailOf(await context.ReadJson())
                context.WriteJson(I.StatusOk, await this.parts.Discovery.Discover(email))
            },
        })
    }

    private static EmailOf(body: unknown): string
    {
        const email = JsonFields.IsObject(body) ? body[InternalHost.EmailField] : undefined
        if (typeof email !== 'string' || email.length === 0 || email.length > InternalHost.MaxEmailLength)
        {
            throw new BadRequestProblem(InternalHost.BadDiscoverRequest)
        }
        return email
    }
}
