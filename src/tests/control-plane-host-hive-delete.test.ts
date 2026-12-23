import { TestEntitlements } from './test-entitlements.js'
import { strict as assert } from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { FakeProvisioning } from './fake-provisioning.js'
import { RolloutFixture } from './rollout-fixture.js'
import { ControlPlaneHost } from '../control-plane-host.js'
import { type IEnvironmentService, type IGraphService, type EnvironmentRecord, HiveOrchestratorFactory, HiveBackend, InfraMode, MemoryRecordMap, EnvType, Template, EnvStatus } from '../tenant-plane/index.js'
import { PlacementStore, PlacementState, type PlacementRecord } from '../placement/placement-record.js'
import { PlacementRegistry } from '../placement/placement-registry.js'
import { OperatorRole, type IOperatorIdentity, type OperatorPrincipal, type OperatorSummary } from '../operator-identity.js'
import { HostSessions } from './host-sessions.js'
import { ClientRegistry } from '../client-registry.js'
import { TenantRegistry } from '../tenant-registry.js'
import { HiveRegistry } from '../hive-registry.js'
import { PlatformDirectory } from '../platform-directory.js'
import type { PlatformDeploymentRegistry } from '../platform-deployment-registry.js'
import { InMemoryAuditRepository } from '@pragmatic-tech-ai/pragmatic-app-host'

type Reply = { status: number; body: string }
type DeleteBody = { ok?: boolean; retained?: string[]; failed?: string[]; notice?: string; error?: string; code?: string }

/** A minimal environment store serving both the directory's environment lookup (List) and the host's IEnvironmentService
 *  (List + Delete) over one shared array, so a cascade's Service.Delete also clears the directory's hive-deletable check.
 *  Every other IEnvironmentService method is unused by the delete path. */
class FakeEnvironments
{
    public readonly records: EnvironmentRecord[] = []
    public readonly deleted: string[] = []

    public static Record(name: string, hiveId: string, tenantId: string): EnvironmentRecord
    {
        return { name, type: EnvType.Development, template: Template.DevBlank, environmentId: name, hiveId, tenantId, createdAt: new Date(0).toISOString(), status: EnvStatus.Running }
    }

    public List(): readonly EnvironmentRecord[]
    {
        return this.records
    }

    public async Delete(name: string): Promise<void>
    {
        this.deleted.push(name)
        const index = this.records.findIndex(r => r.name === name)
        if (index >= 0)
        {
            this.records.splice(index, 1)
        }
    }

    public AsService(): IEnvironmentService
    {
        return this as unknown as IEnvironmentService
    }
}

class FakeOperator implements IOperatorIdentity
{
    public static readonly Token = 'full-token'
    public static readonly Email = 'op@example.com'
    public static readonly PrincipalId = 'p1'

    /** The operator the planted session names. */
    public static Principal(): OperatorPrincipal
    {
        return { email: FakeOperator.Email, principalId: FakeOperator.PrincipalId, role: OperatorRole.Full }
    }

    public async Verify(_email: string, _password: string): Promise<OperatorPrincipal | null> { return null }

    public async PrincipalOf(principalId: string): Promise<OperatorPrincipal | null>
    {
        return { email: FakeOperator.Email, principalId, role: OperatorRole.Full }
    }

    public async ListOperators(): Promise<readonly OperatorSummary[]> { return [] }
    public async SetOperatorRole(_e: string, _r: OperatorRole, _a: string): Promise<void> { }
    public async ChangeOwnPassword(_p: string, _c: string, _n: string): Promise<boolean> { return false }
    public async ResetOperatorPassword(_e: string): Promise<string> { return '' }
    public async SetOperatorDisabled(_e: string, _d: boolean, _a: string): Promise<void> { }
    public async RevokeOperatorSessions(_e: string): Promise<void> { }
    public async CreateOperator(_e: string, _p: string, _r: OperatorRole): Promise<void> { }
}

class Harness
{
    public static Send(host: ControlPlaneHost, method: string, path: string): Promise<Reply>
    {
        const headers: Record<string, string> = { 'content-type': 'application/json', cookie: 'cp_session=' + FakeOperator.Token }
        const addr = host.Address()
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: addr.address, port: addr.port, method, path, headers }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', c => chunks.push(c as Buffer))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
            })
            req.on('error', reject)
            req.end()
        })
    }
}

describe('ControlPlaneHost hive and tenant delete decommission the placements that held the slots', () =>
{
    let host: ControlPlaneHost
    let parent: string
    let directory: PlatformDirectory
    let deployments: PlatformDeploymentRegistry
    let placements: PlacementRegistry
    let audit: InMemoryAuditRepository
    let events: string[]
    let fakeEnv: FakeEnvironments

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-hive-delete-'))
        const root = join(parent, 'static')
        mkdirSync(root)
        writeFileSync(join(root, 'index.html'), '<h1>portal</h1>')
        fakeEnv = new FakeEnvironments()
        directory = new PlatformDirectory(
            new ClientRegistry(join(parent, 'clients.json')),
            new TenantRegistry(join(parent, 'tenants.json')),
            new HiveRegistry(join(parent, 'hives.json')),
            fakeEnv)
        await directory.Load()
        await directory.RecordClient({ id: 'acme', displayName: 'Acme' })
        events = []
        deployments = await RolloutFixture.Create(parent, directory, new HiveOrchestratorFactory())
        for (const [id, backend, mode] of [['local1', HiveBackend.Local, InfraMode.Attach], ['aks1', HiveBackend.Aks, InfraMode.Attach]] as const)
        {
            await directory.CreateTenant({ id: 't-' + id, clientId: 'acme', displayName: 'T ' + id })
            await directory.CreateHive({ id, tenantId: 't-' + id, displayName: id, cluster: { backend, mode }, registry: { mode: InfraMode.Provision } })
        }
        // Record the delete's platform steps in order.
        const deregister = deployments.DeregisterHive.bind(deployments)
        deployments.DeregisterHive = async (id: string) => { events.push('DeregisterHive'); await deregister(id) }
        const remove = directory.DeleteHive.bind(directory)
        directory.DeleteHive = async (id: string) => { events.push('DeleteHive'); await remove(id) }
        const placementStore = new PlacementStore(new MemoryRecordMap<PlacementRecord>())
        await placementStore.Load()
        placements = new PlacementRegistry(placementStore)
        audit = new InMemoryAuditRepository()
        const sessions = await HostSessions.With(FakeOperator.Token, FakeOperator.Principal())
        host = new ControlPlaneHost({ Service: fakeEnv.AsService(), Graphs: {} as IGraphService, PortalRoot: root, Operator: new FakeOperator(), Sessions: sessions.Sessions,
            Directory: directory, Entitlements: TestEntitlements.Gate(directory), Deployments: deployments, Provisioning: new FakeProvisioning(directory).AsService(), Observations: RolloutFixture.Observations(parent),
            Placements: placements, Audit: audit })
        await host.Listen(0, '127.0.0.1')
    })

    afterEach(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    it('deregisters the rollout registration, then deletes the record; nothing is retained and nothing is noted', async () =>
    {
        const r = await Harness.Send(host, 'DELETE', '/api/hives/local1')
        assert.equal(r.status, 200)
        assert.deepEqual(events, ['DeregisterHive', 'DeleteHive'])
        assert.equal(directory.GetHive('local1'), undefined)
        const body = JSON.parse(r.body) as DeleteBody
        assert.deepEqual([body.ok, body.retained, body.failed, body.notice], [true, [], [], undefined])
        assert.equal((await audit.Recent(10)).find(e => e.Action === 'DELETE')?.Note, undefined)
    })

    it('a hive on any backend is deleted the same way: no cluster is reached', async () =>
    {
        assert.equal((await Harness.Send(host, 'DELETE', '/api/hives/aks1')).status, 200)
        assert.deepEqual(events, ['DeregisterHive', 'DeleteHive'])
        assert.equal(directory.GetHive('aks1'), undefined)
    })

    it('delete anyway (?force=true) is the same delete, audited as such', async () =>
    {
        const r = await Harness.Send(host, 'DELETE', '/api/hives/local1?force=true')
        assert.equal(r.status, 200)
        assert.equal(directory.GetHive('local1'), undefined)
        assert.equal((await audit.Recent(10)).find(e => e.Action === 'DELETE')?.Note, 'deleted anyway (force=true)')
    })

    it('a deregistration failure leaves the record for retry', async () =>
    {
        deployments.DeregisterHive = async () => { events.push('DeregisterHive'); throw new Error('disk full') }
        assert.equal((await Harness.Send(host, 'DELETE', '/api/hives/local1')).status, 500)
        assert.ok(directory.GetHive('local1') !== undefined)
        assert.ok(!events.includes('DeleteHive'))
    })

    it('a record delete that failed once completes on retry', async () =>
    {
        const remove = directory.DeleteHive.bind(directory)
        let failOnce = true
        directory.DeleteHive = async (id: string) =>
        {
            events.push('DeleteHive')
            if (failOnce)
            {
                failOnce = false
                throw new Error('disk full')
            }
            await remove(id)
        }
        assert.equal((await Harness.Send(host, 'DELETE', '/api/hives/local1')).status, 500)
        assert.ok(directory.GetHive('local1') !== undefined)
        assert.equal((await Harness.Send(host, 'DELETE', '/api/hives/local1')).status, 200)
        assert.equal(directory.GetHive('local1'), undefined)
    })

    /** Drives a placement to placed on a host with hive `hiveId` enrolled from it, so it holds the host's slot. */
    async function placed(hiveId: string, tenantId: string): Promise<string>
    {
        const p = await placements.Request('acme', tenantId, 'op')
        await placements.Schedule(p.id, { HostId: 'h1', Label: hiveId + '-aaaa', HiveHostName: 'x', EngineVersion: '0.1.0', ChartDigest: 'sha256:' + 'a'.repeat(64) })
        await placements.MarkPlaced(p.id, { host: '10.0.0.1', port: 6443 })
        await placements.LinkHive(p.id, hiveId)
        return p.id
    }

    it('remove means remove: deleting a placed hive begins its placement removal so its host frees the slot', async () =>
    {
        const id = await placed('local1', 't-local1')
        assert.equal((await Harness.Send(host, 'DELETE', '/api/hives/local1')).status, 200)
        assert.equal(directory.GetHive('local1'), undefined)
        assert.equal(placements.Get(id)?.state, PlacementState.Removing, 'the slot is freed, not stranded')
    })

    it('deleting a tenant withdraws a placement no hive enrolled from yet (requested → cancelled)', async () =>
    {
        await directory.CreateTenant({ id: 't-empty', clientId: 'acme', displayName: 'Empty' })
        const p = await placements.Request('acme', 't-empty', 'op')
        assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t-empty')).status, 200)
        assert.equal(directory.GetTenant('t-empty'), undefined)
        assert.equal(placements.Get(p.id)?.state, PlacementState.Cancelled)
    })

    it('deleting a tenant begins removal of its scheduled placement, so its host frees the slot', async () =>
    {
        await directory.CreateTenant({ id: 't-sched', clientId: 'acme', displayName: 'Sched' })
        const p = await placements.Request('acme', 't-sched', 'op')
        await placements.Schedule(p.id, { HostId: 'h1', Label: 't-sched-aaaa', HiveHostName: 'x', EngineVersion: '0.1.0', ChartDigest: 'sha256:' + 'a'.repeat(64) })
        assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t-sched')).status, 200)
        assert.equal(placements.Get(p.id)?.state, PlacementState.Removing)
    })

    it('a non-empty hive 409s a bare delete, but ?cascade=true deletes its environments first, then the hive', async () =>
    {
        fakeEnv.records.push(FakeEnvironments.Record('e1', 'local1', 't-local1'), FakeEnvironments.Record('e2', 'local1', 't-local1'))
        assert.equal((await Harness.Send(host, 'DELETE', '/api/hives/local1')).status, 409, 'a non-empty hive still fails closed without cascade')
        assert.ok(directory.GetHive('local1') !== undefined)
        const r = await Harness.Send(host, 'DELETE', '/api/hives/local1?cascade=true')
        assert.equal(r.status, 200)
        assert.deepEqual([...fakeEnv.deleted].sort(), ['e1', 'e2'])
        assert.equal(directory.GetHive('local1'), undefined)
        assert.equal((await audit.Recent(10)).find(e => e.Action === 'DELETE')?.Note, 'cascaded teardown (cascade=true)')
    })

    it('a tenant that owns a hive 409s a bare delete, but ?cascade=true tears down its hives, then the tenant', async () =>
    {
        const id = await placed('local1', 't-local1')
        assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t-local1')).status, 409, 'a tenant with a hive still fails closed without cascade')
        assert.ok(directory.GetTenant('t-local1') !== undefined)
        const r = await Harness.Send(host, 'DELETE', '/api/tenants/t-local1?cascade=true')
        assert.equal(r.status, 200)
        assert.equal(directory.GetHive('local1'), undefined, 'the hive is torn down by the cascade')
        assert.equal(placements.Get(id)?.state, PlacementState.Removing, 'the hive\'s slot is freed')
        assert.equal(directory.GetTenant('t-local1'), undefined, 'then the tenant itself')
        assert.equal((await audit.Recent(10)).find(e => e.Action === 'DELETE')?.Note, 'cascaded teardown (cascade=true)')
    })

    it('POST /api/tenants/ID/teardown is the first-class cascade an automation client can drive (tears down hives, then the tenant)', async () =>
    {
        fakeEnv.records.push(FakeEnvironments.Record('e1', 'local1', 't-local1'))
        const id = await placed('local1', 't-local1')
        const r = await Harness.Send(host, 'POST', '/api/tenants/t-local1/teardown')
        assert.equal(r.status, 200)
        assert.deepEqual(JSON.parse(r.body), { ok: true })
        assert.deepEqual(fakeEnv.deleted, ['e1'], 'the hive\'s environment is torn down in the cascade')
        assert.equal(directory.GetHive('local1'), undefined, 'the hive is torn down')
        assert.equal(placements.Get(id)?.state, PlacementState.Removing, 'the hive\'s slot is freed')
        assert.equal(directory.GetTenant('t-local1'), undefined, 'then the tenant itself')
        assert.equal((await audit.Recent(10)).find(e => e.Action === 'POST' && e.Target.includes('teardown'))?.Note, 'cascaded teardown (cascade=true)')
    })
})
