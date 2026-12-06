import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationCeiling, AutomationGate, InMemoryApprovalRepository, InMemoryAutomationPolicyRepository, RouteCatalogue } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { IEnvironmentService, IGraphService } from '../tenant-plane/index.js'
import { ControlPlaneHost, type ControlPlaneHostOptions } from '../control-plane-host.js'
import { OperatorSessions } from '../operator-sessions.js'

/**
 * A control-plane host built with (and without) the Lane C1 automation gate, to pin the wiring: the AutomationEndpoint's
 * three Bucket-2 mutations are catalogued None, the whole table stays a complete catalogue with the endpoint present, the
 * gate-wired host boots, and nothing mounts the automation surface when no gate is given.
 */
class AutomationWiringFixture
{
    public static readonly PolicySetId = 'platform.automation.policy-set'
    public static readonly ApproveId = 'platform.automation.approval-approve'
    public static readonly RefuseId = 'platform.automation.approval-refuse'
    public static readonly AutomationPrefix = '/api/automation'
    public static readonly Loopback = '127.0.0.1'

    public static Gate(): AutomationGate
    {
        return new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository())
    }

    public static Host(gate?: AutomationGate): ControlPlaneHost
    {
        const options = {
            Service: {} as IEnvironmentService,
            Graphs: {} as IGraphService,
            Operator: {} as ControlPlaneHostOptions['Operator'],
            Sessions: new OperatorSessions(OperatorSessions.InMemory(), false),
            Directory: {} as ControlPlaneHostOptions['Directory'],
            Deployments: {} as ControlPlaneHostOptions['Deployments'],
            Provisioning: {} as ControlPlaneHostOptions['Provisioning'],
            Observations: {} as ControlPlaneHostOptions['Observations'],
            ...(gate === undefined ? {} : { Automation: gate }),
        } as ControlPlaneHostOptions
        return new ControlPlaneHost(options)
    }
}

describe('ControlPlaneHost automation gate wiring', () =>
{
    const F = AutomationWiringFixture

    it('catalogues the AutomationEndpoint mutations (policy-set, approve, refuse) at the None ceiling when a gate is wired', () =>
    {
        const entries = RouteCatalogue.Of(F.Host(F.Gate()).Routes().All())
        for (const id of [F.PolicySetId, F.ApproveId, F.RefuseId])
        {
            assert.equal(entries.find(e => e.ActionId === id)?.Ceiling, AutomationCeiling.None, id)
        }
    })

    it('keeps the whole table a complete catalogue with the endpoint present (AssertComplete does not throw)', () =>
    {
        RouteCatalogue.AssertComplete(F.Host(F.Gate()).Routes().All())
    })

    it('boots a listener with the gate wired (AppHost asserts completeness in its constructor)', async () =>
    {
        const host = F.Host(F.Gate())
        await host.Listen(0, F.Loopback)
        try
        {
            assert.ok(host.Address().port > 0)
        }
        finally
        {
            await host.Close()
        }
    })

    it('mounts no /api/automation route when no gate is given', () =>
    {
        const patterns = F.Host().Routes().All().map(r => r.Definition.Pattern)
        assert.ok(!patterns.some(p => p.startsWith(F.AutomationPrefix)), 'no automation routes without a gate')
    })
})
