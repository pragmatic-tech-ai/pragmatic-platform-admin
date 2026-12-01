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
import { type IEnvironmentService, type IGraphService, HiveOrchestratorFactory, HiveBackend, InfraMode, type HiveRecord, IngressTlsSource } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { TwoTokenOperator, ActivityLog } from './two-operator-fixture.js'
import { ClientRegistry } from '../client-registry.js'
import { TenantRegistry } from '../tenant-registry.js'
import { HiveRegistry } from '../hive-registry.js'
import { PlatformDirectory } from '../platform-directory.js'
import { InClusterIdpSeedSource } from '../in-cluster-idp-seed.js'
import { ConsoleAdvertRegistry } from '../console-advert-registry.js'
import { ConsoleDomainApprovals } from '../console-domain-approvals.js'

type Reply = { status: number; body: string }

/** The Full and ReadOnly operators behind fixed session tokens. */
class FakeOperator extends TwoTokenOperator
{
}

class Harness
{
    public static readonly Good = { baseDomain: 'localtest.me', tls: { source: 'development' } }

    public static Put(host: ControlPlaneHost, path: string, body: unknown, token: string | null = FakeOperator.FullToken, extra: Record<string, string> = {}): Promise<Reply>
    {
        const payload = typeof body === 'string' ? body : JSON.stringify(body)
        const headers: Record<string, string> = { 'content-type': 'application/json', ...extra }
        if (token !== null)
        {
            headers.cookie = 'cp_session=' + token
        }
        const addr = host.Address()
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: addr.address, port: addr.port, method: 'PUT', path, headers }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', c => chunks.push(c as Buffer))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
            })
            req.on('error', reject)
            req.end(payload)
        })
    }
}

describe('ControlPlaneHost hive console settings', () =>
{
    let host: ControlPlaneHost
    let parent: string
    let directory: PlatformDirectory
    let audit: ActivityLog

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-hive-console-'))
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
        await directory.CreateTenant({ id: 't1', clientId: 'acme', displayName: 'T' })
        const spec = { cluster: { backend: HiveBackend.Local, mode: InfraMode.Attach }, registry: { mode: InfraMode.Provision } }
        await directory.CreateHive({ id: 'h1', tenantId: 't1', displayName: 'H1', ...spec })
        await directory.CreateHive({ id: 'h2', tenantId: 't1', displayName: 'H2', ...spec })
        audit = new ActivityLog()
        const deployments = await RolloutFixture.Create(parent, directory, new HiveOrchestratorFactory())
        host = new ControlPlaneHost({ Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: root, Operator: new FakeOperator(), Sessions: (await FakeOperator.Sessions()).Sessions,
            Directory: directory, Entitlements: TestEntitlements.Gate(directory), Deployments: deployments, Provisioning: new FakeProvisioning(directory).AsService(), Observations: RolloutFixture.Observations(parent),
            Audit: audit.Repository })
        await host.Listen(0, '127.0.0.1')
    })

    afterEach(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    it('PUT stores the console setting', async () =>
    {
        const r = await Harness.Put(host, '/api/hives/h1/console', Harness.Good)
        assert.equal(r.status, 200)
        const hive = JSON.parse(r.body) as HiveRecord
        assert.equal(hive.id, 'h1')
        assert.equal(hive.console?.baseDomain, 'localtest.me')
        assert.equal(directory.GetHive('h1')?.console?.tls.source, 'development')
    })

    it('PUT with a bad body is 400 with a plain sentence', async () =>
    {
        for (const body of [{ baseDomain: 'localhost', tls: { source: 'development' } }, { baseDomain: 'localtest.me', tls: { source: 'nope' } }])
        {
            const r = await Harness.Put(host, '/api/hives/h1/console', body)
            assert.equal(r.status, 400)
            assert.match(JSON.parse(r.body).error as string, /^[A-Z].*\.$/)
        }
        assert.equal((await Harness.Put(host, '/api/hives/h1/console', '{nope')).status, 400)
        assert.equal(directory.GetHive('h1')?.console, undefined)
    })

    it('PUT stores an ingress controller namespace and refuses one that is not a DNS label', async () =>
    {
        const ok = await Harness.Put(host, '/api/hives/h1/console', { ...Harness.Good, ingressNamespace: 'kube-system' })
        assert.equal(ok.status, 200)
        assert.equal(directory.GetHive('h1')?.console?.ingressNamespace, 'kube-system')
        const bad = await Harness.Put(host, '/api/hives/h1/console', { ...Harness.Good, ingressNamespace: 'Kube_System' })
        assert.equal(bad.status, 400)
        assert.match(JSON.parse(bad.body).error as string, /^The ingress controller namespace .*\.$/)
        assert.equal(directory.GetHive('h1')?.console?.ingressNamespace, 'kube-system')
    })

    it('PUT for an unknown hive is 404', async () =>
    {
        assert.equal((await Harness.Put(host, '/api/hives/nope/console', Harness.Good)).status, 404)
    })

    it('PUT for a tenant that already has a console is 409', async () =>
    {
        assert.equal((await Harness.Put(host, '/api/hives/h1/console', Harness.Good)).status, 200)
        const r = await Harness.Put(host, '/api/hives/h2/console', Harness.Good)
        assert.equal(r.status, 409)
        assert.match(JSON.parse(r.body).error as string, /already runs its console in hive h1/)
    })

    it('a read-only operator gets 403', async () =>
    {
        const r = await Harness.Put(host, '/api/hives/h1/console', Harness.Good, FakeOperator.ReadOnlyToken)
        assert.equal(r.status, 403)
        assert.equal(directory.GetHive('h1')?.console, undefined)
    })

    it('an unauthenticated PUT is 401 and changes nothing', async () =>
    {
        assert.equal((await Harness.Put(host, '/api/hives/h1/console', Harness.Good, null)).status, 401)
        assert.equal(directory.GetHive('h1')?.console, undefined)
    })

    it('a cross-origin PUT is 403 and changes nothing', async () =>
    {
        const r = await Harness.Put(host, '/api/hives/h1/console', Harness.Good, FakeOperator.FullToken, { origin: 'http://evil.example' })
        assert.equal(r.status, 403)
        assert.equal(directory.GetHive('h1')?.console, undefined)
    })

    it('an oversized body is 413', async () =>
    {
        const r = await Harness.Put(host, '/api/hives/h1/console', { ...Harness.Good, baseDomain: 'a'.repeat(10000) })
        assert.equal(r.status, 413)
        assert.equal(directory.GetHive('h1')?.console, undefined)
    })

    it('a tenant whose default console host is not a DNS name is 400', async () =>
    {
        await directory.CreateTenant({ id: 'Acme_1', clientId: 'acme', displayName: 'Odd' })
        await directory.CreateHive({ id: 'h3', tenantId: 'Acme_1', displayName: 'H3', cluster: { backend: HiveBackend.Local, mode: InfraMode.Attach }, registry: { mode: InfraMode.Provision } })
        const r = await Harness.Put(host, '/api/hives/h3/console', Harness.Good)
        assert.equal(r.status, 400)
        assert.match(JSON.parse(r.body).error as string, /^[A-Z].*\.$/)
    })

    it('the PUT is audited with the operator and the real status', async () =>
    {
        await Harness.Put(host, '/api/hives/h1/console', Harness.Good)
        await Harness.Put(host, '/api/hives/h2/console', Harness.Good)
        const entries = (await audit.Recent(10)).filter(e => e.path.endsWith('/console'))
        assert.deepEqual(entries.map(e => [e.actor, e.method, e.path, e.status]).sort(),
            [['op@example.com', 'PUT', '/api/hives/h1/console', 200], ['op@example.com', 'PUT', '/api/hives/h2/console', 409]])
    })
})

class Send
{
    public static Request(host: ControlPlaneHost, method: string, path: string, body?: unknown, token: string = FakeOperator.FullToken): Promise<Reply & { headers: Record<string, string | string[] | undefined> }>
    {
        const headers: Record<string, string> = { 'content-type': 'application/json', cookie: 'cp_session=' + token }
        const addr = host.Address()
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: addr.address, port: addr.port, method, path, headers }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', c => chunks.push(c as Buffer))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }))
            })
            req.on('error', reject)
            req.end(body === undefined ? undefined : JSON.stringify(body))
        })
    }
}

// A real advert store whose forgets can be made to fail (a store write failure after the record or setting is already gone).
class SwitchableAdverts extends ConsoleAdvertRegistry
{
    public FailForget = false

    public override async ForgetHive(hiveId: string): Promise<void>
    {
        if (this.FailForget)
        {
            throw new Error('disk full: secret-detail')
        }
        await super.ForgetHive(hiveId)
    }

    public override async ForgetTenant(tenantId: string): Promise<void>
    {
        if (this.FailForget)
        {
            throw new Error('disk full: secret-detail')
        }
        await super.ForgetTenant(tenantId)
    }
}

class SwitchableApprovals extends ConsoleDomainApprovals
{
    public FailForget = false

    public override async ForgetTenant(tenantId: string): Promise<void>
    {
        if (this.FailForget)
        {
            throw new Error('disk full: secret-detail')
        }
        await super.ForgetTenant(tenantId)
    }
}

// Captures console.error while a test body runs.
class ErrorLines
{
    public static async Capture(body: () => Promise<void>): Promise<string[]>
    {
        const lines: string[] = []
        const original = console.error
        console.error = (...args: unknown[]) => { lines.push(args.map(String).join(' ')) }
        try
        {
            await body()
        }
        finally
        {
            console.error = original
        }
        return lines
    }
}

describe('ControlPlaneHost in-hive console records', () =>
{
    let host: ControlPlaneHost
    let parent: string
    let directory: PlatformDirectory
    let adverts: SwitchableAdverts
    let approvals: SwitchableApprovals

    const reportFor = (tenantId: string, hiveId: string): Promise<unknown> =>
        adverts.Report({ tenantId, hiveId, consoleUrl: 'https://console-' + tenantId + '.localtest.me', fingerprints: [], emailDomains: [], reportedAt: new Date().toISOString() })

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-console-records-'))
        const root = join(parent, 'static')
        mkdirSync(root)
        writeFileSync(join(root, 'index.html'), '<h1>portal</h1>')
        directory = new PlatformDirectory(
            new ClientRegistry(join(parent, 'clients.json')),
            new TenantRegistry(join(parent, 'tenants.json')),
            new HiveRegistry(join(parent, 'hives.json')),
            { List: () => [] })
        await directory.Load()
        await directory.UseDefaultTrustRoot('platform-signing')
        await directory.RecordClient({ id: 'acme', displayName: 'Acme' })
        await directory.CreateProvisionedTenant({ id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'owner@t1.test', ownerPrincipalId: 'owner', idpBaseUrl: 'https://idp.test' })
        await directory.CreateHive({ id: 'h1', tenantId: 't1', displayName: 'H1', cluster: { backend: HiveBackend.Local, mode: InfraMode.Attach }, registry: { mode: InfraMode.Provision } })
        await directory.SetHiveConsole('h1', { baseDomain: 'localtest.me', tls: { source: IngressTlsSource.Development } })
        adverts = new SwitchableAdverts(join(parent, 'console-adverts.json'))
        approvals = new SwitchableApprovals(join(parent, 'console-domain-approvals.json'))
        const deployments = await RolloutFixture.Create(parent, directory, new HiveOrchestratorFactory())
        host = new ControlPlaneHost({ Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: root, Operator: new FakeOperator(), Sessions: (await FakeOperator.Sessions()).Sessions,
            Directory: directory, Entitlements: TestEntitlements.Gate(directory), Deployments: deployments, Provisioning: new FakeProvisioning(directory).AsService(), Observations: RolloutFixture.Observations(parent),
            Adverts: adverts, Approvals: approvals })
        await host.Listen(0, '127.0.0.1')
    })

    afterEach(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    it('DELETE console clears the setting and touches no cluster', async () =>
    {
        const r = await Send.Request(host, 'DELETE', '/api/hives/h1/console')
        assert.equal(r.status, 200)
        assert.equal((JSON.parse(r.body) as { hive: { console?: unknown } }).hive.console, undefined)
        assert.equal(directory.GetHive('h1')?.console, undefined)
    })

    it('removing the console forgets its advert', async () =>
    {
        await reportFor('t1', 'h1')
        const r = await Send.Request(host, 'DELETE', '/api/hives/h1/console')
        assert.equal(r.status, 200)
        assert.equal(adverts.ForTenant('t1'), undefined)
    })

    it('changing the console host keeps the advert until a reinstall reports the new host', async () =>
    {
        await reportFor('t1', 'h1')
        const r = await Harness.Put(host, '/api/hives/h1/console', { baseDomain: 'other.test', tls: { source: 'development' } })
        assert.equal(r.status, 200)
        assert.equal(adverts.ForTenant('t1')?.hiveId, 'h1')
    })

    it('hive delete forgets its advert', async () =>
    {
        await reportFor('t1', 'h1')
        const r = await Send.Request(host, 'DELETE', '/api/hives/h1')
        assert.equal(r.status, 200)
        assert.equal(adverts.ForTenant('t1'), undefined)
    })

    it('tenant delete forgets any advert and the approved domains, and keeps approvals when only the console or hive goes', async () =>
    {
        await approvals.Approve('t1', 'acme.example')
        await reportFor('t1', 'h1')
        assert.equal((await Send.Request(host, 'DELETE', '/api/hives/h1/console')).status, 200)
        assert.deepEqual(approvals.ApprovedFor('t1'), ['acme.example'])
        assert.equal((await Send.Request(host, 'DELETE', '/api/hives/h1')).status, 200)
        assert.deepEqual(approvals.ApprovedFor('t1'), ['acme.example'])
        await directory.CreateProvisionedTenant({ id: 't2', clientId: 'acme', displayName: 'T2', ownerEmail: 'owner@t2.test', ownerPrincipalId: 'owner', idpBaseUrl: 'https://idp.test' })
        await adverts.Report({ tenantId: 't2', hiveId: 'gone', consoleUrl: 'https://console-t2.localtest.me', fingerprints: [], emailDomains: [], reportedAt: new Date().toISOString() })
        await approvals.Approve('t2', 'two.example')
        assert.equal((await Send.Request(host, 'DELETE', '/api/tenants/t2')).status, 200)
        assert.equal(adverts.ForTenant('t2'), undefined)
        assert.deepEqual(approvals.ApprovedFor('t2'), [])
    })

    it('a failing advert store does not fail a completed console removal, hive delete or tenant delete, and logs the error name only', async () =>
    {
        adverts.FailForget = true
        approvals.FailForget = true
        await directory.CreateProvisionedTenant({ id: 't2', clientId: 'acme', displayName: 'T2', ownerEmail: 'owner@t2.test', ownerPrincipalId: 'owner', idpBaseUrl: 'https://idp.test' })
        const lines = await ErrorLines.Capture(async () =>
        {
            assert.equal((await Send.Request(host, 'DELETE', '/api/hives/h1/console')).status, 200)
            assert.equal((await Send.Request(host, 'DELETE', '/api/hives/h1')).status, 200)
            assert.equal((await Send.Request(host, 'DELETE', '/api/tenants/t2')).status, 200)
        })
        assert.equal(directory.GetHive('h1'), undefined)
        assert.equal(directory.GetTenant('t2'), undefined)
        assert.equal(lines.filter(l => l.includes('advert failed: Error')).length, 3)
        assert.equal(lines.filter(l => l.includes('email domain standing failed: Error')).length, 1)
        assert.ok(lines.every(l => !l.includes('secret-detail')))
    })

    it('a forced hive delete deletes the records the same way (the platform reaches into no cluster)', async () =>
    {
        const r = await Send.Request(host, 'DELETE', '/api/hives/h1?force=true')
        assert.equal(r.status, 200)
        assert.equal(directory.GetHive('h1'), undefined)
    })

    it('PUT console refuses an existing-secret named like the IdP own Secrets', async () =>
    {
        for (const name of [InClusterIdpSeedSource.TlsSecretNameOf('t1'), InClusterIdpSeedSource.AdminSecretNameOf('t1')])
        {
            const r = await Send.Request(host, 'PUT', '/api/hives/h1/console', { baseDomain: 'example.com', tls: { source: 'existing-secret', secretName: name } })
            assert.equal(r.status, 400)
            assert.match(JSON.parse(r.body).error as string, /^[A-Z].*identity provider.*\.$/)
        }
        assert.equal(directory.GetHive('h1')?.console?.baseDomain, 'localtest.me')
    })
})
