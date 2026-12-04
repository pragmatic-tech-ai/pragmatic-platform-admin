import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { AutomationCeiling, InMemoryAuditRepository, RouteCatalogue, type CatalogueEntry } from '@pragmatic-tech-ai/pragmatic-app-host'
import { FakeOidcHttpClient, FakeOidcIdp } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc/testing'
import type { IEnvironmentService, IGraphService } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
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
    cookies: readonly string[]
}

/** The one break-glass operator the cookie regression signs in as. */
class StubOperator implements IOperatorIdentity
{
    public static readonly PrincipalId = 'admin'
    public static readonly Email = 'owner@pragmatic.test'
    public static readonly Principal: OperatorPrincipal = { email: StubOperator.Email, principalId: StubOperator.PrincipalId, role: OperatorRole.Full }

    public async Verify(): Promise<OperatorPrincipal | null>
    {
        return null
    }

    public async PrincipalOf(principalId: string): Promise<OperatorPrincipal | null>
    {
        return principalId === StubOperator.PrincipalId ? StubOperator.Principal : null
    }

    public async ListOperators(): Promise<readonly OperatorSummary[]>
    {
        return []
    }

    public async CreateOperator(): Promise<void>
    {
    }

    public async SetOperatorRole(): Promise<void>
    {
    }

    public async ResetOperatorPassword(): Promise<string>
    {
        return ''
    }

    public async ChangeOwnPassword(): Promise<boolean>
    {
        return false
    }

    public async SetOperatorDisabled(): Promise<void>
    {
    }

    public async RevokeOperatorSessions(): Promise<void>
    {
    }
}

class Fixture
{
    public static readonly Loopback = '127.0.0.1'
    public static readonly Resource = 'pragmatic-platform-admin'
    public static readonly ClientId = 'coordinator'
    public static readonly AutonomousPath = '/api/ws-ticket'
    public static readonly NonePath = '/api/operators'
    public static readonly NoneAction = 'platform.operators.create'
    public static readonly CookieName = 'cp_session='

    public Idp!: FakeOidcIdp
    public Sessions!: OperatorSessions
    public readonly Audit = new InMemoryAuditRepository()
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
            Audit: F.Audit, ServiceBearer: bearer,
        })
        await F.Host.Listen(0, Fixture.Loopback)
        F.port = F.Host.Address().port
        return F
    }

    public Catalogue(): readonly CatalogueEntry[]
    {
        return RouteCatalogue.Of(this.Host.Routes().All())
    }

    public async ServiceToken(options: { aud?: string, expSecondsFromNow?: number } = {}): Promise<string>
    {
        return this.Idp.MintIdToken({
            sub: 'service:' + Fixture.ClientId,
            aud: options.aud ?? Fixture.Resource,
            azp: Fixture.ClientId,
            pragmatic_principal: 'service',
            app_roles: { [Fixture.Resource]: [OperatorRoleClaims.Full] },
        }, { typ: 'at+jwt', ...(options.expSecondsFromNow === undefined ? {} : { expSecondsFromNow: options.expSecondsFromNow }) })
    }

    /** A cookie for a break-glass operator session issued straight into the store. */
    public async OperatorCookie(): Promise<string>
    {
        const issued = await this.Sessions.Store.Issue(StubOperator.PrincipalId, OperatorRoleClaims.Of(StubOperator.Principal))
        return Fixture.CookieName + issued.Token
    }

    public Post(path: string, headers: Record<string, string> = {}): Promise<Reply>
    {
        return this.Send('POST', path, headers)
    }

    private Send(method: string, path: string, headers: Record<string, string>): Promise<Reply>
    {
        const origin = 'http://' + Fixture.Loopback + ':' + this.port
        const all = { host: Fixture.Loopback + ':' + this.port, origin, ...headers }
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: Fixture.Loopback, port: this.port, path, method, headers: all }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', (chunk: Buffer) => chunks.push(chunk))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), cookies: res.headers['set-cookie'] ?? [] }))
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

describe('operator service bearer end-to-end', () =>
{
    let F: Fixture

    beforeEach(async () => { F = await Fixture.Start() })
    afterEach(async () => await F.Stop())

    it('the live catalogue marks the chosen routes Autonomous and None', () =>
    {
        const entries = F.Catalogue()
        const autonomous = entries.find(e => e.Pattern === Fixture.AutonomousPath)
        const none = entries.find(e => e.Pattern === Fixture.NonePath)
        assert.equal(autonomous?.Ceiling, AutomationCeiling.Autonomous)
        assert.equal(none?.Ceiling, AutomationCeiling.None)
        assert.equal(none?.ActionId, Fixture.NoneAction)
    })

    it('a Bearer service token runs an Autonomous operator mutation (2xx)', async () =>
    {
        const reply = await F.Post(Fixture.AutonomousPath, { authorization: 'Bearer ' + await F.ServiceToken() })
        assert.equal(reply.status, 200)
        assert.match(reply.body, /ticket/)
    })

    it('a Bearer service token is refused on a None operator mutation (403), audited as agent:<id>, no cookie set', async () =>
    {
        const reply = await F.Post(Fixture.NonePath, { authorization: 'Bearer ' + await F.ServiceToken() })
        assert.equal(reply.status, 403)
        assert.deepEqual(JSON.parse(reply.body), { error: 'automation_forbidden', action: Fixture.NoneAction, ceiling: 'none' })
        assert.deepEqual(reply.cookies, [])
        const audited = (await F.Audit.Recent(10)).find(e => e.Target === Fixture.NonePath)
        assert.equal(audited?.Actor, 'agent:' + Fixture.ClientId)
        assert.equal(audited?.Status, 403)
    })

    it('an expired service token yields no session: a mutating route refuses anonymous (401)', async () =>
    {
        const reply = await F.Post(Fixture.AutonomousPath, { authorization: 'Bearer ' + await F.ServiceToken({ expSecondsFromNow: -3600 }) })
        assert.equal(reply.status, 401)
    })

    it('the cookie sign-in path is unchanged: a cookie-authenticated operator reaches the same Autonomous route', async () =>
    {
        const reply = await F.Post(Fixture.AutonomousPath, { cookie: await F.OperatorCookie() })
        assert.equal(reply.status, 200)
        assert.match(reply.body, /ticket/)
    })
})
