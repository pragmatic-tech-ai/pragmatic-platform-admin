import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { AutomationCeiling, AutomationGate, HttpMethod, InMemoryApprovalRepository, InMemoryAutomationPolicyRepository, RouteCatalogue } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { IEnvironmentService, IGraphService } from '../../tenant-plane/index.js'
import { MemoryRecordMap } from '../../tenant-plane/index.js'
import { ControlPlaneHost, type ControlPlaneHostOptions } from '../../control-plane-host.js'
import { OperatorSessions } from '../../operator-sessions.js'
import { ControlPlaneIntentSigner, ControlPlaneSigners } from '../control-plane-intent-signer.js'
import { RunningComponentVersions } from '../control-plane-component-sources.js'
import { ControlPlaneUpgrades, type IControlPlaneDigests } from '../control-plane-upgrades.js'
import { ControlPlaneIntentStore, type ControlPlaneUpgradeIntent } from '../control-plane-upgrade-intent.js'

/** Builds a control-plane host with (and without) the self-upgrade action, to pin its route catalogue + ceilings. */
class RoutesFixture
{
    public static readonly UpgradeId = 'platform.control-plane.self-upgrade'
    public static readonly RollbackId = 'platform.control-plane.rollback'
    public static readonly OrderStatusId = 'platform.control-plane.order-status'
    public static readonly ComponentsPath = '/api/control-plane/components'
    public static readonly OrderStatusPath = '/api/control-plane/order-status'
    private static readonly KeyType = 'ed25519'

    private static Digests(): IControlPlaneDigests
    {
        return { DigestFor: (_component, _version) => Promise.resolve('sha256:' + 'a'.repeat(64)) }
    }

    public static async ControlPlane(): Promise<ControlPlaneUpgrades>
    {
        const pair = generateKeyPairSync(RoutesFixture.KeyType, { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
        const store = new ControlPlaneIntentStore(new MemoryRecordMap<ControlPlaneUpgradeIntent>())
        await store.Load()
        return new ControlPlaneUpgrades({
            Store: store,
            Signers: new ControlPlaneSigners(ControlPlaneIntentSigner.FromPrivatePem(pair.privateKey, 'frontdoor-host')),
            Digests: RoutesFixture.Digests(),
            RunningVersions: new RunningComponentVersions(new Map([[ControlPlaneUpgrades.PlatformAdminComponent, '0.1.40']])),
        })
    }

    public static Host(controlPlane?: ControlPlaneUpgrades): ControlPlaneHost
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
            Automation: new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository()),
            ...(controlPlane === undefined ? {} : { ControlPlane: controlPlane }),
        } as ControlPlaneHostOptions
        return new ControlPlaneHost(options)
    }
}

describe('ControlPlaneHost self-upgrade routes', () =>
{
    const F = RoutesFixture

    it('catalogues the upgrade and rollback actions at the Supervised ceiling (so the gate queues an agent call)', async () =>
    {
        const entries = RouteCatalogue.Of(F.Host(await F.ControlPlane()).Routes().All())
        assert.equal(entries.find(e => e.ActionId === F.UpgradeId)?.Ceiling, AutomationCeiling.Supervised)
        assert.equal(entries.find(e => e.ActionId === F.RollbackId)?.Ceiling, AutomationCeiling.Supervised)
    })

    it('keeps the whole table a complete catalogue with the self-upgrade routes present', async () =>
    {
        RouteCatalogue.AssertComplete(F.Host(await F.ControlPlane()).Routes().All())
    })

    it('catalogues the order-status read as a governed POST action at the Autonomous ceiling (agent-callable, no approval)', async () =>
    {
        const routes = F.Host(await F.ControlPlane()).Routes().All()
        const entries = RouteCatalogue.Of(routes)
        assert.equal(entries.find(e => e.ActionId === F.OrderStatusId)?.Ceiling, AutomationCeiling.Autonomous)
        const mounted = routes.some(r => r.Definition.Method === HttpMethod.Post && r.Definition.Pattern === F.OrderStatusPath && r.Definition.ActionId === F.OrderStatusId)
        assert.equal(mounted, true)
    })

    it('leaves the routes unmounted when the action is not configured', () =>
    {
        const entries = RouteCatalogue.Of(F.Host().Routes().All())
        assert.equal(entries.find(e => e.ActionId === F.UpgradeId), undefined)
        assert.equal(entries.find(e => e.ActionId === F.RollbackId), undefined)
        assert.equal(entries.find(e => e.ActionId === F.OrderStatusId), undefined)
    })

    it('mounts the ungoverned components status read only when the action is configured', async () =>
    {
        const mounted = F.Host(await F.ControlPlane()).Routes().All().some(r => r.Definition.Method === HttpMethod.Get && r.Definition.Pattern === F.ComponentsPath)
        assert.equal(mounted, true)
        const absent = F.Host().Routes().All().some(r => r.Definition.Method === HttpMethod.Get && r.Definition.Pattern === F.ComponentsPath)
        assert.equal(absent, false)
    })
})
