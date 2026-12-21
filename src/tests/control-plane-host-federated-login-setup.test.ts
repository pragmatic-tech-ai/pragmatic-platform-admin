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
import { HiveOrchestratorFactory, type IEnvironmentService, type IGraphService, type ISealedSecrets, type IdpAdminClientRegistration } from '../tenant-plane/index.js'
import { ParentTargetPolicy, type ParentTarget } from '../parent-idp-target.js'
import { TenantRealmTargets, type ITenantRealmClient } from '../tenant-realm-target.js'
import type { ParentOperatorSeed } from '../parent-idp-provisioner.js'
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

/** A recording parent IdP seam: records the group-less seed, the disable (teardown) and the broker deregister. */
class RecordingParent extends FakeParentIdpBase
{
    public readonly calls: string[] = []
    public async SeedOperator(clientId: string, account: ParentOperatorSeed): Promise<void> { this.calls.push('seed:' + clientId + ':' + account.principalId + ':' + account.email + ':' + account.password) }
    public async AddOperatorToGroup(clientId: string, principalId: string, group: string): Promise<void> { this.calls.push('add:' + clientId + ':' + principalId + ':' + group) }
    public async SetOperatorDisabled(clientId: string, principalId: string, disabled: boolean): Promise<void> { this.calls.push('disable:' + clientId + ':' + principalId + ':' + disabled) }
    public async Deregister(clientId: string, tenantId: string): Promise<void> { this.calls.push('deregister-broker:' + clientId + ':' + tenantId) }
}

/** A recording tenant-realm admin client (the per-call tenant IdP target resolves to this in tests). */
class RecordingRealmClient implements ITenantRealmClient
{
    public readonly calls: string[] = []
    public async RegisterClient(realmId: string, client: IdpAdminClientRegistration): Promise<void>
    {
        this.calls.push('register:' + realmId + ':' + client.clientId + ':' + client.redirectUris.join(',') + ':secret[' + client.secret.length + ']')
    }
    public async DeregisterClient(realmId: string, clientId: string): Promise<void> { this.calls.push('deregister:' + realmId + ':' + clientId) }
}

class Samples
{
    public static readonly Pem = '-----BEGIN CERTIFICATE-----\nMIIBdummy\n-----END CERTIFICATE-----\n'
    public static readonly Token = 'tenant-realm-admin-token-xyz'
    public static readonly TenantIdpIssuer = 'https://t1-abc-idp.hives.test'
    public static readonly ProductionAdmin = 'https://100.64.0.2:9443'
    public static readonly ProductionIssuer = 'https://login.pragmatic-tech.ai'
    public static readonly TestTags = [ObjectTag.Temporary, ObjectTag.Teardown]

    public static Target(over: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { adminUrl: 'https://t1-abc-idp.hives.test/_admin', publicIssuerBase: Samples.TenantIdpIssuer, ...over }
    }

    public static Credential(): Record<string, unknown>
    {
        return { adminToken: Samples.Token, ca: Samples.Pem }
    }

    public static RegisterBody(over: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { clientId: 'e2e-login-t1', redirectUris: ['https://e2e.local/callback'], idpTarget: Samples.Target(), idpTargetCredential: Samples.Credential(), ...over }
    }

    public static SeedBody(over: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { email: 'checkb@t1.e2e.test', displayName: 'Check B', ...over }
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

describe('federated-login test-setup actions (login client, group-less principal, broker teardown)', () =>
{
    let host: ControlPlaneHost
    let directory: PlatformDirectory
    let root: string
    let parentIdp: RecordingParent
    let realmClient: RecordingRealmClient
    let built: ParentTarget[]

    async function Start(options: { withRealms: boolean; withParent: boolean }): Promise<void>
    {
        root = mkdtempSync(join(tmpdir(), 'cp-fed-setup-'))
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
        await directory.RecordClient({ id: 'other', displayName: 'Other' })
        const deployments = await RolloutFixture.Create(root, directory, new HiveOrchestratorFactory())
        const sessions = await HostSessions.With(Operator.Token, Operator.Principal())
        parentIdp = new RecordingParent()
        realmClient = new RecordingRealmClient()
        built = []
        const realms = new TenantRealmTargets(new ParentTargetPolicy([Samples.ProductionAdmin, Samples.ProductionIssuer]), target =>
        {
            built.push(target)
            return realmClient
        })
        host = new ControlPlaneHost({
            Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: staticDir, Operator: new Operator(), Sessions: sessions.Sessions,
            Directory: directory, Entitlements: TestEntitlements.Gate(directory, new TestEntitlements()), Deployments: deployments,
            Provisioning: new FakeProvisioning(directory).AsService(), Observations: RolloutFixture.Observations(root),
            ...(options.withParent ? { ParentIdp: parentIdp } : {}),
            ...(options.withRealms ? { TenantRealms: realms } : {}),
            Credentials: new Credentials(),
        })
        await host.Listen(0, '127.0.0.1')
    }

    afterEach(async () =>
    {
        await host.Close()
        rmSync(root, { recursive: true, force: true })
    })

    describe('with both seams on, and a temporary+teardown tenant', () =>
    {
        beforeEach(async () =>
        {
            await Start({ withRealms: true, withParent: true })
            await directory.CreateTenant({ id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test', tags: Samples.TestTags })
        })

        it('registers a login client in the tenant realm, minting and revealing the secret once, never echoing the target credential', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody())
            assert.equal(r.status, 201, r.body)
            assert.equal(realmClient.calls.length, 1)
            assert.ok(realmClient.calls[0]?.startsWith('register:t1:e2e-login-t1:https://e2e.local/callback:secret['), realmClient.calls[0])
            const parsed = JSON.parse(r.body) as { clientId: string; secret: string; redirectUris: string[] }
            assert.equal(parsed.clientId, 'e2e-login-t1')
            assert.ok(parsed.secret.length >= 32, 'a secret is minted and revealed once')
            assert.ok(!r.body.includes(Samples.Token), 'the admin token is never echoed')
            assert.ok(!r.body.includes(Samples.Pem.slice(0, 20)), 'the CA is never echoed')
        })

        it('deregisters a login client', async () =>
        {
            const r = await Harness.Send(host, 'DELETE', '/api/tenants/t1/realm/login-clients/e2e-login-t1', { idpTarget: Samples.Target(), idpTargetCredential: Samples.Credential() })
            assert.equal(r.status, 200, r.body)
            assert.deepEqual(realmClient.calls, ['deregister:t1:e2e-login-t1'])
        })

        it('refuses a bad client id (broker-*, _*, bad charset) or bad redirect URIs (400)', async () =>
        {
            for (const clientId of ['broker-x', '_x', 'has space', ''])
            {
                assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody({ clientId }))).status, 400, clientId)
            }
            for (const redirectUris of [[], ['ftp://x'], ['http://evil.test/cb'], 'not-an-array', ['https://ok.test/#frag']])
            {
                assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody({ redirectUris }))).status, 400, JSON.stringify(redirectUris))
            }
            // A loopback http redirect is accepted.
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody({ redirectUris: ['http://127.0.0.1:8080/cb'] }))).status, 201)
            assert.deepEqual(parentIdp.calls, [])
        })

        it('refuses a malformed target or a production-parent target (400 / 403)', async () =>
        {
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody({ idpTarget: Samples.Target({ adminUrl: 'http://t1-abc-idp.hives.test' }) }))).status, 400)
            const noCred = Samples.RegisterBody()
            delete noCred.idpTargetCredential
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', noCred)).status, 400)
            for (const over of [{ adminUrl: Samples.ProductionAdmin }, { publicIssuerBase: Samples.ProductionIssuer }, { publicIssuerBase: 'https://LOGIN.pragmatic-tech.ai:8443/' }])
            {
                assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody({ idpTarget: Samples.Target(over) }))).status, 403, JSON.stringify(over))
            }
            assert.deepEqual(realmClient.calls, [])
        })

        it('seeds a GROUP-LESS federated principal with a MINTED id, revealing its password, never adding it to any group', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/org-principal', Samples.SeedBody())
            assert.equal(r.status, 201, r.body)
            assert.equal(parentIdp.calls.length, 1)
            assert.ok(parentIdp.calls[0]?.startsWith('seed:acme:t1-e2e-'), parentIdp.calls[0])
            assert.ok(parentIdp.calls[0]?.includes(':checkb@t1.e2e.test:'), parentIdp.calls[0])
            assert.ok(!parentIdp.calls.some(c => c.startsWith('add:')), 'the principal is added to NO group')
            const parsed = JSON.parse(r.body) as { principalId: string; password: string; clientId: string; email: string }
            assert.equal(parsed.clientId, 'acme')
            assert.ok(parsed.principalId.startsWith('t1-e2e-'), 'the id is minted, not caller-supplied')
            assert.equal(parsed.email, 'checkb@t1.e2e.test')
            assert.ok(parsed.password.length >= 12)
            // The minted id is recorded on the tenant ledger (so teardown can find it).
            assert.ok(directory.GetTenant('t1')?.testPrincipals?.includes(parsed.principalId))
        })

        it('with operator:true also adds the minted principal to THIS tenant\'s OWN per-tenant group (server-derived, never caller-supplied)', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/org-principal', Samples.SeedBody({ operator: true, group: '/tenant-admins/pragmatic-001' }))
            assert.equal(r.status, 201, r.body)
            const parsed = JSON.parse(r.body) as { principalId: string; group: string }
            // The group is PerTenantGroupOf(t1) — /tenant-admins/t1 — regardless of any caller-supplied 'group' (ignored),
            // so an autonomous operator seed can never reach another tenant's (e.g. staff's) admin group.
            assert.equal(parsed.group, '/tenant-admins/t1')
            assert.ok(parsed.principalId.startsWith('t1-e2e-'))
            assert.ok(parentIdp.calls.includes('add:acme:' + parsed.principalId + ':/tenant-admins/t1'), parentIdp.calls.join(','))
            assert.ok(!parentIdp.calls.some(c => c.includes('/tenant-admins/pragmatic-001')), 'a caller group is never honoured')
            assert.ok(directory.GetTenant('t1')?.testPrincipals?.includes(parsed.principalId))
        })

        it('ignores any caller-supplied principalId (always minted) and accepts a caller-supplied password', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/org-principal', Samples.SeedBody({ principalId: 'pragmatic-001-owner', password: 'a-long-enough-password' }))
            assert.equal(r.status, 201, r.body)
            const parsed = JSON.parse(r.body) as { principalId: string }
            assert.ok(parsed.principalId.startsWith('t1-e2e-'), 'a caller principalId is ignored; the control plane mints it')
            assert.notEqual(parsed.principalId, 'pragmatic-001-owner')
        })

        it('tears down ONLY a control-plane-minted principal, refusing any id this tenant did not mint (404) — the staff-safety invariant', async () =>
        {
            const seed = await Harness.Send(host, 'POST', '/api/tenants/t1/org-principal', Samples.SeedBody())
            const principalId = (JSON.parse(seed.body) as { principalId: string }).principalId
            // A staff principal id that merely shares the tenant-id prefix is NOT on the ledger → 404, never disabled.
            assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1/org-principal/t1-admin')).status, 404)
            assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1/org-principal/t1.doe')).status, 404)
            assert.ok(!parentIdp.calls.some(c => c.startsWith('disable:')), 'nothing is disabled for a non-minted id')
            // The minted id tears down.
            const r = await Harness.Send(host, 'DELETE', '/api/tenants/t1/org-principal/' + encodeURIComponent(principalId))
            assert.equal(r.status, 200, r.body)
            assert.ok(parentIdp.calls.includes('disable:acme:' + principalId + ':true'), parentIdp.calls.join(','))
            assert.ok(!(directory.GetTenant('t1')?.testPrincipals ?? []).includes(principalId), 'the id is removed from the ledger')
            // Tearing down the same id again is now a 404 (removed from the ledger).
            assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1/org-principal/' + encodeURIComponent(principalId))).status, 404)
        })

        it('deregisters the tenant broker client at the org parent', async () =>
        {
            const r = await Harness.Send(host, 'DELETE', '/api/tenants/t1/broker-client')
            assert.equal(r.status, 200, r.body)
            assert.deepEqual(parentIdp.calls, ['deregister-broker:acme:t1'])
        })
    })

    describe('refuses a tenant that is not disposable, or unknown', () =>
    {
        beforeEach(async () =>
        {
            await Start({ withRealms: true, withParent: true })
            await directory.CreateTenant({ id: 'prod', clientId: 'acme', displayName: 'P', ownerEmail: 'o@x.test' })
            await directory.CreateTenant({ id: 'half', clientId: 'acme', displayName: 'H', ownerEmail: 'o@x.test', tags: [ObjectTag.Temporary] })
        })

        it('register / seed / teardown / broker all 403 a non-temporary+teardown tenant and 404 an unknown one', async () =>
        {
            for (const id of ['prod', 'half'])
            {
                assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${id}/realm/login-clients`, Samples.RegisterBody())).status, 403, 'register ' + id)
                assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${id}/org-principal`, Samples.SeedBody())).status, 403, 'seed ' + id)
                assert.equal((await Harness.Send(host, 'DELETE', `/api/tenants/${id}/org-principal/${id}-e2e-x`)).status, 403, 'teardown ' + id)
                assert.equal((await Harness.Send(host, 'DELETE', `/api/tenants/${id}/broker-client`)).status, 403, 'broker ' + id)
            }
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/ghost/org-principal', Samples.SeedBody())).status, 404)
            assert.deepEqual(parentIdp.calls, [])
            assert.deepEqual(realmClient.calls, [])
        })
    })

    describe('with the seams off', () =>
    {
        beforeEach(async () =>
        {
            await Start({ withRealms: false, withParent: false })
            await directory.CreateTenant({ id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test', tags: Samples.TestTags })
        })

        it('login-client register answers 409 (no tenant-realm seam) and the org-parent actions answer 409 (no parent seam)', async () =>
        {
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody())).status, 409)
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/org-principal', Samples.SeedBody())).status, 409)
            assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1/org-principal/t1-checkb')).status, 409)
            assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1/broker-client')).status, 409)
        })
    })
})
