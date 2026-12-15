import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    AuditTrail,
    AutomationCeiling,
    HttpMethod,
    InMemoryAuditRepository,
    RouteAuth,
    RouteTable,
    type RequestContext,
    type SessionRecord,
} from '@pragmatic-tech-ai/pragmatic-app-host'
import { GroupItem } from '../group-approval.js'
import { RouteGroupDispatcher } from '../route-group-dispatcher.js'
import type { GroupExecutionContext } from '../group-action-dispatch.js'

const Actor = 'agent:coordinator'

function table(): { Table: RouteTable; Deleted: string[]; Created: unknown[] }
{
    const deleted: string[] = []
    const created: unknown[] = []
    const t = new RouteTable()
    t.Add({
        Method: HttpMethod.Delete,
        Pattern: '/api/tenants/:id',
        Auth: RouteAuth.Session,
        AppRole: 'operator.full',
        ActionId: 'platform.tenant.delete',
        Ceiling: AutomationCeiling.Supervised,
        Handler: async (ctx: RequestContext) =>
        {
            deleted.push(ctx.Param('id'))
            ctx.WriteJson(200, { ok: true, id: ctx.Param('id') })
        },
    })
    t.Add({
        Method: HttpMethod.Post,
        Pattern: '/api/tenants',
        Auth: RouteAuth.Session,
        AppRole: 'operator.full',
        ActionId: 'platform.tenant.create',
        Ceiling: AutomationCeiling.Supervised,
        Handler: async (ctx: RequestContext) =>
        {
            created.push(await ctx.ReadJson())
            ctx.WriteJson(201, { ok: true })
        },
    })
    // A read route carries no action id and must never be groupable.
    t.Add({ Method: HttpMethod.Get, Pattern: '/api/tenants', Auth: RouteAuth.Session, AppRole: 'operator.full', Handler: async (ctx: RequestContext) => ctx.WriteJson(200, []) })
    return { Table: t, Deleted: deleted, Created: created }
}

function context(): GroupExecutionContext
{
    return { Actor: Actor, Session: { Subject: Actor } as unknown as SessionRecord }
}

function item(method: string, path: string, body?: Buffer): GroupItem
{
    return new GroupItem('platform', 'platform.tenant.delete', method, path, '', body, '<preview>')
}

test('Resolve maps a governed route to its catalogued action and ceiling', () =>
{
    const dispatcher = new RouteGroupDispatcher(table().Table, undefined)
    const resolution = dispatcher.Resolve('DELETE', '/api/tenants/acme', '', undefined)
    assert.ok(resolution !== undefined)
    assert.equal(resolution?.ActionId, 'platform.tenant.delete')
    assert.equal(resolution?.Ceiling, AutomationCeiling.Supervised)
})

test('Resolve returns undefined for a read route and for an unknown route', () =>
{
    const dispatcher = new RouteGroupDispatcher(table().Table, undefined)
    assert.equal(dispatcher.Resolve('GET', '/api/tenants', '', undefined), undefined)
    assert.equal(dispatcher.Resolve('DELETE', '/api/nope', '', undefined), undefined)
})

test('Execute runs the real handler, fills the path param, and captures its status and body', async () =>
{
    const built = table()
    const dispatcher = new RouteGroupDispatcher(built.Table, undefined)
    const execution = await dispatcher.Execute(item('DELETE', '/api/tenants/acme'), context(), 'g-1')
    assert.equal(execution.Status, 200)
    assert.deepEqual(execution.Body, { ok: true, id: 'acme' })
    assert.deepEqual(built.Deleted, ['acme'])
})

test('Execute delivers the frozen body to a handler that reads JSON', async () =>
{
    const built = table()
    const dispatcher = new RouteGroupDispatcher(built.Table, undefined)
    const body = Buffer.from(JSON.stringify({ clientId: 'c1', displayName: 'Acme' }))
    const execution = await dispatcher.Execute(item('POST', '/api/tenants', body), context(), 'g-2')
    assert.equal(execution.Status, 201)
    assert.deepEqual(built.Created, [{ clientId: 'c1', displayName: 'Acme' }])
})

test('Execute audits the item as the service principal, noting the group id', async () =>
{
    const built = table()
    const repo = new InMemoryAuditRepository()
    const dispatcher = new RouteGroupDispatcher(built.Table, new AuditTrail(repo))
    await dispatcher.Execute(item('DELETE', '/api/tenants/acme'), context(), 'g-3')
    const entries = await repo.Recent(10)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].Actor, Actor)
    assert.ok(entries[0].Note?.includes('g-3'))
})
