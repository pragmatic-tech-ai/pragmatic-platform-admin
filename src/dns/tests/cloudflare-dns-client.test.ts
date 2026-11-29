import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CloudflareDnsClient, CloudflareDnsError } from '../cloudflare-dns-client.js'

/** Cloudflare's v4 DNS API for one zone, recorded: what the client sent and what it got back. */
class FakeCloudflare
{
    public static readonly Token = 'cf-secret-token-0123456789'
    public static readonly Zone = 'a'.repeat(32)
    public readonly Requests: Array<{ Method: string, Url: string, Authorization: string | null, Body: unknown }> = []
    public Respond: (method: string, url: URL) => { Status: number, Body: unknown } = () => ({ Status: 200, Body: { success: true, result: [] } })

    public readonly Fetch: typeof fetch = (input, init) =>
    {
        const url = new URL(String(input))
        const headers = new Headers(init?.headers)
        this.Requests.push({ Method: init?.method ?? 'GET', Url: url.pathname + url.search, Authorization: headers.get('authorization'), Body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
        const answer = this.Respond(init?.method ?? 'GET', url)
        return Promise.resolve(new Response(JSON.stringify(answer.Body), { status: answer.Status }))
    }
}

class ClientCases
{
    public static readonly Root = mkdtempSync(join(tmpdir(), 'cf-dns-'))

    public static Client(cloudflare: FakeCloudflare): CloudflareDnsClient
    {
        const file = join(ClientCases.Root, 'token')
        writeFileSync(file, FakeCloudflare.Token + '\n')
        return new CloudflareDnsClient(file, FakeCloudflare.Zone, 'https://cf.test/client/v4', cloudflare.Fetch)
    }
}

describe('CloudflareDnsClient', () =>
{
    after(() => rmSync(ClientCases.Root, { recursive: true, force: true }))

    it('lists a zone with the filters as query parameters, following the pages, under the bearer token', async () =>
    {
        const cloudflare = new FakeCloudflare()
        cloudflare.Respond = (_method, url) => url.searchParams.get('page') === '1'
            ? { Status: 200, Body: { success: true, result: [{ id: 'r1', type: 'A', name: 'a.hives.pragmatic-tech.ai', content: '198.51.100.7', ttl: 300, proxied: false, comment: 'c' }], result_info: { page: 1, total_pages: 2 } } }
            : { Status: 200, Body: { success: true, result: [{ id: 'r2', type: 'TXT', name: '_acme-challenge.a.hives.pragmatic-tech.ai', content: '"v"', ttl: 60, proxied: false, created_on: '2026-11-29T10:00:00Z' }], result_info: { page: 2, total_pages: 2 } } }
        const records = await ClientCases.Client(cloudflare).List({ NameEndsWith: '.hives.pragmatic-tech.ai', Type: 'A' })
        assert.deepEqual(records.map(record => record.Id), ['r1', 'r2'])
        assert.equal(records[0]?.Comment, 'c')
        assert.equal(records[1]?.CreatedOn, '2026-11-29T10:00:00Z')
        assert.equal(cloudflare.Requests.length, 2)
        assert.ok(cloudflare.Requests[0]?.Url.startsWith('/client/v4/zones/' + FakeCloudflare.Zone + '/dns_records?'))
        assert.ok(cloudflare.Requests[0]?.Url.includes('name.endswith=.hives.pragmatic-tech.ai') && cloudflare.Requests[0]?.Url.includes('type=A'))
        assert.ok(cloudflare.Requests.every(request => request.Authorization === 'Bearer ' + FakeCloudflare.Token))
    })

    it('creates DNS-only records, updates and deletes by id', async () =>
    {
        const cloudflare = new FakeCloudflare()
        cloudflare.Respond = () => ({ Status: 200, Body: { success: true, result: { id: 'r9', type: 'A', name: 'x.hives.pragmatic-tech.ai', content: '198.51.100.7', ttl: 300, proxied: false } } })
        const client = ClientCases.Client(cloudflare)
        const record = { Type: 'A', Name: 'x.hives.pragmatic-tech.ai', Content: '198.51.100.7', Ttl: 300, Proxied: false, Comment: 'c' }
        assert.equal((await client.Create(record)).Id, 'r9')
        await client.Update('r9', record)
        await client.Delete('r/9')
        assert.deepEqual(cloudflare.Requests.map(request => request.Method + ' ' + request.Url.split('?')[0]), [
            'POST /client/v4/zones/' + FakeCloudflare.Zone + '/dns_records', 'PUT /client/v4/zones/' + FakeCloudflare.Zone + '/dns_records/r9', 'DELETE /client/v4/zones/' + FakeCloudflare.Zone + '/dns_records/r%2F9',
        ])
        assert.deepEqual(cloudflare.Requests[0]?.Body, { type: 'A', name: 'x.hives.pragmatic-tech.ai', content: '198.51.100.7', ttl: 300, proxied: false, comment: 'c' })
    })

    it('the token never appears in errors or logs', async () =>
    {
        const cloudflare = new FakeCloudflare()
        const client = ClientCases.Client(cloudflare)
        cloudflare.Respond = () => ({ Status: 403, Body: { success: false, errors: [{ message: 'bad token ' + FakeCloudflare.Token }] } })
        const failure = await client.List({}).catch((error: unknown) => error)
        assert.ok(failure instanceof CloudflareDnsError && failure.Status === 403)
        assert.ok(!JSON.stringify(failure).includes(FakeCloudflare.Token) && !failure.message.includes(FakeCloudflare.Token) && !(failure.stack ?? '').includes(FakeCloudflare.Token))
        const unreachable = new CloudflareDnsClient(join(ClientCases.Root, 'token'), FakeCloudflare.Zone, 'https://cf.test', () => Promise.reject(new Error('connect failed with ' + FakeCloudflare.Token)))
        const down = await unreachable.Delete('r1').catch((error: unknown) => error)
        assert.ok(down instanceof CloudflareDnsError && down.Status === 0 && !(down.stack ?? '').includes(FakeCloudflare.Token) && down.cause === undefined)
        cloudflare.Respond = () => ({ Status: 200, Body: { success: false } })
        assert.ok(await client.Create({ Type: 'A', Name: 'n.hives.pragmatic-tech.ai', Content: '1.2.3.4', Ttl: 300, Proxied: false }).catch((error: unknown) => error) instanceof CloudflareDnsError)
    })
})
