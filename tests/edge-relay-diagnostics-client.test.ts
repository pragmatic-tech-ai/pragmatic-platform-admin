import { strict as assert } from 'node:assert'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, describe, it } from 'node:test'
import { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-component'
import { EdgeRelayDiagnosticsClient, EdgeRelayDiagnosticsUnavailableError } from '../src/edge-relay-diagnostics-client.js'

describe('EdgeRelayDiagnosticsClient', () =>
{
    const credential = InternalApiCredential.FromSecret(Buffer.alloc(32, 5))
    const reading = { At: 9, Snapshot: { At: 9, Tunnels: [], Routes: {} }, Recent: [] }
    let server: Server
    let base: string
    let seen: { auth?: string, method?: string, url?: string }
    let answer: { status: number, body: string }

    before(async () =>
    {
        seen = {}
        answer = { status: 200, body: JSON.stringify(reading) }
        server = createServer((req: IncomingMessage, res: ServerResponse) =>
        {
            seen.auth = req.headers.authorization
            seen.method = req.method
            seen.url = req.url
            req.resume()
            res.writeHead(answer.status, { 'content-type': 'application/json' })
            res.end(answer.body)
        })
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
        base = 'http://127.0.0.1:' + String((server.address() as AddressInfo).port)
    })

    after(async () =>
    {
        await new Promise<void>(resolve => server.close(() => resolve()))
    })

    it('GETs the diagnostics path under the internal bearer and returns the edge body as-is', async () =>
    {
        answer = { status: 200, body: JSON.stringify(reading) }
        const result = await new EdgeRelayDiagnosticsClient(base, credential).Read()
        assert.deepEqual(result, reading)
        assert.equal(seen.method, 'GET')
        assert.equal(seen.url, '/internal/v1/relay/diagnostics')
        assert.equal(seen.auth, credential.AuthorizationValue())
    })

    it('a non-200, malformed JSON, or no listener is unavailable (never the edge text)', async () =>
    {
        answer = { status: 401, body: '{"error":"unauthorized"}' }
        await assert.rejects(new EdgeRelayDiagnosticsClient(base, credential).Read(), EdgeRelayDiagnosticsUnavailableError)
        answer = { status: 200, body: 'not json' }
        await assert.rejects(new EdgeRelayDiagnosticsClient(base, credential).Read(), EdgeRelayDiagnosticsUnavailableError)
        await assert.rejects(new EdgeRelayDiagnosticsClient('http://127.0.0.1:1', credential).Read(), EdgeRelayDiagnosticsUnavailableError)
    })
})
