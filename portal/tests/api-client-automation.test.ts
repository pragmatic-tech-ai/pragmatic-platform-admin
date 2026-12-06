import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { AutomationPolicyRejected, ControlPlaneClient } from '../src/api-client.js'
import type { AutomationPolicyDto } from '../src/portal-types.js'

type Recorded = { route: string; init: RequestInit | undefined }

class FetchStub
{
    public static readonly Original = globalThis.fetch
    public static Calls: Recorded[] = []

    public static Ok(payload: unknown): void
    {
        FetchStub.Calls = []
        globalThis.fetch = (async (route: string, init?: RequestInit) =>
        {
            FetchStub.Calls.push({ route, init })
            return { ok: true, status: 200, json: async () => payload } as Response
        }) as typeof fetch
    }

    public static Fail(status: number, body: unknown): void
    {
        FetchStub.Calls = []
        globalThis.fetch = (async (route: string, init?: RequestInit) =>
        {
            FetchStub.Calls.push({ route, init })
            return { ok: false, status, json: async () => body } as Response
        }) as typeof fetch
    }

    public static Restore(): void
    {
        globalThis.fetch = FetchStub.Original
    }
}

const Policy: AutomationPolicyDto = { schema: 1, enabled: true, settings: [], ticketLifetimeMs: 86400000, pendingLifetimeMs: 604800000, updatedBy: null, updatedAt: null }

describe('ControlPlaneClient automation', () =>
{
    afterEach(() => { FetchStub.Restore() })

    it('AutomationActions GETs the actions route and unwraps the { actions } reply', async () =>
    {
        const action = { action: 'platform.releases.refresh', method: 'POST', pattern: '/api/releases/refresh', ceiling: 'supervised', level: 'supervised' }
        FetchStub.Ok({ actions: [action] })
        const actions = await new ControlPlaneClient().AutomationActions()
        assert.equal(FetchStub.Calls[0]!.route, '/api/automation/actions')
        assert.equal(FetchStub.Calls[0]!.init?.method, 'GET')
        assert.deepEqual(actions, [action])
    })

    it('AutomationPolicy GETs the policy route', async () =>
    {
        FetchStub.Ok(Policy)
        const dto = await new ControlPlaneClient().AutomationPolicy()
        assert.equal(FetchStub.Calls[0]!.route, '/api/automation/policy')
        assert.deepEqual(dto, Policy)
    })

    it('SaveAutomationPolicy PUTs the whole document', async () =>
    {
        FetchStub.Ok({})
        await new ControlPlaneClient().SaveAutomationPolicy(Policy)
        const call = FetchStub.Calls[0]!
        assert.equal(call.route, '/api/automation/policy')
        assert.equal(call.init?.method, 'PUT')
        assert.deepEqual(JSON.parse(call.init?.body as string), Policy)
    })

    it('SaveAutomationPolicy throws AutomationPolicyRejected carrying the 400 problems', async () =>
    {
        FetchStub.Fail(400, { error: 'invalid_policy', problems: ['level above ceiling: x', 'unknown action: y'] })
        await assert.rejects(new ControlPlaneClient().SaveAutomationPolicy(Policy), (e: unknown) =>
        {
            assert.ok(e instanceof AutomationPolicyRejected)
            assert.deepEqual(e.Problems, ['level above ceiling: x', 'unknown action: y'])
            return true
        })
    })

    it('SaveAutomationPolicy rethrows a non-400 failure unchanged (not as AutomationPolicyRejected)', async () =>
    {
        FetchStub.Fail(403, { error: 'forbidden' })
        await assert.rejects(new ControlPlaneClient().SaveAutomationPolicy(Policy), (e: unknown) =>
        {
            assert.ok(e instanceof ApiError)
            assert.ok(!(e instanceof AutomationPolicyRejected))
            return true
        })
    })

    it('Approvals GETs the approvals route, with the status filter when given, and unwraps the { approvals } reply', async () =>
    {
        const approval = { id: 'a1', status: 'pending', action: 'platform.releases.refresh', method: 'POST', path: '/api/releases/refresh', preview: '{}', submittedAt: '2026-12-01T09:00:00.000Z', expiresAt: '2026-12-08T09:00:00.000Z' }
        FetchStub.Ok({ approvals: [approval] })
        const all = await new ControlPlaneClient().Approvals()
        assert.equal(FetchStub.Calls[0]!.route, '/api/automation/approvals')
        assert.deepEqual(all, [approval])
        FetchStub.Ok({ approvals: [] })
        const pending = await new ControlPlaneClient().Approvals('pending')
        assert.equal(FetchStub.Calls[0]!.route, '/api/automation/approvals?status=pending')
        assert.deepEqual(pending, [])
    })

    it('Approval GETs one approval by id', async () =>
    {
        FetchStub.Ok({ id: 'a1' })
        await new ControlPlaneClient().Approval('a1')
        assert.equal(FetchStub.Calls[0]!.route, '/api/automation/approvals/a1')
        assert.equal(FetchStub.Calls[0]!.init?.method, 'GET')
    })

    it('ApproveApproval POSTs the approve sub-route', async () =>
    {
        FetchStub.Ok({})
        await new ControlPlaneClient().ApproveApproval('a1')
        assert.equal(FetchStub.Calls[0]!.route, '/api/automation/approvals/a1/approve')
        assert.equal(FetchStub.Calls[0]!.init?.method, 'POST')
    })

    it('RefuseApproval POSTs the reason to the refuse sub-route', async () =>
    {
        FetchStub.Ok({})
        await new ControlPlaneClient().RefuseApproval('a1', 'not now')
        const call = FetchStub.Calls[0]!
        assert.equal(call.route, '/api/automation/approvals/a1/refuse')
        assert.equal(call.init?.method, 'POST')
        assert.deepEqual(JSON.parse(call.init?.body as string), { reason: 'not now' })
    })
})
