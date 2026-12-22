import { strict as assert } from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ControlPlaneHost } from '../control-plane-host.js'
import { TestEntitlements } from './test-entitlements.js'
import { FakeProvisioning } from './fake-provisioning.js'
import { RolloutFixture } from './rollout-fixture.js'
import { HostSessions } from './host-sessions.js'
import { ClientRegistry } from '../client-registry.js'
import { TenantRegistry } from '../tenant-registry.js'
import { HiveRegistry } from '../hive-registry.js'
import { PlatformDirectory } from '../platform-directory.js'
import { OperatorRole, type IOperatorIdentity, type OperatorPrincipal, type OperatorSummary } from '../operator-identity.js'
import { HiveOrchestratorFactory, type IEnvironmentService, type IGraphService, type ISealedSecrets } from '../tenant-plane/index.js'
import { FakeParentIdpBase } from './parent-idp-fixture.js'

type Reply = { status: number; body: string }

class Operator implements IOperatorIdentity
{
    public static readonly Token = 'valid-token'
    public static Principal(): OperatorPrincipal
    {
        return { email: 'op@example.com', principalId: 'p1', role: OperatorRole.Full }
    }

    public async Verify(): Promise<OperatorPrincipal | null> { return null }
    public async PrincipalOf(principalId: string): Promise<OperatorPrincipal | null> { return { email: 'op@example.com', principalId, role: OperatorRole.Full } }
    public async ListOperators(): Promise<readonly OperatorSummary[]> { return [] }
    public async SetOperatorRole(): Promise<void> {}
    public async ChangeOwnPassword(): Promise<boolean> { return false }
    public async ResetOperatorPassword(): Promise<string> { return '' }
    public async SetOperatorDisabled(): Promise<void> {}
    public async RevokeOperatorSessions(): Promise<void> {}
    public async CreateOperator(): Promise<void> {}
}

class Credentials implements ISealedSecrets
{
    public async Get(): Promise<Buffer | undefined> { return undefined }
    public async Put(): Promise<void> {}
    public async Delete(): Promise<void> {}
}

/** A recording parent IdP seam: records only the broker deregister, which is all the orphan-cleanup action drives. */
class RecordingParent extends FakeParentIdpBase
{
    public readonly calls: string[] = []
    public async Deregister(clientId: string, tenantId: string): Promise<void> { this.calls.push('deregister-broker:' + clientId + ':' + tenantId) }
}

class Harness
{
    public static Send(host: ControlPlaneHost, method: string, path: string, body?: unknown): Promise<Reply>
    {
        const text = body === undefined ? undefined : JSON.stringify(body)
        const headers: Record<string, string> = { 'content-type': 'application/json', cookie: 'cp_session=' + Operator.Token }
        if (text !== undefined)
        {
            headers['content-length'] = String(Buffer.byteLength(text))
        }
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
            req.end(text)
        })
    }
}

describe('orphan-broker cleanup (platform.org-brokers.deregister-orphan)', () =>
{
    let host: ControlPlaneHost
    let directory: PlatformDirectory
    let root: string
    let parentIdp: RecordingParent

    async function Start(withParent: boolean): Promise<void>
    {
        root = mkdtempSync(join(tmpdir(), 'cp-orphan-broker-'))
        const staticDir = join(root, 'static')
        mkdirSync(staticDir)
        writeFileSync(join(staticDir, 'index.html'), '<h1>portal</h1>')
        directory = new PlatformDirectory(
            new ClientRegistry(join(root, 'clients.json')),
            new TenantRegistry(join(root, 'tenants.json')),
            new HiveRegistry(join(root, 'hives.json')),
            { List: () => [] })
        await directory.Load()
        await directory.RecordClient({ id: 'acme', displayName: 'Acme' })
        const deployments = await RolloutFixture.Create(root, directory, new HiveOrchestratorFactory())
        const sessions = await HostSessions.With(Operator.Token, Operator.Principal())
        parentIdp = new RecordingParent()
        host = new ControlPlaneHost({
            Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: staticDir, Operator: new Operator(), Sessions: sessions.Sessions,
            Directory: directory, Entitlements: TestEntitlements.Gate(directory, new TestEntitlements()), Deployments: deployments,
            Provisioning: new FakeProvisioning(directory).AsService(), Observations: RolloutFixture.Observations(root),
            ...(withParent ? { ParentIdp: parentIdp } : {}),
            Credentials: new Credentials(),
        })
        await host.Listen(0, '127.0.0.1')
    }

    afterEach(async () =>
    {
        await host.Close()
        rmSync(root, { recursive: true, force: true })
    })

    describe('with the parent seam on', () =>
    {
        beforeEach(async () => { await Start(true) })

        it('deregisters an orphaned disposable-test broker whose tenant is gone, and is idempotent', async () =>
        {
            const r = await Harness.Send(host, 'DELETE', '/api/orgs/acme/broker-clients/e2e-fedlogin-d1221t2127')
            assert.equal(r.status, 200, r.body)
            assert.deepEqual(parentIdp.calls, ['deregister-broker:acme:e2e-fedlogin-d1221t2127'])
            const parsed = JSON.parse(r.body) as { clientId: string; tenantId: string; brokerClientId: string; deregistered: boolean }
            assert.equal(parsed.clientId, 'acme')
            assert.equal(parsed.tenantId, 'e2e-fedlogin-d1221t2127')
            assert.equal(parsed.brokerClientId, 'broker-e2e-fedlogin-d1221t2127')
            assert.equal(parsed.deregistered, true)
            // Idempotent at the parent: a repeat is still a 200 (Deregister of an absent client is not an error).
            assert.equal((await Harness.Send(host, 'DELETE', '/api/orgs/acme/broker-clients/e2e-fedlogin-d1221t2127')).status, 200)
            assert.equal(parentIdp.calls.length, 2)
        })

        it('403s a broker whose tenant id lacks the reserved disposable-test prefix — never staff', async () =>
        {
            // Staff's broker: clientId `pragmatic`, tenant `pragmatic-001`. The reserved-prefix guard refuses it outright,
            // so the autonomous cleanup can never reach staff's (or any non-e2e) broker — nothing is deregistered.
            for (const [clientId, tenantId] of [['pragmatic', 'pragmatic-001'], ['acme', 't1'], ['acme', 'e2e']])
            {
                const r = await Harness.Send(host, 'DELETE', `/api/orgs/${clientId}/broker-clients/${tenantId}`)
                assert.equal(r.status, 403, clientId + '/' + tenantId + ': ' + r.body)
            }
            assert.deepEqual(parentIdp.calls, [])
        })

        it('409s a tenant id that is still live, pointing at platform.tenant.deregister-broker', async () =>
        {
            // Even with the reserved prefix, a live tenant's broker is off-limits here (its tenant can be tag-checked by
            // the normal deregister-broker action). Belt-and-suspenders: staff's tenant is permanently live, so this guard
            // alone would bar it even were the prefix guard somehow satisfied.
            await directory.CreateTenant({ id: 'e2e-live', clientId: 'acme', displayName: 'L', ownerEmail: 'o@x.test', tags: [ObjectTag.Temporary, ObjectTag.Teardown] })
            const r = await Harness.Send(host, 'DELETE', '/api/orgs/acme/broker-clients/e2e-live')
            assert.equal(r.status, 409, r.body)
            assert.deepEqual(parentIdp.calls, [])
        })
    })

    describe('with the parent seam off', () =>
    {
        beforeEach(async () => { await Start(false) })

        it('409s (the federated-parent IdP seam is not configured) and deregisters nothing', async () =>
        {
            const r = await Harness.Send(host, 'DELETE', '/api/orgs/acme/broker-clients/e2e-fedlogin-d1221t2127')
            assert.equal(r.status, 409, r.body)
        })
    })
})
