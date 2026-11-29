import { readFileSync } from 'node:fs'

/** A DNS record as the platform writes it (Cloudflare's, in the console's casing). */
export interface DnsRecord
{
    Id?: string
    Type: string
    Name: string
    Content: string
    Ttl: number
    Proxied: boolean
    Comment?: string
    CreatedOn?: string
}

/** Which records a listing asks for; every member given must match. */
export interface DnsRecordFilter
{
    Type?: string
    Name?: string
    NameStartsWith?: string
    NameEndsWith?: string
}

/** The zone's records: what the platform needs of a DNS provider (CloudflareDnsClient, or a fake). */
export interface IDnsApi
{
    List(filter: DnsRecordFilter): Promise<DnsRecord[]>
    Create(record: DnsRecord): Promise<DnsRecord>
    Update(id: string, record: DnsRecord): Promise<DnsRecord>
    Delete(id: string): Promise<void>
}

/** The DNS API could not be used. Names the operation and the HTTP status only: never the token, the body or a header. */
export class CloudflareDnsError extends Error
{
    private static readonly ErrorName = 'CloudflareDnsError'

    public constructor(public readonly Operation: string, public readonly Status: number)
    {
        super('Cloudflare DNS ' + Operation + ' failed (' + (Status === 0 ? 'unreachable' : String(Status)) + ')')
        this.name = CloudflareDnsError.ErrorName
    }
}

/**
 * The platform's Cloudflare client for the hive zone (C5.2): list, create, update and delete records of the one zone
 * `PRAGMATIC_ADMIN_HIVES_ZONE_ID`, with a zone-scoped token read from `PRAGMATIC_ADMIN_CLOUDFLARE_TOKEN_FILE` (DNS Write on
 * that zone). The token goes only into the Authorization header; no error, log line or return value carries it.
 */
export class CloudflareDnsClient implements IDnsApi
{
    public static readonly DefaultBase = 'https://api.cloudflare.com/client/v4'
    public static readonly DefaultTimeoutMs = 10_000
    private static readonly PageSize = 100
    private static readonly MaxPages = 50
    private static readonly Utf8 = 'utf8'
    private static readonly RecordsSegment = '/dns_records'
    private static readonly ZonesSegment = '/zones/'
    private static readonly JsonType = 'application/json'
    private static readonly AuthorizationHeader = 'Authorization'
    private static readonly ContentTypeHeader = 'Content-Type'
    private static readonly BearerPrefix = 'Bearer '
    private static readonly Method = { Get: 'GET', Post: 'POST', Put: 'PUT', Delete: 'DELETE' } as const
    private static readonly Query = {
        Type: 'type', Name: 'name', NameStartsWith: 'name.startswith', NameEndsWith: 'name.endswith', PerPage: 'per_page', Page: 'page',
    } as const
    private static readonly Operation = { List: 'list', Create: 'create', Update: 'update', Delete: 'delete' } as const

    private readonly token: string

    public constructor(tokenFile: string, private readonly zoneId: string, private readonly base: string = CloudflareDnsClient.DefaultBase, private readonly http: typeof fetch = fetch)
    {
        this.token = readFileSync(tokenFile, CloudflareDnsClient.Utf8).trim()
    }

    public async List(filter: DnsRecordFilter): Promise<DnsRecord[]>
    {
        const C = CloudflareDnsClient
        const found: DnsRecord[] = []
        for (let page = 1; page <= C.MaxPages; page++)
        {
            const query = new URLSearchParams({ [C.Query.PerPage]: String(C.PageSize), [C.Query.Page]: String(page) })
            if (filter.Type !== undefined) query.set(C.Query.Type, filter.Type)
            if (filter.Name !== undefined) query.set(C.Query.Name, filter.Name)
            if (filter.NameStartsWith !== undefined) query.set(C.Query.NameStartsWith, filter.NameStartsWith)
            if (filter.NameEndsWith !== undefined) query.set(C.Query.NameEndsWith, filter.NameEndsWith)
            const body = await this.Call(C.Operation.List, C.Method.Get, C.RecordsSegment + '?' + query.toString(), undefined)
            const result = (body.result as unknown[] | undefined) ?? []
            found.push(...result.map(raw => C.Read(raw)))
            const info = body.result_info as { total_pages?: number } | undefined
            if (info?.total_pages === undefined || page >= info.total_pages)
            {
                return found
            }
        }
        return found
    }

    public async Create(record: DnsRecord): Promise<DnsRecord>
    {
        const body = await this.Call(CloudflareDnsClient.Operation.Create, CloudflareDnsClient.Method.Post, CloudflareDnsClient.RecordsSegment, CloudflareDnsClient.Write(record))
        return CloudflareDnsClient.Read(body.result)
    }

    public async Update(id: string, record: DnsRecord): Promise<DnsRecord>
    {
        const body = await this.Call(CloudflareDnsClient.Operation.Update, CloudflareDnsClient.Method.Put, CloudflareDnsClient.RecordsSegment + '/' + encodeURIComponent(id), CloudflareDnsClient.Write(record))
        return CloudflareDnsClient.Read(body.result)
    }

    public async Delete(id: string): Promise<void>
    {
        await this.Call(CloudflareDnsClient.Operation.Delete, CloudflareDnsClient.Method.Delete, CloudflareDnsClient.RecordsSegment + '/' + encodeURIComponent(id), undefined)
    }

    private async Call(operation: string, method: string, path: string, body: unknown): Promise<Record<string, unknown>>
    {
        const C = CloudflareDnsClient
        let response: Response
        try
        {
            response = await this.http(this.base + C.ZonesSegment + encodeURIComponent(this.zoneId) + path, {
                method,
                headers: { [C.AuthorizationHeader]: C.BearerPrefix + this.token, [C.ContentTypeHeader]: C.JsonType },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
                signal: AbortSignal.timeout(C.DefaultTimeoutMs),
            })
        }
        catch
        {
            throw new CloudflareDnsError(operation, 0)
        }
        if (!response.ok)
        {
            throw new CloudflareDnsError(operation, response.status)
        }
        let parsed: Record<string, unknown>
        try
        {
            parsed = await response.json() as Record<string, unknown>
        }
        catch
        {
            throw new CloudflareDnsError(operation, response.status)
        }
        if (parsed.success === false)
        {
            throw new CloudflareDnsError(operation, response.status)
        }
        return parsed
    }

    private static Write(record: DnsRecord): Record<string, unknown>
    {
        return { type: record.Type, name: record.Name, content: record.Content, ttl: record.Ttl, proxied: record.Proxied, ...(record.Comment === undefined ? {} : { comment: record.Comment }) }
    }

    private static Read(raw: unknown): DnsRecord
    {
        const r = raw as Record<string, unknown>
        return {
            Id: r.id as string, Type: r.type as string, Name: r.name as string, Content: r.content as string, Ttl: r.ttl as number, Proxied: r.proxied === true,
            ...(typeof r.comment === 'string' ? { Comment: r.comment } : {}), ...(typeof r.created_on === 'string' ? { CreatedOn: r.created_on } : {}),
        }
    }
}
