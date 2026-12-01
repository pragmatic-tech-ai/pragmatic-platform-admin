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
import { type IEnvironmentService, type IGraphService, HiveOrchestratorFactory, HiveBackend, InfraMode } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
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

describe('ControlPlaneHost hive delete removes the records only', () =>
{
    let host: ControlPlaneHost
    let parent: string
    let directory: PlatformDirectory
    let deployments: PlatformDeploymentRegistry
    let audit: InMemoryAuditRepository
    let events: string[]

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-hive-delete-'))
        const root = join(parent, 'static')
        mkdirSync(root)
        writeFileSync(join(root, 'index.html'), '<h1>portal</h1>')
        directory = new PlatformDirectory(
            new ClientRegistry(join(parent, 'clients.json')),
            new TenantRegistry(join(parent, 'tenants.json')),
            new HiveRegistry(join(parent, 'hives.json')),
            { List: () => [] })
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
        audit = new InMemoryAuditRepository()
        const sessions = await HostSessions.With(FakeOperator.Token, FakeOperator.Principal())
        host = new ControlPlaneHost({ Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: root, Operator: new FakeOperator(), Sessions: sessions.Sessions,
            Directory: directory, Entitlements: TestEntitlements.Gate(directory), Deployments: deployments, Provisioning: new FakeProvisioning(directory).AsService(), Observations: RolloutFixture.Observations(parent),
            Audit: audit })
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
})
