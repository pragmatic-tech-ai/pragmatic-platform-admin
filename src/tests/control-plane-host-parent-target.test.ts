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
import { ProvisioningOrchestrator } from '../provisioning-orchestrator.js'
import { ParentIdpTargets, ParentTargetPolicy, type ParentTarget } from '../parent-idp-target.js'
import type { HyperscalerConnection, HyperscalerUpstream, ParentLinkProvision, ParentOperatorSeed } from '../parent-idp-provisioner.js'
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
    public readonly entries = new Map<string, Buffer>()
    public async Get(ref: string): Promise<Buffer | undefined> { return this.entries.get(ref) }
    public async Put(ref: string, value: Buffer): Promise<void> { this.entries.set(ref, value) }
    public async Delete(ref: string): Promise<void> { this.entries.delete(ref) }
}

/** A recording stand-in for a parent IdP seam (the configured one or a supplied one). */
class RecordingParent extends FakeParentIdpBase
{
    public readonly calls: string[] = []

    public constructor(public readonly issuer: string) { super() }

    public async EnsureOrgRealm(clientId: string): Promise<void> { this.calls.push('ensure-org-realm:' + clientId) }
    public async Register(clientId: string, tenantId: string, hiveId: string): Promise<ParentLinkProvision>
    {
        this.calls.push('register:' + clientId + ':' + tenantId + ':' + hiveId)
        return { clientId: 'broker-' + tenantId, secret: 'minted-secret', redirectUri: 'https://' + hiveId + '-idp.test/cb', issuer: this.issuer + '/realms/org-' + clientId, groups: ['/operators', '/tenant-admins/' + tenantId], groupsClaim: undefined }
    }
    public async Deregister(clientId: string, tenantId: string): Promise<void> { this.calls.push('deregister:' + clientId + ':' + tenantId) }
    public async ConnectHyperscaler(_clientId: string, _upstream: HyperscalerUpstream): Promise<HyperscalerConnection> { throw new Error('unused') }
    public async EnsureOperatorGroup(clientId: string, group: string): Promise<void> { this.calls.push('ensure-group:' + clientId + ':' + group) }
    public async SeedOperator(clientId: string, account: ParentOperatorSeed): Promise<void> { this.calls.push('seed:' + clientId + ':' + account.principalId) }
    public async AddOperatorToGroup(clientId: string, principalId: string, group: string): Promise<void> { this.calls.push('add:' + clientId + ':' + principalId + ':' + group) }
    public async RemoveOperatorFromGroup(clientId: string, principalId: string, group: string): Promise<void> { this.calls.push('remove:' + clientId + ':' + principalId + ':' + group) }
    public async SetOperatorDisabled(clientId: string, principalId: string, disabled: boolean): Promise<void> { this.calls.push('disable:' + clientId + ':' + principalId + ':' + disabled) }
    public async RemoveOperatorGroup(clientId: string, group: string): Promise<void> { this.calls.push('remove-group:' + clientId + ':' + group) }
}

class Samples
{
    // A real self-signed root (CN=Test Root CA): the pinned CA's CaRootIssue preflight requires a self-signed anchor.
    public static readonly Pem = `-----BEGIN CERTIFICATE-----
MIIDDzCCAfegAwIBAgIUbAkB+LGm87vDpcFl+iVyKLdGAT0wDQYJKoZIhvcNAQEL
BQAwFzEVMBMGA1UEAwwMVGVzdCBSb290IENBMB4XDTI2MTIyMjEwMDYwNFoXDTM2
MTIxOTEwMDYwNFowFzEVMBMGA1UEAwwMVGVzdCBSb290IENBMIIBIjANBgkqhkiG
9w0BAQEFAAOCAQ8AMIIBCgKCAQEAx/c+PmFKfz61fnD4oNZJOXJF3A2f8NxtK4Ap
GUaVI8gF2r71SPiVVxpJJutkCzc9SlF6EGYGjgdP7/w7WIuaEp2pt4yXsh7WwBl+
szYcZLG7d+Af+l8/Y8VYj/Vr0eES4rmoafbRtN+CsySi651kQLucgS+vofsFJZi9
3WMmJaCsFXwO7oHPUOpeICDa3rvvtzqs6InMWS6PJuguJ1SETqSb5RGgNiEQ3i6b
M4IFbl8XhF6Q4KpYu8YxkFEYgw+hkR+y74nFxEcqi4XjR6kXqhR6EcL/IrwZ4IQV
4XfcoxsVNAh6IZAahhwG2yWDdHFQGFGwMc7Tn4yXelt+IgAz4QIDAQABo1MwUTAd
BgNVHQ4EFgQUe3/xar+sJ+td1BJDDx0vT9cH8FcwHwYDVR0jBBgwFoAUe3/xar+s
J+td1BJDDx0vT9cH8FcwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOC
AQEAXGkUor1OcX7lRc1T/1mKmT/RtxwKwTAqSjvTDw/4IDVqt8pjn2bMSNGctfmP
gCj4ZP2H6pSo4wEP3+34F27G7t7NE12ToECcRbV3fygDvIR3MLYcJfwXOr1oFT7a
CNQZDs7PoqErFGw5hDZ3VeqYp0P5ArJEsLAyUCRA+ooM+7YVfuiDIao77STtI7Ag
7ox1yqN1CqtJgXQa7AlgS9Du0rSVE9PTALiB4eArqrh3n34BLc7pXjUx0Y/ABr25
/zoi+leG97MKf5r1ERSqzagTTPZsUeYk4trGMeKU27e+DTJvsSkYcIz6BFukSiB9
XXCwPmQzwKhuiqqlYk94KnQLfg==
-----END CERTIFICATE-----
`
    public static readonly Token = 'throwaway-admin-token-xyz'
    public static readonly ThrowawayIssuer = 'https://parent.e2e.test'
    public static readonly ConfiguredIssuer = 'https://configured.test'
    public static readonly ProductionAdmin = 'https://100.64.0.2:9443'
    public static readonly ProductionIssuer = 'https://login.pragmatic-tech.ai'
    public static readonly TestTags = [ObjectTag.Temporary, ObjectTag.Teardown]

    public static Target(over: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { adminUrl: 'https://parent.e2e.test:9443', publicIssuerBase: Samples.ThrowawayIssuer, ...over }
    }

    public static Credential(): Record<string, unknown>
    {
        return { adminToken: Samples.Token, ca: Samples.Pem }
    }

    /** A provision body for a NEW tenant `t1` born with `tags`, plus a per-call parent target unless `target` is false. */
    public static ProvisionBody(tags: readonly string[] | undefined, target: Record<string, unknown> | false = Samples.Target()): Record<string, unknown>
    {
        return {
            client: { existing: true, id: 'acme' },
            tenant: { id: 't1', displayName: 'T', ownerEmail: 'o@x.test' },
            hive: { id: 'h1', displayName: 'H', cluster: { backend: 'local', mode: 'provision' }, registry: { mode: 'provision' } },
            ...(tags === undefined ? {} : { tags }),
            ...(target === false ? {} : { parentTarget: target, parentTargetCredential: Samples.Credential() }),
        }
    }

    public static SeedBody(extra: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { email: 'op@e2e.test', principalId: 'op1', displayName: 'Op', group: '/tenant-admins/t1', password: 'a-long-enough-password', tenantId: 't1', parentTarget: Samples.Target(), parentTargetCredential: Samples.Credential(), ...extra }
    }

    public static TeardownBody(extra: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { group: '/tenant-admins/t1', principals: ['op1'], tenantId: 't1', parentTarget: Samples.Target(), parentTargetCredential: Samples.Credential(), ...extra }
    }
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

describe('per-call parent target on provision.run and org-operators.seed/.teardown', () =>
{
    let host: ControlPlaneHost
    let directory: PlatformDirectory
    let parent: string
    let configured: RecordingParent
    let supplied: RecordingParent
    let built: ParentTarget[]
    let credentials: Credentials

    async function Start(options: { withTargets: boolean; withConfigured: boolean }): Promise<void>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-parent-target-'))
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
        await directory.RecordClient({ id: 'other', displayName: 'Other' })
        const deployments = await RolloutFixture.Create(parent, directory, new HiveOrchestratorFactory())
        const sessions = await HostSessions.With(Operator.Token, Operator.Principal())
        configured = new RecordingParent(Samples.ConfiguredIssuer)
        supplied = new RecordingParent(Samples.ThrowawayIssuer)
        built = []
        credentials = new Credentials()
        const targets = new ParentIdpTargets(new ParentTargetPolicy([Samples.ProductionAdmin, Samples.ProductionIssuer]), target =>
        {
            built.push(target)
            return supplied
        })
        host = new ControlPlaneHost({
            Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: root, Operator: new Operator(), Sessions: sessions.Sessions,
            Directory: directory, Entitlements: TestEntitlements.Gate(directory, new TestEntitlements()), Deployments: deployments,
            Provisioning: new FakeProvisioning(directory).AsService(), Observations: RolloutFixture.Observations(parent),
            ...(options.withConfigured ? { ParentIdp: configured } : {}),
            ...(options.withTargets ? { ParentTargets: targets } : {}),
            Credentials: credentials,
        })
        await host.Listen(0, '127.0.0.1')
    }

    afterEach(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    describe('provision.run', () =>
    {
        beforeEach(async () => { await Start({ withTargets: true, withConfigured: true }) })

        it('provisions a temporary+teardown tenant against the supplied parent, never the configured one', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(['temporary', 'teardown']))
            assert.equal(r.status, 201, r.body)
            assert.deepEqual(supplied.calls, ['ensure-org-realm:acme', 'register:acme:t1:h1'])
            assert.deepEqual(configured.calls, [], 'the configured (production) parent is untouched')
            assert.equal(built.length, 1)
            assert.equal(built[0]?.AdminToken, Samples.Token)
            assert.equal(built[0]?.PublicIssuerBase, Samples.ThrowawayIssuer)
            const tenant = directory.GetTenant('t1')
            assert.equal(tenant?.parentIssuer, Samples.ThrowawayIssuer + '/realms/org-acme', 'the recorded link names the supplied parent')
            assert.ok(credentials.entries.has(ProvisioningOrchestrator.BrokerSecretRefOf('t1')), 'the broker secret is sealed')
            assert.deepEqual(tenant?.tags, ['temporary', 'teardown'])
            assert.ok(!r.body.includes(Samples.Token), 'the admin token is never echoed')
            assert.ok(!r.body.includes('minted-secret'), 'the broker secret is never echoed')
        })

        it('refuses (403, nothing created) for a tenant untagged, teardown-only, or production — a per-call parent target is churn (needs temporary)', async () =>
        {
            for (const tags of [undefined, ['teardown'], ['production']])
            {
                const r = await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(tags))
                assert.equal(r.status, 403, JSON.stringify(tags) + ' ' + r.body)
                assert.equal(directory.GetTenant('t1'), undefined, 'no tenant is created')
                assert.equal(directory.GetHive('h1'), undefined, 'no hive is created')
            }
            // A contradictory production + test tag set is refused outright as an invalid tags field.
            assert.equal((await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(['temporary', 'production']))).status, 400)
            assert.equal(directory.GetTenant('t1'), undefined)
            assert.deepEqual(supplied.calls, [])
            assert.deepEqual(built, [], 'no provisioner is built for a refused target')
        })

        it('permits a per-call parent target for a temporary-only tenant (churn), provisioning against the supplied parent', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(['temporary']))
            assert.equal(r.status, 201, r.body)
            assert.deepEqual(directory.GetTenant('t1')?.tags, ['temporary'])
            assert.equal(built.length, 1, 'the supplied parent is built')
            assert.deepEqual(configured.calls, [], 'the configured (production) parent is untouched')
        })

        it('refuses (400) a target on an existing tenant: the override only ever provisions a new throwaway tenant', async () =>
        {
            await directory.CreateTenant({ id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test', tags: Samples.TestTags })
            const body = Samples.ProvisionBody(['temporary', 'teardown'])
            body.tenant = { existing: true, id: 't1' }
            const r = await Harness.Send(host, 'POST', '/api/provision', body)
            assert.equal(r.status, 400, r.body)
            assert.deepEqual(supplied.calls, [])
        })

        it('refuses (403) a target on the production parent, by admin URL or issuer base, in any port or case', async () =>
        {
            const production = [
                Samples.Target({ adminUrl: Samples.ProductionAdmin }),
                Samples.Target({ adminUrl: 'https://100.64.0.2:1/x' }),
                Samples.Target({ publicIssuerBase: Samples.ProductionIssuer }),
                Samples.Target({ publicIssuerBase: 'https://LOGIN.pragmatic-tech.ai:8443/' }),
            ]
            for (const target of production)
            {
                const r = await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(['temporary', 'teardown'], target))
                assert.equal(r.status, 403, JSON.stringify(target) + ' ' + r.body)
                assert.equal(directory.GetTenant('t1'), undefined)
            }
            assert.deepEqual(built, [])
            assert.deepEqual(configured.calls, [])
        })

        it('refuses (400) a malformed target or a target without its credential', async () =>
        {
            for (const target of [Samples.Target({ adminUrl: 'http://parent.e2e.test' }), Samples.Target({ adminUrl: 'https://u:p@parent.e2e.test' }), Samples.Target({ publicIssuerBase: undefined })])
            {
                const r = await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(['temporary', 'teardown'], target))
                assert.equal(r.status, 400, JSON.stringify(target))
            }
            const noCredential = Samples.ProvisionBody(['temporary', 'teardown'])
            delete noCredential.parentTargetCredential
            assert.equal((await Harness.Send(host, 'POST', '/api/provision', noCredential)).status, 400)
            const noTarget = Samples.ProvisionBody(['temporary', 'teardown'])
            delete noTarget.parentTarget
            assert.equal((await Harness.Send(host, 'POST', '/api/provision', noTarget)).status, 400)
            assert.equal(directory.GetTenant('t1'), undefined)
        })

        it('a provision with no target still uses the configured seam, exactly as before', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(['temporary', 'teardown'], false))
            assert.equal(r.status, 201, r.body)
            assert.deepEqual(configured.calls, ['ensure-org-realm:acme', 'register:acme:t1:h1'])
            assert.deepEqual(supplied.calls, [])
        })
    })

    describe('provision.run without the targets seam', () =>
    {
        beforeEach(async () => { await Start({ withTargets: false, withConfigured: true }) })

        it('answers 409 to a request carrying a target, creating nothing', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(['temporary', 'teardown']))
            assert.equal(r.status, 409, r.body)
            assert.equal(directory.GetTenant('t1'), undefined)
            assert.deepEqual(configured.calls, [])
        })
    })

    describe('provision.run with the global seam off', () =>
    {
        beforeEach(async () => { await Start({ withTargets: true, withConfigured: false }) })

        it('still provisions against the supplied parent (the override does not need the control plane parent configured)', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(['temporary', 'teardown']))
            assert.equal(r.status, 201, r.body)
            assert.deepEqual(supplied.calls, ['ensure-org-realm:acme', 'register:acme:t1:h1'])
        })

        it('a provision with no target links nothing (seam off), as before', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/provision', Samples.ProvisionBody(['temporary', 'teardown'], false))
            assert.equal(r.status, 201, r.body)
            assert.deepEqual(supplied.calls, [])
            assert.equal(directory.GetTenant('t1')?.parentIssuer, undefined)
        })
    })

    describe('org-operators seed and teardown', () =>
    {
        beforeEach(async () =>
        {
            await Start({ withTargets: true, withConfigured: true })
            await directory.CreateTenant({ id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test', tags: Samples.TestTags })
        })

        it('seed acts on the supplied parent for a temporary+teardown tenant of the client, never the configured one', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/orgs/acme/operators', Samples.SeedBody())
            assert.equal(r.status, 201, r.body)
            assert.deepEqual(supplied.calls, ['ensure-group:acme:/tenant-admins/t1', 'seed:acme:op1', 'add:acme:op1:/tenant-admins/t1'])
            assert.deepEqual(configured.calls, [])
            assert.ok(!r.body.includes(Samples.Token))
        })

        it('teardown acts on the supplied parent likewise', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/orgs/acme/operators/teardown', Samples.TeardownBody())
            assert.equal(r.status, 200, r.body)
            assert.deepEqual(supplied.calls, ['disable:acme:op1:true', 'remove-group:acme:/tenant-admins/t1'])
            assert.deepEqual(configured.calls, [])
        })

        it('refuses (403) per capability — seed needs temporary, teardown needs teardown — or a tenant of another client', async () =>
        {
            await directory.CreateTenant({ id: 'prod', clientId: 'acme', displayName: 'P', ownerEmail: 'o@x.test' })
            await directory.CreateTenant({ id: 'temp-only', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test', tags: [ObjectTag.Temporary] })
            await directory.CreateTenant({ id: 'tear-only', clientId: 'acme', displayName: 'D', ownerEmail: 'o@x.test', tags: [ObjectTag.Teardown] })
            await directory.CreateTenant({ id: 'foreign', clientId: 'other', displayName: 'F', ownerEmail: 'o@x.test', tags: Samples.TestTags })
            // Seed is churn: refused without temporary (teardown-only, production), and for a tenant of another client.
            for (const tenantId of ['prod', 'tear-only', 'foreign'])
            {
                assert.equal((await Harness.Send(host, 'POST', '/api/orgs/acme/operators', Samples.SeedBody({ tenantId }))).status, 403, 'seed ' + tenantId)
            }
            // Teardown is a delete: refused without teardown (temporary-only, production), and for a tenant of another client.
            for (const tenantId of ['prod', 'temp-only', 'foreign'])
            {
                assert.equal((await Harness.Send(host, 'POST', '/api/orgs/acme/operators/teardown', Samples.TeardownBody({ tenantId }))).status, 403, 'teardown ' + tenantId)
            }
            assert.deepEqual(supplied.calls, [])
            assert.deepEqual(built, [])
        })

        it('refuses a missing tenantId (400) and an unknown tenant (404) with a target', async () =>
        {
            const noTenant = Samples.SeedBody()
            delete noTenant.tenantId
            assert.equal((await Harness.Send(host, 'POST', '/api/orgs/acme/operators', noTenant)).status, 400)
            assert.equal((await Harness.Send(host, 'POST', '/api/orgs/acme/operators', Samples.SeedBody({ tenantId: 'ghost' }))).status, 404)
            assert.deepEqual(supplied.calls, [])
        })

        it('refuses (403) the production parent for seed and teardown', async () =>
        {
            const target = Samples.Target({ publicIssuerBase: Samples.ProductionIssuer })
            assert.equal((await Harness.Send(host, 'POST', '/api/orgs/acme/operators', Samples.SeedBody({ parentTarget: target }))).status, 403)
            assert.equal((await Harness.Send(host, 'POST', '/api/orgs/acme/operators/teardown', Samples.TeardownBody({ parentTarget: target }))).status, 403)
            assert.deepEqual(supplied.calls, [])
            assert.deepEqual(built, [])
        })

        it('without a target they use the configured parent, ignoring any tenantId', async () =>
        {
            const body = Samples.SeedBody()
            delete body.parentTarget
            delete body.parentTargetCredential
            const r = await Harness.Send(host, 'POST', '/api/orgs/acme/operators', body)
            assert.equal(r.status, 201, r.body)
            assert.deepEqual(configured.calls, ['ensure-group:acme:/tenant-admins/t1', 'seed:acme:op1', 'add:acme:op1:/tenant-admins/t1'])
            assert.deepEqual(supplied.calls, [])
        })
    })

    describe('org-operators with the seam off', () =>
    {
        beforeEach(async () =>
        {
            await Start({ withTargets: true, withConfigured: false })
            await directory.CreateTenant({ id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test', tags: Samples.TestTags })
        })

        it('answers 409 without a target, and works with one', async () =>
        {
            const plain = Samples.SeedBody()
            delete plain.parentTarget
            delete plain.parentTargetCredential
            assert.equal((await Harness.Send(host, 'POST', '/api/orgs/acme/operators', plain)).status, 409)
            assert.equal((await Harness.Send(host, 'POST', '/api/orgs/acme/operators', Samples.SeedBody())).status, 201)
        })
    })
})
