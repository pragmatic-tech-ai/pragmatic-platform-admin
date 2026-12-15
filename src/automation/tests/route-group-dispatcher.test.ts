import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    AuditTrail,
    AutomationCeiling,
    ClaimsAuthorizer,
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
const AppRole = 'operator.full'
const RoleClaim = 'roles'
const AppRoleClaim = 'app_roles'

/** A console route table with the governed tenant routes, one read route, and a route whose handler throws, plus the
 *  helpers to build the sessions, contexts and items the dispatcher tests drive it with. */
class Fixture
{
    public readonly Table = new RouteTable()
    public readonly Deleted: string[] = []
    public readonly Created: unknown[] = []

    public constructor()
    {
        this.Table.Add({
            Method: HttpMethod.Delete,
            Pattern: '/api/tenants/:id',
            Auth: RouteAuth.Session,
            AppRole: AppRole,
            ActionId: 'platform.tenant.delete',
            Ceiling: AutomationCeiling.Supervised,
            Handler: async (ctx: RequestContext) =>
            {
                this.Deleted.push(ctx.Param('id'))
                ctx.WriteJson(200, { ok: true, id: ctx.Param('id') })
            },
        })
        this.Table.Add({
            Method: HttpMethod.Post,
            Pattern: '/api/tenants',
            Auth: RouteAuth.Session,
            AppRole: AppRole,
            ActionId: 'platform.tenant.create',
            Ceiling: AutomationCeiling.Supervised,
            Handler: async (ctx: RequestContext) =>
            {
                this.Created.push(await ctx.ReadJson())
                ctx.WriteJson(201, { ok: true })
            },
        })
        // A read route carries no action id and must never be groupable.
        this.Table.Add({ Method: HttpMethod.Get, Pattern: '/api/tenants', Auth: RouteAuth.Session, AppRole: AppRole, Handler: async (ctx: RequestContext) => ctx.WriteJson(200, []) })
        // A governed route whose handler throws before writing a status, to prove a throwing item is still audited.
        this.Table.Add({
            Method: HttpMethod.Delete,
            Pattern: '/api/boom/:id',
            Auth: RouteAuth.Session,
            AppRole: AppRole,
            ActionId: 'platform.tenant.delete',
            Ceiling: AutomationCeiling.Supervised,
            Handler: async () => { throw new Error('handler-exploded') },
        })
    }

    public Dispatcher(audit?: AuditTrail): RouteGroupDispatcher
    {
        return new RouteGroupDispatcher(this.Table, audit, new ClaimsAuthorizer(RoleClaim, AppRoleClaim))
    }

    /** A service session holding the given app-roles (and nothing else). */
    public static Session(appRoles: readonly string[] = [AppRole]): SessionRecord
    {
        return { Subject: Actor, Claims: { Values: (claim: string) => claim === AppRoleClaim ? [...appRoles] : [] } } as unknown as SessionRecord
    }

    public static Context(): GroupExecutionContext
    {
        return { Actor: Actor, Session: Fixture.Session() }
    }

    public static Item(method: string, path: string, body?: Buffer): GroupItem
    {
        return new GroupItem('platform', 'platform.tenant.delete', method, path, '', body, '<preview>')
    }
}

test('Resolve maps a governed route to its catalogued action and ceiling', () =>
{
    const resolution = new Fixture().Dispatcher().Resolve('DELETE', '/api/tenants/acme', '', undefined)
    assert.ok(resolution !== undefined)
    assert.equal(resolution?.ActionId, 'platform.tenant.delete')
    assert.equal(resolution?.Ceiling, AutomationCeiling.Supervised)
})

test('Resolve returns undefined for a read route and for an unknown route', () =>
{
    const dispatcher = new Fixture().Dispatcher()
    assert.equal(dispatcher.Resolve('GET', '/api/tenants', '', undefined), undefined)
    assert.equal(dispatcher.Resolve('DELETE', '/api/nope', '', undefined), undefined)
})

test('Permits is true only when the session holds the governed route app-role', () =>
{
    const dispatcher = new Fixture().Dispatcher()
    assert.equal(dispatcher.Permits('DELETE', '/api/tenants/acme', Fixture.Session([AppRole])), true)
    assert.equal(dispatcher.Permits('DELETE', '/api/tenants/acme', Fixture.Session([])), false)
})

test('Permits is false for a read route and for an unknown route', () =>
{
    const dispatcher = new Fixture().Dispatcher()
    assert.equal(dispatcher.Permits('GET', '/api/tenants', Fixture.Session([AppRole])), false)
    assert.equal(dispatcher.Permits('DELETE', '/api/nope', Fixture.Session([AppRole])), false)
})

test('Execute runs the real handler, fills the path param, and captures its status and body', async () =>
{
    const fixture = new Fixture()
    const execution = await fixture.Dispatcher().Execute(Fixture.Item('DELETE', '/api/tenants/acme'), Fixture.Context(), 'g-1')
    assert.equal(execution.Status, 200)
    assert.deepEqual(execution.Body, { ok: true, id: 'acme' })
    assert.deepEqual(fixture.Deleted, ['acme'])
})

test('Execute delivers the frozen body to a handler that reads JSON', async () =>
{
    const fixture = new Fixture()
    const body = Buffer.from(JSON.stringify({ clientId: 'c1', displayName: 'Acme' }))
    const execution = await fixture.Dispatcher().Execute(Fixture.Item('POST', '/api/tenants', body), Fixture.Context(), 'g-2')
    assert.equal(execution.Status, 201)
    assert.deepEqual(fixture.Created, [{ clientId: 'c1', displayName: 'Acme' }])
})

test('Execute audits the item as the service principal, noting the group id', async () =>
{
    const repo = new InMemoryAuditRepository()
    await new Fixture().Dispatcher(new AuditTrail(repo)).Execute(Fixture.Item('DELETE', '/api/tenants/acme'), Fixture.Context(), 'g-3')
    const entries = await repo.Recent(10)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].Actor, Actor)
    assert.ok(entries[0].Note?.includes('g-3'))
})

test('Execute audits a throwing handler as a server error and rethrows', async () =>
{
    const repo = new InMemoryAuditRepository()
    const dispatcher = new Fixture().Dispatcher(new AuditTrail(repo))
    await assert.rejects(dispatcher.Execute(Fixture.Item('DELETE', '/api/boom/acme'), Fixture.Context(), 'g-err'))
    const entries = await repo.Recent(10)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].Status, 500)
    assert.ok(entries[0].Note?.includes('g-err'))
})
