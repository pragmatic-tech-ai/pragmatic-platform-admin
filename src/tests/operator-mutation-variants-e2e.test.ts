import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { AutomationGate, InMemoryApprovalRepository, InMemoryAutomationPolicyRepository } from '@pragmatic-tech-ai/pragmatic-app-host'
import { FakeOidcHttpClient, FakeOidcIdp } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc/testing'
import type { IEnvironmentService, IGraphService } from '../tenant-plane/index.js'
import { ControlPlaneHost } from '../control-plane-host.js'
import { OperatorRole, type IOperatorIdentity, type OperatorPrincipal, type OperatorSummary } from '../operator-identity.js'
import { OperatorRoleClaims, OperatorSessions } from '../operator-sessions.js'
import type { PlatformDirectory } from '../platform-directory.js'
import type { PlatformDeploymentRegistry } from '../platform-deployment-registry.js'
import type { TenantProvisioningService } from '../tenant-provisioning-service.js'
import type { HiveObservationRegistry } from '../hive-observation-record.js'
import { OperatorServiceBearer, OperatorServiceBearerSettings } from '../operator-service-bearer.js'

interface Reply
{
    status: number
    body: string
}

/** The one break-glass operator the human path signs in as; every mutation is a no-op (the unknown-mutation path 404s first). */
class StubOperator implements IOperatorIdentity
{
    public static readonly PrincipalId = 'admin'
    public static readonly Email = 'owner@pragmatic.test'
    public static readonly Principal: OperatorPrincipal = { email: StubOperator.Email, principalId: StubOperator.PrincipalId, role: OperatorRole.Full }

    public async Verify(): Promise<OperatorPrincipal | null> { return null }
    public async PrincipalOf(principalId: string): Promise<OperatorPrincipal | null> { return principalId === StubOperator.PrincipalId ? StubOperator.Principal : null }
    public async ListOperators(): Promise<readonly OperatorSummary[]> { return [] }
    public async CreateOperator(): Promise<void> { }
    public async SetOperatorRole(): Promise<void> { }
    public async ResetOperatorPassword(): Promise<string> { return '' }
    public async ChangeOwnPassword(): Promise<boolean> { return false }
    public async SetOperatorDisabled(): Promise<void> { }
    public async RevokeOperatorSessions(): Promise<void> { }
}

/** A gate-wired platform-admin host (as production wires it), with a service bearer for principal `coordinator`. */
class Fixture
{
    public static readonly Loopback = '127.0.0.1'
    public static readonly Resource = 'pragmatic-platform-admin'
    public static readonly ClientId = 'coordinator'
    public static readonly CookieName = 'cp_session='
    public static readonly PasswordResetPath = '/api/operators/password-reset'
    public static readonly PasswordResetAction = 'platform.operators.password-reset'
    public static readonly UnknownPath = '/api/operators/frobnicate'
    public static readonly FallbackAction = 'platform.operators.mutate'

    public Idp!: FakeOidcIdp
    public Sessions!: OperatorSessions
    public Host!: ControlPlaneHost
    private port = 0

    public static async Start(): Promise<Fixture>
    {
        const F = new Fixture()
        F.Idp = await FakeOidcIdp.Create('https://login.dev.test/realms/staff')
        F.Sessions = new OperatorSessions(OperatorSessions.InMemory(), false)
        const settings = new OperatorServiceBearerSettings(F.Idp.Issuer, F.Idp.DiscoveryUrl, Fixture.Resource, undefined, new FakeOidcHttpClient(F.Idp))
        const bearer = new OperatorServiceBearer(settings)
        const service = { ListReconciled: async () => [] } as unknown as IEnvironmentService
        F.Host = new ControlPlaneHost({
            Service: service, Graphs: {} as IGraphService, Operator: new StubOperator(), Sessions: F.Sessions,
            Directory: {} as PlatformDirectory, Deployments: {} as PlatformDeploymentRegistry, Provisioning: {} as TenantProvisioningService, Observations: {} as HiveObservationRegistry,
            ServiceBearer: bearer,
            Automation: new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository()),
        })
        await F.Host.Listen(0, Fixture.Loopback)
        F.port = F.Host.Address().port
        return F
    }

    public async ServiceToken(): Promise<string>
    {
        return this.Idp.MintIdToken({
            sub: 'service:' + Fixture.ClientId, aud: Fixture.Resource, azp: Fixture.ClientId,
            pragmatic_principal: 'service', app_roles: { [Fixture.Resource]: [OperatorRoleClaims.Full] },
        }, { typ: 'at+jwt' })
    }

    public async OperatorCookie(): Promise<string>
    {
        const issued = await this.Sessions.Store.Issue(StubOperator.PrincipalId, OperatorRoleClaims.Of(StubOperator.Principal))
        return Fixture.CookieName + issued.Token
    }

    public Post(path: string, headers: Record<string, string> = {}): Promise<Reply>
    {
        const all = { host: Fixture.Loopback + ':' + this.port, origin: 'http://' + Fixture.Loopback + ':' + this.port, ...headers }
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: Fixture.Loopback, port: this.port, path, method: 'POST', headers: all }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', (chunk: Buffer) => chunks.push(chunk))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
                res.on('error', reject)
            })
            req.on('error', reject)
            req.end()
        })
    }

    public async Stop(): Promise<void>
    {
        await this.Host.Close()
    }
}

describe('operators.mutate per-mutation variants over HTTP', () =>
{
    let F: Fixture

    beforeEach(async () => { F = await Fixture.Start() })
    afterEach(async () => await F.Stop())

    it('a service principal is refused on a known mutation under the per-mutation variant id (403 ceiling)', async () =>
    {
        const reply = await F.Post(Fixture.PasswordResetPath, { authorization: 'Bearer ' + await F.ServiceToken() })
        assert.equal(reply.status, 403)
        assert.deepEqual(JSON.parse(reply.body), { error: 'automation_forbidden', action: Fixture.PasswordResetAction, ceiling: 'none', reason: 'ceiling' })
    })

    it('an unknown mutation resolves to the fallback id and still refuses the service principal (403)', async () =>
    {
        const reply = await F.Post(Fixture.UnknownPath, { authorization: 'Bearer ' + await F.ServiceToken() })
        assert.equal(reply.status, 403)
        assert.deepEqual(JSON.parse(reply.body), { error: 'automation_forbidden', action: Fixture.FallbackAction, ceiling: 'none', reason: 'ceiling' })
    })

    it('a break-glass human still gets today behaviour: an unknown mutation is 404, not 403', async () =>
    {
        const reply = await F.Post(Fixture.UnknownPath, { cookie: await F.OperatorCookie() })
        assert.equal(reply.status, 404)
    })
})
