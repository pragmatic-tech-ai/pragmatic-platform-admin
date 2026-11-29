import { BodyTooLargeError, HttpMethod, JsonApi, RouteAuth, type InternalApiGuard, type RequestContext, type RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { AgentExchangeLink, AgentExchangeRefusal, SignedEnvelope, TunnelFrames, TunnelReady } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { AgentExchangeRefusedError } from '../hive-channel/platform-agent-exchange.js'
import type { TunnelAdmission } from './tunnel-admission.js'

/**
 * `POST /internal/v1/tunnel/admit` on the console's internal listener (C5.2): the edge relays an agent's first tunnel
 * message verbatim under the internal bearer; the answer is 200 with the `ready` frame naming the names the platform
 * admits for it, or a refusal `{ error, code }` (the exchange's own codes and statuses). A body over 64 KiB or not an
 * envelope is refused before anything is verified. Only an error's name is logged.
 */
export class TunnelAdmitRoute
{
    public static readonly Path = '/internal/v1/tunnel/admit'
    public static readonly BodyLimit = 64 * 1024
    private static readonly LogPrefix = '[tunnel-admit]'
    private static readonly FallbackErrorName = 'Error'
    private static readonly ContentTypeHeader = 'content-type'

    public constructor(private readonly admission: TunnelAdmission, private readonly log: (line: string) => void = line => console.error(line))
    {
    }

    public MountOn(routes: RouteTable, guard: InternalApiGuard): void
    {
        routes.Add({
            Method: HttpMethod.Post,
            Pattern: TunnelAdmitRoute.Path,
            Auth: RouteAuth.Public,
            BodyLimit: TunnelAdmitRoute.BodyLimit,
            Handler: async (context: RequestContext) =>
            {
                guard.Require(context)
                await this.Answer(context)
            },
        })
    }

    private async Answer(context: RequestContext): Promise<void>
    {
        const R = TunnelAdmitRoute
        try
        {
            const text = await JsonApi.ReadText(context.Request, R.BodyLimit)
            const names = await this.admission.Admit(SignedEnvelope.Decode(text, R.BodyLimit))
            context.Response.writeHead(AgentExchangeLink.StatusAnswered, { [R.ContentTypeHeader]: AgentExchangeLink.ContentType }).end(TunnelFrames.Encode(new TunnelReady(names)))
        }
        catch (error)
        {
            const code = error instanceof BodyTooLargeError ? AgentExchangeRefusal.TooLarge : AgentExchangeRefusedError.CodeOf(error)
            if (code === AgentExchangeRefusal.Unavailable)
            {
                this.log(R.LogPrefix + ' ' + (error instanceof Error ? error.name : R.FallbackErrorName))
            }
            context.WriteJson(AgentExchangeLink.StatusOf(code), AgentExchangeLink.RefusalBody(code))
        }
    }
}
