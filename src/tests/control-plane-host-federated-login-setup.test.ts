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
import { HiveOrchestratorFactory, IdpAdminError, IdpAdminTransportError, IdpRoleMemberKind, type IEnvironmentService, type IGraphService, type ISealedSecrets, type IdpAdminClientRegistration, type IdpServiceAccountRegistration, type IdpRoleMapping } from '../tenant-plane/index.js'
import { ParentTargetPolicy, ParentTarget } from '../parent-idp-target.js'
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
    public failWith?: Error
    public async RegisterClient(realmId: string, client: IdpAdminClientRegistration): Promise<void>
    {
        if (this.failWith !== undefined)
        {
            throw this.failWith
        }
        this.calls.push('register:' + realmId + ':' + client.clientId + ':' + client.redirectUris.join(',') + ':secret[' + client.secret.length + ']')
    }
    public async DeregisterClient(realmId: string, clientId: string): Promise<void> { this.calls.push('deregister:' + realmId + ':' + clientId) }
    public async ResetPassword(realmId: string, principalId: string, password: string): Promise<void> { this.calls.push('reset:' + realmId + ':' + principalId + ':pw[' + password.length + ']') }
    public async RegisterServiceAccount(realmId: string, account: IdpServiceAccountRegistration): Promise<void>
    {
        if (this.failWith !== undefined)
        {
            throw this.failWith
        }
        this.calls.push('register-sa:' + realmId + ':' + account.clientId + ':jwk[' + Object.keys(account.jwk).sort().join(',') + ']')
    }
    public async AddRoleMapping(realmId: string, mapping: IdpRoleMapping): Promise<void>
    {
        this.calls.push('grant:' + realmId + ':' + mapping.role + ':' + mapping.member.kind + ':' + (mapping.member.source ?? '') + ':' + mapping.member.value)
    }
}

class Samples
{
    // A real self-signed root (CN=Test Root CA): the shape the pinned CA must be — Node's TLS can anchor it.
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
    // A leaf signed by that root (issuer ≠ subject), standing in for a served chain with no self-signed anchor.
    public static readonly LeafPem = `-----BEGIN CERTIFICATE-----
MIICtTCCAZ0CFBymizWtCiRt2uN0tNUveUSC+APIMA0GCSqGSIb3DQEBCwUAMBcx
FTATBgNVBAMMDFRlc3QgUm9vdCBDQTAeFw0yNjEyMjIxMDA2MDRaFw0zNjEyMTkx
MDA2MDRaMBcxFTATBgNVBAMMDGxlYWYuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEB
BQADggEPADCCAQoCggEBAJoZEvhDgrT/ew3gEuY6wz3ElVRD/sHGZSTGopIgOfrr
wqJKzXmBPAw805vwfpIrO3Ct1qG+PehM5rF5kwu/mR6tgmBcp8dpPBJJv3BNrbj6
yFwunDt/lCmkAA0nkd2CJB7JxBAusjqNnmOyuz09r+dm+KcxBEpPY+FLLRA/sDpK
fXBOp6NJkOdVGMk0jyjj5994CY14dj65/yBF0BPSdtiLKT4toWCaMVf0pCeftW8p
0W/0bNnJBT5+lGt530SH5xExqQgEKYZ/p+x5SnWRp0Kr6HjhLNBj4VZVDsqPjM3A
IWRlC9idzVjEZhxpRFts2S4IQjwVgUBlnBW5yVRUZS0CAwEAATANBgkqhkiG9w0B
AQsFAAOCAQEALi52gdb5K8zX08Kl1a+wEknoZHot7Iza26upI03hBW3KrxMd4TeJ
1ubkHpLhAlXJDlgXRz5tj93oRXJkMuLj27pzF8/rhVCv2/Vclb18XF3llVD5/b+x
Yijvs+329QE8+4pLjcPY4f0Uy6WWBhcUyM+TynXdkCpdrCLdkURNE3Ccn9pGM5+i
VECt01JZj+S2EryXjBtj0ycf3mb7hw1/mfjlrG7OutHIxg1GO9BGI+vsg+k7Unwx
ABZjuHQ++NSc/ZvrNh1/zTdgwYSdIGjMsbS3l73Xe+fgfZj780jJfIw16AJmEqRV
yS1NJpOnhjdrbaH4OR+2gpDekSE82Cyj7w==
-----END CERTIFICATE-----
`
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

    // A public JWK (shape only — the tenant IdP validates the real ES256/P-256 key) and the runner's admin grant.
    public static readonly Jwk = { kty: 'EC', crv: 'P-256', alg: 'ES256', kid: 'runner-1', x: 'abc', y: 'def' }

    public static ServiceAccountBody(over: Record<string, unknown> = {}): Record<string, unknown>
    {
        return {
            clientId: 'e2e-runner-t1',
            jwk: Samples.Jwk,
            roleMappings: [{ role: 'admin', member: { kind: IdpRoleMemberKind.Account, value: 'service:e2e-runner-t1' } }],
            idpTarget: Samples.Target(), idpTargetCredential: Samples.Credential(), ...over,
        }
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

        it('mints the runner service account (register + grant its realm roles), minting no secret, never echoing the target credential', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/service-accounts', Samples.ServiceAccountBody())
            assert.equal(r.status, 201, r.body)
            assert.deepEqual(realmClient.calls, ['register-sa:t1:e2e-runner-t1:jwk[alg,crv,kid,kty,x,y]', 'grant:t1:admin:account::service:e2e-runner-t1'])
            const parsed = JSON.parse(r.body) as { tenantId: string; clientId: string; roles: string[]; secret?: string }
            assert.equal(parsed.clientId, 'e2e-runner-t1')
            assert.deepEqual(parsed.roles, ['admin'])
            assert.equal(parsed.secret, undefined, 'no secret is minted — the runner holds its own private key')
            assert.ok(!r.body.includes(Samples.Token), 'the admin token is never echoed')
            assert.ok(!r.body.includes(Samples.Pem.slice(0, 20)), 'the CA is never echoed')
        })

        it('mints a runner service account with NO grant (empty / absent roleMappings), registering only', async () =>
        {
            const absent = Samples.ServiceAccountBody()
            delete absent.roleMappings
            for (const body of [Samples.ServiceAccountBody({ roleMappings: [] }), absent])
            {
                realmClient.calls.length = 0
                const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/service-accounts', body)
                assert.equal(r.status, 201, r.body)
                assert.deepEqual(realmClient.calls, ['register-sa:t1:e2e-runner-t1:jwk[alg,crv,kid,kty,x,y]'])
            }
        })

        it('refuses a bad service-account client id, jwk, or roleMappings (400), registering nothing', async () =>
        {
            for (const clientId of ['Runner', 'broker-x', '_x', 'ab', 'has space', '', 'UPPER'])
            {
                assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/service-accounts', Samples.ServiceAccountBody({ clientId }))).status, 400, 'clientId ' + clientId)
            }
            for (const jwk of [undefined, null, 'not-an-object', 42, ['arr']])
            {
                assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/service-accounts', Samples.ServiceAccountBody({ jwk }))).status, 400, 'jwk ' + JSON.stringify(jwk))
            }
            for (const roleMappings of [
                'not-an-array',
                [{ role: 'admin' }],
                [{ member: { kind: IdpRoleMemberKind.Account, value: 'x' } }],
                [{ role: 'admin', member: { kind: 'bogus', value: 'x' } }],
                [{ role: 'admin', member: { kind: IdpRoleMemberKind.SourceGroup, value: 'x' } }],
                [{ role: '', member: { kind: IdpRoleMemberKind.Account, value: 'x' } }],
                Array.from({ length: 17 }, () => ({ role: 'admin', member: { kind: IdpRoleMemberKind.Account, value: 'x' } })),
            ])
            {
                assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/service-accounts', Samples.ServiceAccountBody({ roleMappings }))).status, 400, 'roleMappings ' + JSON.stringify(roleMappings))
            }
            assert.deepEqual(realmClient.calls, [])
        })

        it('maps an upstream conflict to 409 and carries the upstream status and code when the tenant IdP rejects the service-account register', async () =>
        {
            realmClient.failWith = new IdpAdminError(409, 'client_exists')
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/service-accounts', Samples.ServiceAccountBody())
            assert.equal(r.status, 409, r.body)
            const parsed = JSON.parse(r.body) as { upstreamStatus: number; upstreamCode: string }
            assert.equal(parsed.upstreamStatus, 409)
            assert.equal(parsed.upstreamCode, 'client_exists')
        })

        it('service-account mint refuses a production-parent target (403), registering nothing', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/service-accounts', Samples.ServiceAccountBody({ idpTarget: Samples.Target({ adminUrl: Samples.ProductionAdmin }) }))
            assert.equal(r.status, 403, r.body)
            assert.deepEqual(realmClient.calls, [])
        })

        it('accepts a federated source-group grant (source required for a federated kind)', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/service-accounts', Samples.ServiceAccountBody({
                clientId: 'e2e-runner-t1',
                roleMappings: [{ role: 'admin', member: { kind: IdpRoleMemberKind.SourceGroup, source: 'parent', value: '/e2e-operators' } }],
            }))
            assert.equal(r.status, 201, r.body)
            assert.ok(realmClient.calls.includes('grant:t1:admin:source-group:parent:/e2e-operators'), realmClient.calls.join(','))
        })

        it('rejects a login-client register whose pinned CA is a served chain with no self-signed root (clear 400, never reaches the IdP)', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients',
                Samples.RegisterBody({ idpTargetCredential: { adminToken: Samples.Token, ca: Samples.LeafPem } }))
            assert.equal(r.status, 400, r.body)
            assert.ok(r.body.includes('self-signed public root'), r.body)
            assert.deepEqual(realmClient.calls, [])
        })

        it('surfaces the real upstream status and code when the tenant IdP rejects the register (not a bare 502)', async () =>
        {
            realmClient.failWith = new IdpAdminError(401, 'invalid_token')
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody())
            assert.equal(r.status, 502, r.body)
            const parsed = JSON.parse(r.body) as { upstreamStatus: number; upstreamCode: string }
            assert.equal(parsed.upstreamStatus, 401)
            assert.equal(parsed.upstreamCode, 'invalid_token')
        })

        it('surfaces the transport code when the handshake to the tenant IdP fails (e.g. a mis-supplied CA)', async () =>
        {
            realmClient.failWith = new IdpAdminTransportError('UNABLE_TO_GET_ISSUER_CERT')
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody())
            assert.equal(r.status, 502, r.body)
            assert.equal((JSON.parse(r.body) as { transportCode: string }).transportCode, 'UNABLE_TO_GET_ISSUER_CERT')
        })

        it('maps an upstream not-found to 404 (the realm/account/client the caller referenced is absent)', async () =>
        {
            realmClient.failWith = new IdpAdminError(404, 'unknown_realm')
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody())
            assert.equal(r.status, 404, r.body)
            const parsed = JSON.parse(r.body) as { upstreamStatus: number; upstreamCode: string }
            assert.equal(parsed.upstreamStatus, 404)
            assert.equal(parsed.upstreamCode, 'unknown_realm')
        })

        it('maps an upstream conflict to 409 (a resource state the caller can act on)', async () =>
        {
            realmClient.failWith = new IdpAdminError(409, 'client_exists')
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody())
            assert.equal(r.status, 409, r.body)
            assert.equal((JSON.parse(r.body) as { upstreamCode: string }).upstreamCode, 'client_exists')
        })

        it('keeps a gateway-side upstream failure (401 admin token, 500) as 502, still carrying the real upstream status', async () =>
        {
            for (const upstream of [401, 403, 500, 400])
            {
                realmClient.failWith = new IdpAdminError(upstream, 'x')
                const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody())
                assert.equal(r.status, 502, 'upstream ' + upstream + ': ' + r.body)
                assert.equal((JSON.parse(r.body) as { upstreamStatus: number }).upstreamStatus, upstream)
            }
        })

        it('maps a transport timeout to 504 (the gateway waited and gave up), carrying the transport code', async () =>
        {
            realmClient.failWith = new IdpAdminTransportError('ETIMEDOUT')
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody())
            assert.equal(r.status, 504, r.body)
            assert.equal((JSON.parse(r.body) as { transportCode: string }).transportCode, 'ETIMEDOUT')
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

        it('resets the tenant realm Owner password, returning the real sign-in address, revealing a fresh password once, never echoing the target credential', async () =>
        {
            // The record's ownerEmail (`owner@t2.test`) is the pre-placement placeholder; the hosted realm actually seeds the
            // Owner at `owner@<console host>` of its sign-in host (publicIssuerBase `…/t1-abc-idp.hives.test`). The reset must
            // return THAT address — `owner@t1-abc.hives.test` — so an autonomous driver can sign the break-glass Owner in.
            await directory.CreateTenant({ id: 't2', clientId: 'acme', displayName: 'T2', ownerEmail: 'owner@t2.test', ownerPrincipalId: 'owner', tags: Samples.TestTags })
            const r = await Harness.Send(host, 'POST', '/api/tenants/t2/realm/owner-password', { idpTarget: Samples.Target(), idpTargetCredential: Samples.Credential() })
            assert.equal(r.status, 200, r.body)
            assert.equal(realmClient.calls.length, 1)
            assert.ok(realmClient.calls[0]?.startsWith('reset:t2:owner:pw['), realmClient.calls[0])
            const parsed = JSON.parse(r.body) as { tenantId: string; ownerEmail: string; ownerPassword: string }
            assert.equal(parsed.tenantId, 't2')
            assert.equal(parsed.ownerEmail, 'owner@t1-abc.hives.test')
            assert.ok(parsed.ownerPassword.length >= 24, 'a fresh owner password is minted and revealed once')
            assert.ok(!r.body.includes(Samples.Token), 'the admin token is never echoed')
            assert.ok(!r.body.includes(Samples.Pem.slice(0, 20)), 'the CA is never echoed')
        })

        it('federates a disposable tenant against the configured org parent, recording the link and returning it without the broker secret', async () =>
        {
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/federate')
            assert.equal(r.status, 200, r.body)
            const parsed = JSON.parse(r.body) as { tenantId: string; clientId: string; parentIssuer: string; parentRealm: string; brokerClientId: string; operatorGroups: string[]; alreadyFederated: boolean }
            assert.equal(parsed.tenantId, 't1')
            assert.equal(parsed.clientId, 'acme')
            assert.equal(parsed.parentRealm, 'org-acme')
            assert.equal(parsed.brokerClientId, 'broker-t1')
            assert.equal(parsed.alreadyFederated, false)
            assert.ok(parsed.parentIssuer.length > 0, 'the org parent issuer is returned')
            assert.ok(Array.isArray(parsed.operatorGroups) && parsed.operatorGroups.length > 0, 'the admin-mapped operator groups are returned')
            assert.ok(!r.body.includes('"secret"'), 'the broker secret never rides back on the response: ' + r.body)
            // The link is recorded on the tenant, so the serving hive's ParentLinkGrant carries it.
            assert.equal(directory.GetTenant('t1')?.brokerClientId, 'broker-t1')
            // Idempotent: a second federate keeps the link and reports it as already federated, re-registering nothing.
            const again = JSON.parse((await Harness.Send(host, 'POST', '/api/tenants/t1/federate')).body) as { alreadyFederated: boolean; brokerClientId: string }
            assert.equal(again.alreadyFederated, true)
            assert.equal(again.brokerClientId, 'broker-t1')
        })

        it('owner-password reset 409s a disposable tenant that records no Owner principal', async () =>
        {
            // The beforeEach tenant t1 was created with an ownerEmail but no ownerPrincipalId, so it records no Owner.
            const r = await Harness.Send(host, 'POST', '/api/tenants/t1/realm/owner-password', { idpTarget: Samples.Target(), idpTargetCredential: Samples.Credential() })
            assert.equal(r.status, 409, r.body)
            assert.deepEqual(realmClient.calls, [])
        })

        it('owner-password reset refuses a malformed target or a production-parent target (400 / 403), resetting nothing', async () =>
        {
            await directory.CreateTenant({ id: 't2', clientId: 'acme', displayName: 'T2', ownerEmail: 'owner@t2.test', ownerPrincipalId: 'owner', tags: Samples.TestTags })
            const noCred = { idpTarget: Samples.Target() }
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t2/realm/owner-password', noCred)).status, 400)
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t2/realm/owner-password', { idpTarget: Samples.Target({ adminUrl: Samples.ProductionAdmin }), idpTargetCredential: Samples.Credential() })).status, 403)
            assert.deepEqual(realmClient.calls, [])
        })
    })

    describe('refuses a tenant not disposable for the action, per capability, or unknown', () =>
    {
        // Disposable is per capability: a churn action (register / seed / reset owner password) needs `temporary`; a delete
        // action (teardown principal / deregister broker) needs `teardown`. Production (untagged here) is never disposable.
        beforeEach(async () =>
        {
            await Start({ withRealms: true, withParent: true })
            await directory.CreateTenant({ id: 'prod', clientId: 'acme', displayName: 'P', ownerEmail: 'o@x.test' })
            await directory.CreateTenant({ id: 'temp-only', clientId: 'acme', displayName: 'T', ownerEmail: 'o@x.test', tags: [ObjectTag.Temporary] })
            await directory.CreateTenant({ id: 'tear-only', clientId: 'acme', displayName: 'D', ownerEmail: 'o@x.test', tags: [ObjectTag.Teardown] })
        })

        it('churn actions 403 a tenant without temporary; delete actions 403 a tenant without teardown; 404 an unknown one', async () =>
        {
            // Churn needs temporary: refused for production and a teardown-only tenant.
            for (const id of ['prod', 'tear-only'])
            {
                assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${id}/realm/login-clients`, Samples.RegisterBody())).status, 403, 'register ' + id)
                assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${id}/realm/service-accounts`, Samples.ServiceAccountBody())).status, 403, 'mint ' + id)
                assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${id}/org-principal`, Samples.SeedBody())).status, 403, 'seed ' + id)
                assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${id}/realm/owner-password`, { idpTarget: Samples.Target(), idpTargetCredential: Samples.Credential() })).status, 403, 'reset ' + id)
                assert.equal((await Harness.Send(host, 'POST', `/api/tenants/${id}/federate`)).status, 403, 'federate ' + id)
            }
            // Delete needs teardown: refused for production and a temporary-only tenant.
            for (const id of ['prod', 'temp-only'])
            {
                assert.equal((await Harness.Send(host, 'DELETE', `/api/tenants/${id}/org-principal/${id}-e2e-x`)).status, 403, 'teardown ' + id)
                assert.equal((await Harness.Send(host, 'DELETE', `/api/tenants/${id}/broker-client`)).status, 403, 'broker ' + id)
            }
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/ghost/org-principal', Samples.SeedBody())).status, 404)
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/ghost/realm/owner-password', { idpTarget: Samples.Target(), idpTargetCredential: Samples.Credential() })).status, 404)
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
            // A tenant with an Owner recorded, so owner-password reset reaches (and is refused by) the missing tenant-realm seam.
            await directory.CreateTenant({ id: 't2', clientId: 'acme', displayName: 'T2', ownerEmail: 'owner@t2.test', ownerPrincipalId: 'owner', tags: Samples.TestTags })
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/login-clients', Samples.RegisterBody())).status, 409)
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/realm/service-accounts', Samples.ServiceAccountBody())).status, 409)
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t2/realm/owner-password', { idpTarget: Samples.Target(), idpTargetCredential: Samples.Credential() })).status, 409)
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/org-principal', Samples.SeedBody())).status, 409)
            assert.equal((await Harness.Send(host, 'POST', '/api/tenants/t1/federate')).status, 409)
            assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1/org-principal/t1-checkb')).status, 409)
            assert.equal((await Harness.Send(host, 'DELETE', '/api/tenants/t1/broker-client')).status, 409)
        })
    })
})
