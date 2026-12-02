import { request, type RequestOptions } from 'node:https'
import { parse } from 'yaml'
import { KubeContentType, KubeMethod, type IKubeTransport, type KubeResponse } from '@pragmatic-tech-ai/pragmatic-kube'

/** Where a hosted hive's cluster credential is read (the sealed secret store, under `clusters/<placement>`). */
export interface IClusterCredentialSource
{
    Get(ref: string): Promise<Buffer | undefined>
}

/** The hive's cluster credential is not in the secret store (not handed over yet, or deleted). Names the reference only. */
export class HostedCredentialMissingError extends Error
{
    private static readonly ErrorName = 'HostedCredentialMissingError'
    private static readonly MessagePrefix = 'no cluster credential is stored under '

    public constructor(ref: string)
    {
        super(HostedCredentialMissingError.MessagePrefix + ref)
        this.name = HostedCredentialMissingError.ErrorName
    }
}

/** The stored kubeconfig is unusable. The message is fixed text: never any of the credential's content. */
export class HostedCredentialInvalidError extends Error
{
    private static readonly ErrorName = 'HostedCredentialInvalidError'

    public constructor(reason: string)
    {
        super(reason)
        this.name = HostedCredentialInvalidError.ErrorName
    }
}

/** What one hosted cluster is reached with: its API endpoint, the CA it is trusted by, and one way to authenticate. */
export interface IHostedClusterEndpoint
{
    readonly Host: string
    readonly Port: number | undefined
    /** A path prefix of the API server URL (a proxied API server), without a trailing slash; empty when none. */
    readonly BasePath: string
    readonly Ca: Buffer | undefined
    readonly ClientCert: Buffer | undefined
    readonly ClientKey: Buffer | undefined
    readonly Token: string | undefined
}

type KubeconfigDoc = {
    'current-context'?: string
    clusters?: Array<{ name?: string; cluster?: Record<string, unknown> }>
    users?: Array<{ name?: string; user?: Record<string, unknown> }>
    contexts?: Array<{ name?: string; context?: { cluster?: string; user?: string } }>
}

/**
 * The cluster a handed-over kubeconfig (C5.1) names: its current context's cluster (`server`,
 * `certificate-authority-data`) and user (`client-certificate-data` + `client-key-data`, or `token`). The handover
 * names exactly one cluster and one user; without a current context the first of each is used.
 */
export class HostedKubeconfig
{
    private static readonly Https = 'https:'
    private static readonly Base64 = 'base64'
    private static readonly Utf8 = 'utf8'
    private static readonly TrailingSlashes = /\/+$/
    private static readonly NotKubeconfig = 'the stored cluster credential is not a kubeconfig'
    private static readonly NoCluster = 'the stored cluster credential names no cluster server'
    private static readonly NotHttps = 'the stored cluster credential names a server that is not https'
    private static readonly NoAuth = 'the stored cluster credential carries neither a client certificate and key nor a token'

    public static Parse(content: Buffer): IHostedClusterEndpoint
    {
        const K = HostedKubeconfig
        let doc: KubeconfigDoc
        try
        {
            doc = parse(content.toString(K.Utf8)) as KubeconfigDoc
        }
        catch
        {
            throw new HostedCredentialInvalidError(K.NotKubeconfig)
        }
        if (doc === null || typeof doc !== 'object')
        {
            throw new HostedCredentialInvalidError(K.NotKubeconfig)
        }
        const context = (doc.contexts ?? []).find(c => c.name === doc['current-context'])?.context
        const cluster = (doc.clusters ?? []).find(c => context === undefined || c.name === context.cluster)?.cluster
        const user = (doc.users ?? []).find(u => context === undefined || u.name === context.user)?.user
        const server = cluster?.server
        if (typeof server !== 'string' || server.length === 0)
        {
            throw new HostedCredentialInvalidError(K.NoCluster)
        }
        let url: URL
        try
        {
            url = new URL(server)
        }
        catch
        {
            throw new HostedCredentialInvalidError(K.NoCluster)
        }
        if (url.protocol !== K.Https)
        {
            throw new HostedCredentialInvalidError(K.NotHttps)
        }
        const cert = K.Decoded(user?.['client-certificate-data'])
        const key = K.Decoded(user?.['client-key-data'])
        const token = typeof user?.token === 'string' && user.token.length > 0 ? user.token : undefined
        if (token === undefined && (cert === undefined || key === undefined))
        {
            throw new HostedCredentialInvalidError(K.NoAuth)
        }
        return {
            Host: url.hostname,
            Port: url.port.length > 0 ? Number(url.port) : undefined,
            BasePath: url.pathname.replace(K.TrailingSlashes, ''),
            Ca: K.Decoded(cluster?.['certificate-authority-data']),
            ClientCert: cert,
            ClientKey: key,
            Token: token
        }
    }

    private static Decoded(value: unknown): Buffer | undefined
    {
        return typeof value === 'string' && value.length > 0 ? Buffer.from(value, HostedKubeconfig.Base64) : undefined
    }
}

/** One HTTPS round trip. The seam the transport's tests stub; production is NodeKubeHttpsRequester. */
export interface IKubeHttpsRequester
{
    Request(options: RequestOptions, body: string | undefined): Promise<KubeResponse>
}

/** node:https round trip. Errors carry a fixed message only: never the options (key, token), headers or body. */
export class NodeKubeHttpsRequester implements IKubeHttpsRequester
{
    private static readonly Utf8 = 'utf8'
    private static readonly DataEvent = 'data'
    private static readonly EndEvent = 'end'
    private static readonly ErrorEvent = 'error'
    private static readonly TimeoutMessage = 'kubernetes API request timed out'
    private static readonly FailedMessage = 'kubernetes API request failed'

    public constructor(private readonly timeoutMs: number = 10000)
    {
    }

    public Request(options: RequestOptions, body: string | undefined): Promise<KubeResponse>
    {
        const N = NodeKubeHttpsRequester
        return new Promise((resolve, reject) =>
        {
            const req = request(options, res =>
            {
                const chunks: Buffer[] = []
                res.on(N.DataEvent, (chunk: Buffer) => chunks.push(chunk))
                res.on(N.EndEvent, () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString(N.Utf8) }))
            })
            req.setTimeout(this.timeoutMs, () => req.destroy(new Error(N.TimeoutMessage)))
            req.on(N.ErrorEvent, (error: Error) => reject(error.message === N.TimeoutMessage ? error : new Error(N.FailedMessage)))
            if (body !== undefined)
            {
                req.write(body)
            }
            req.end()
        })
    }
}

/**
 * IKubeTransport to a hosted hive's own cluster (C5.1), with no kubectl binary and no temp file: each Send reads the
 * stored kubeconfig from the secret store, so a rotated credential is used from the next call, and talks to the cluster's
 * API server over HTTPS trusting that cluster's CA, authenticating with its client certificate or its token.
 */
export class HostedClusterKubeTransport implements IKubeTransport
{
    private static readonly AuthorizationHeader = 'Authorization'
    private static readonly BearerPrefix = 'Bearer '
    private static readonly ContentTypeHeader = 'Content-Type'
    private static readonly ContentLengthHeader = 'Content-Length'
    private static readonly AcceptHeader = 'Accept'
    private static readonly JsonType = 'application/json'

    public constructor(private readonly credentials: IClusterCredentialSource, private readonly ref: string, private readonly requester: IKubeHttpsRequester = new NodeKubeHttpsRequester())
    {
    }

    public async Send(method: KubeMethod, path: string, body: string | undefined, contentType: KubeContentType): Promise<KubeResponse>
    {
        const T = HostedClusterKubeTransport
        const credential = await this.credentials.Get(this.ref)
        if (credential === undefined)
        {
            throw new HostedCredentialMissingError(this.ref)
        }
        let endpoint: IHostedClusterEndpoint
        try
        {
            endpoint = HostedKubeconfig.Parse(credential)
        }
        finally
        {
            credential.fill(0)
        }
        const headers: Record<string, string | number> = { [T.AcceptHeader]: T.JsonType }
        if (endpoint.Token !== undefined)
        {
            headers[T.AuthorizationHeader] = T.BearerPrefix + endpoint.Token
        }
        if (body !== undefined)
        {
            headers[T.ContentTypeHeader] = contentType
            headers[T.ContentLengthHeader] = Buffer.byteLength(body)
        }
        const options: RequestOptions = { host: endpoint.Host, port: endpoint.Port, path: endpoint.BasePath + path, method, headers, ca: endpoint.Ca }
        if (endpoint.Token === undefined)
        {
            options.cert = endpoint.ClientCert
            options.key = endpoint.ClientKey
        }
        return this.requester.Request(options, body)
    }
}
