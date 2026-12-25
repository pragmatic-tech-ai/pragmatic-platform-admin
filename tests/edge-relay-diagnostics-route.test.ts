import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AutomationCeiling, HttpMethod, RouteCatalogue } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { RequestContext, Route } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { IEnvironmentService, IGraphService } from '../src/tenant-plane/index.js'
import { ControlPlaneHost } from '../src/control-plane-host.js'
import type { ControlPlaneHostOptions } from '../src/control-plane-host.js'
import type { IEdgeRelayDiagnosticsReader } from '../src/edge-relay-diagnostics-client.js'
import { HostRoutes } from '../src/hosts/host-routes.js'
import { OperatorIntentRoutes } from '../src/intents/operator-intent-routes.js'
import { RegistryOperatorRoutes } from '../src/registry/registry-operator-routes.js'
import { TwoTokenOperator } from '../src/tests/two-operator-fixture.js'

const ActionId = 'platform.control-plane.edge-relay-diagnostics'
const Path = '/api/control-plane/edge-relay-diagnostics'

async function Host(reader: IEdgeRelayDiagnosticsReader | undefined): Promise<ControlPlaneHost>
{
    const sessions = (await TwoTokenOperator.Sessions()).Sessions
    const hosts = new HostRoutes({ List: () => [] }, { List: () => [], HoldingSlotOn: () => [] }, { IssueHostCode: async () => ({ Code: 'x', ExpiresAt: new Date() }) })
    const options: ControlPlaneHostOptions = {
        Service: {} as IEnvironmentService,
        Graphs: {} as IGraphService,
        Operator: new TwoTokenOperator(),
        Sessions: sessions,
        Directory: {} as ControlPlaneHostOptions['Directory'],
        Deployments: {} as ControlPlaneHostOptions['Deployments'],
        Provisioning: {} as ControlPlaneHostOptions['Provisioning'],
        Observations: {} as ControlPlaneHostOptions['Observations'],
        EmailDomains: {} as ControlPlaneHostOptions['EmailDomains'],
        Hosts: hosts,
        Intents: new OperatorIntentRoutes({} as never, {} as never, {} as never),
        Registry: new RegistryOperatorRoutes({} as never),
        ...(reader === undefined ? {} : { EdgeRelayDiagnostics: reader }),
    }
    return new ControlPlaneHost(options)
}

function RouteFor(host: ControlPlaneHost, method: HttpMethod): Route | undefined
{
    return host.Routes().All().find(r => r.Definition.Method === method && r.Definition.Pattern === Path)
}

test('with the reader configured, the governed read is catalogued Autonomous and the operator GET is mounted', async () =>
{
    const host = await Host({ Read: async () => ({ ok: true }) })
    const entry = RouteCatalogue.Of(host.Routes().All()).find(e => e.ActionId === ActionId)
    assert.ok(entry !== undefined, 'the governed edge-relay-diagnostics action is catalogued')
    assert.equal(entry.Ceiling, AutomationCeiling.Autonomous)
    assert.ok(RouteFor(host, HttpMethod.Get) !== undefined, 'the operator GET read is mounted')
    assert.ok(RouteFor(host, HttpMethod.Post) !== undefined, 'the governed POST action is mounted')
})

test('without the reader, neither the GET nor the POST route is mounted (and nothing with that action id)', async () =>
{
    const host = await Host(undefined)
    assert.equal(RouteFor(host, HttpMethod.Get), undefined)
    assert.equal(RouteFor(host, HttpMethod.Post), undefined)
    assert.equal(RouteCatalogue.Of(host.Routes().All()).find(e => e.ActionId === ActionId), undefined)
})

test('both handlers relay the reader\'s reading as a 200 body', async () =>
{
    const reading = { At: 3, Snapshot: { At: 3, Tunnels: [], Routes: {} }, Recent: [] }
    let calls = 0
    const host = await Host({ Read: async () => { calls += 1; return reading } })
    for (const method of [HttpMethod.Get, HttpMethod.Post])
    {
        const route = RouteFor(host, method)
        assert.ok(route !== undefined, method)
        const written: { status?: number, body?: unknown } = {}
        const ctx = { WriteJson: (status: number, body: unknown) => { written.status = status; written.body = body } } as unknown as RequestContext
        await route.Definition.Handler(ctx)
        assert.equal(written.status, 200)
        assert.deepEqual(written.body, reading)
    }
    assert.equal(calls, 2)
})
