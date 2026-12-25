import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-component'

/** The co-located edge's relay diagnostics could not be read: unreachable, timed out, refused the bearer, or answered
 *  something malformed or oversized. Carries no response text from the edge, only a fixed sentence. */
export class EdgeRelayDiagnosticsUnavailableError extends Error
{
    private static readonly ErrorName = 'EdgeRelayDiagnosticsUnavailableError'
    private static readonly MessageText = 'The edge relay diagnostics could not be read'

    public constructor()
    {
        super(EdgeRelayDiagnosticsUnavailableError.MessageText)
        this.name = EdgeRelayDiagnosticsUnavailableError.ErrorName
    }
}

/** Reads the edge's relay flight recorder (snapshot + ring) for the governed edge-relay-diagnostics read. */
export interface IEdgeRelayDiagnosticsReader
{
    /** The edge's reading as it answered it (passed through to the operator / agent); rejects EdgeRelayDiagnosticsUnavailableError. */
    Read(): Promise<unknown>
}

/**
 * The console's client for the co-located edge's authenticated relay-diagnostics read: a GET to the edge's one HTTP
 * listener (loopback, over the same shared internal-API secret the edge authenticates its own calls to the console
 * with — the default link bearer), with a hard deadline. The body it returns is the edge's own JSON, relayed as-is to
 * the governed read; it is payload-free (hive subdomain names, counts, short reason codes, never a secret). Any transport
 * failure, a non-200, the deadline or a reply over the cap rejects with EdgeRelayDiagnosticsUnavailableError, which never
 * carries the edge's response text.
 */
export class EdgeRelayDiagnosticsClient implements IEdgeRelayDiagnosticsReader
{
    public static readonly Path = '/internal/v1/relay/diagnostics'
    public static readonly DefaultTimeoutMs = 5000
    private static readonly HttpsScheme = 'https:'
    private static readonly MethodGet = 'GET'
    private static readonly AuthorizationHeader = 'authorization'
    private static readonly Utf8 = 'utf8'
    private static readonly StatusOk = 200
    private static readonly MaxReplyBytes = 4 * 1048576

    private readonly url: URL

    public constructor(edgeBaseUrl: string, private readonly credential: InternalApiCredential, private readonly timeoutMs: number = EdgeRelayDiagnosticsClient.DefaultTimeoutMs)
    {
        this.url = new URL(EdgeRelayDiagnosticsClient.Path, edgeBaseUrl)
    }

    public Read(): Promise<unknown>
    {
        const C = EdgeRelayDiagnosticsClient
        const send = this.url.protocol === C.HttpsScheme ? httpsRequest : httpRequest
        return new Promise<unknown>((resolve, reject) =>
        {
            const fail = (): void => reject(new EdgeRelayDiagnosticsUnavailableError())
            const req = send(this.url, {
                method: C.MethodGet,
                timeout: this.timeoutMs,
                headers: { [C.AuthorizationHeader]: this.credential.AuthorizationValue() },
            }, res =>
            {
                const chunks: Buffer[] = []
                let size = 0
                res.on('data', (c: Buffer) =>
                {
                    size += c.length
                    if (size > C.MaxReplyBytes)
                    {
                        req.destroy()
                        fail()
                        return
                    }
                    chunks.push(c)
                })
                res.on('error', fail)
                res.on('end', () =>
                {
                    if (res.statusCode !== C.StatusOk)
                    {
                        fail()
                        return
                    }
                    try
                    {
                        resolve(JSON.parse(Buffer.concat(chunks).toString(C.Utf8)))
                    }
                    catch
                    {
                        fail()
                    }
                })
            })
            // A hard deadline for the whole exchange, not only socket inactivity.
            const deadline = setTimeout(() => req.destroy(), this.timeoutMs)
            req.on('close', () => clearTimeout(deadline))
            req.on('timeout', () => req.destroy())
            req.on('error', fail)
            req.end()
        })
    }
}
