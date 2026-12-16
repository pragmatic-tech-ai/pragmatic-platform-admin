import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AutomationGate, InMemoryApprovalRepository, InMemoryAuditRepository, InMemoryAutomationPolicyRepository, type AutomationGateOptions } from '@pragmatic-tech-ai/pragmatic-app-host'
import { createServer, type Server, type Socket } from 'node:net'
import type { IMailSender, MailMessage } from '@pragmatic-tech-ai/pragmatic-mail'
import { FakeOidcHttpClient, FakeOidcIdp } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc/testing'
import type { IEnvironmentService, IGraphService } from '../tenant-plane/index.js'
import { ControlPlaneHost, type ControlPlaneHostOptions } from '../control-plane-host.js'
import { OperatorRole, type IOperatorIdentity, type OperatorPrincipal, type OperatorSummary } from '../operator-identity.js'
import { OperatorRoleClaims, OperatorSessions } from '../operator-sessions.js'
import { PlatformDirectory } from '../platform-directory.js'
import { ClientRegistry } from '../client-registry.js'
import { TenantRegistry } from '../tenant-registry.js'
import { HiveRegistry } from '../hive-registry.js'
import { FakeProvisioning } from './fake-provisioning.js'
import { TestEntitlements } from './test-entitlements.js'
import type { OperatorEntitlementGate } from '../entitlements/operator-entitlement-gate.js'
import type { PlatformDeploymentRegistry } from '../platform-deployment-registry.js'
import type { TenantProvisioningService } from '../tenant-provisioning-service.js'
import type { HiveObservationRegistry } from '../hive-observation-record.js'
import { OperatorServiceBearer, OperatorServiceBearerSettings } from '../operator-service-bearer.js'
import { PlatformAdminApprovalMail } from '../platform-admin-approval-mail.js'

interface Reply
{
    status: number
    body: string
}

/** Optional real wiring for the create path: a service-principal body round-trip needs a working directory, provisioning and gate. */
interface FixtureWiring
{
    Directory?: PlatformDirectory
    Provisioning?: TenantProvisioningService
    Entitlements?: OperatorEntitlementGate
}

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

/**
 * The full automation model over the real AppHost pipeline and OperatorServiceBearer: a service principal `coordinator`
 * holding operator.full, a human break-glass operator.full session, and the gate wired with in-memory stores (as production
 * wires it from the database). Autonomous runs; Supervised queues → human resolves → the agent redeems once; None refuses;
 * the owner drives the kill switch and settings from the portal routes; the agent can never resolve or re-leash itself.
 */
class Fixture
{
    public static readonly Loopback = '127.0.0.1'
    public static readonly Resource = 'pragmatic-platform-admin'
    public static readonly ClientId = 'coordinator'
    public static readonly Agent = 'agent:coordinator'
    public static readonly CookieName = 'cp_session='
    public static readonly WsTicketPath = '/api/ws-ticket'
    public static readonly WsTicketAction = 'platform.session.ws-ticket'
    public static readonly RefreshPath = '/api/releases/refresh'
    public static readonly RefreshAction = 'platform.releases.refresh'
    public static readonly OwnerPasswordPath = '/api/tenants/t1/owner-password'
    public static readonly PolicyPath = '/api/automation/policy'
    public static readonly ApprovalsPath = '/api/automation/approvals/'
    public static readonly ApproveSuffix = '/approve'
    public static readonly RefuseSuffix = '/refuse'
    public static readonly HivesPath = '/api/hives'
    public static readonly ProvisionPath = '/api/provision'
    public static readonly ApprovalHeader = 'pragmatic-approval'
    public static readonly CredentialRefField = 'credentialRef'
    public static readonly RegistryField = 'registry'
    public static readonly SensitiveMask = '[sensitive]'

    public Idp!: FakeOidcIdp
    public Sessions!: OperatorSessions
    public readonly Audit = new InMemoryAuditRepository()
    public Host!: ControlPlaneHost
    private port = 0

    public static async Start(gateOptions?: AutomationGateOptions, wiring?: FixtureWiring): Promise<Fixture>
    {
        const F = new Fixture()
        F.Idp = await FakeOidcIdp.Create('https://login.dev.test/realms/staff')
        F.Sessions = new OperatorSessions(OperatorSessions.InMemory(), false)
        const settings = new OperatorServiceBearerSettings(F.Idp.Issuer, F.Idp.DiscoveryUrl, Fixture.Resource, undefined, new FakeOidcHttpClient(F.Idp))
        const bearer = new OperatorServiceBearer(settings)
        const service = { ListReconciled: async () => [] } as unknown as IEnvironmentService
        const releases = { Refresh: async () => ({ importedVersions: [], registry: 'stub' }) } as unknown as ControlPlaneHostOptions['Releases']
        F.Host = new ControlPlaneHost({
            Service: service, Graphs: {} as IGraphService, Operator: new StubOperator(), Sessions: F.Sessions,
            Directory: wiring?.Directory ?? ({} as PlatformDirectory), Deployments: {} as PlatformDeploymentRegistry,
            Provisioning: wiring?.Provisioning ?? ({} as TenantProvisioningService), Observations: {} as HiveObservationRegistry,
            Audit: F.Audit, ServiceBearer: bearer, Releases: releases,
            ...(wiring?.Entitlements === undefined ? {} : { Entitlements: wiring.Entitlements }),
            Automation: new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository(), undefined, gateOptions),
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

    public async Bearer(): Promise<Record<string, string>>
    {
        return { authorization: 'Bearer ' + await this.ServiceToken() }
    }

    public async Cookie(): Promise<Record<string, string>>
    {
        const issued = await this.Sessions.Store.Issue(StubOperator.PrincipalId, OperatorRoleClaims.Of(StubOperator.Principal))
        return { cookie: Fixture.CookieName + issued.Token }
    }

    public Send(method: string, path: string, headers: Record<string, string> = {}, json?: unknown): Promise<Reply>
    {
        const payload = json === undefined ? undefined : Buffer.from(JSON.stringify(json), 'utf8')
        const all: Record<string, string> = { host: Fixture.Loopback + ':' + this.port, origin: 'http://' + Fixture.Loopback + ':' + this.port, ...headers }
        if (payload !== undefined)
        {
            all['content-type'] = 'application/json'
            all['content-length'] = String(payload.length)
        }
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: Fixture.Loopback, port: this.port, path, method, headers: all }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', (chunk: Buffer) => chunks.push(chunk))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
                res.on('error', reject)
            })
            req.on('error', reject)
            if (payload !== undefined)
            {
                req.write(payload)
            }
            req.end()
        })
    }

    /** The current policy document (as the owner's human session reads it), for a mutate-and-PUT round trip. */
    public async GetPolicy(cookie: Record<string, string>): Promise<Record<string, unknown>>
    {
        const reply = await this.Send('GET', Fixture.PolicyPath, cookie)
        assert.equal(reply.status, 200)
        return JSON.parse(reply.body) as Record<string, unknown>
    }

    public async Stop(): Promise<void>
    {
        await this.Host.Close()
    }
}

describe('platform-admin automation model (service principal end-to-end)', () =>
{
    let F: Fixture
    const C = Fixture

    beforeEach(async () => { F = await Fixture.Start() })
    afterEach(async () => await F.Stop())

    it('scenario 1 — an Autonomous action runs for the service principal (2xx)', async () =>
    {
        const reply = await F.Send('POST', C.WsTicketPath, await F.Bearer())
        assert.equal(reply.status, 200)
    })

    it('scenario 2 — Supervised: queue (202), idempotent re-send, human approve, agent redeem once, replay 409, audited lifecycle', async () =>
    {
        const queued = await F.Send('POST', C.RefreshPath, await F.Bearer())
        assert.equal(queued.status, 202)
        const approval = (JSON.parse(queued.body) as { approval: { id: string, status: string, action: string } }).approval
        assert.equal(approval.status, 'pending')
        assert.equal(approval.action, C.RefreshAction)

        const again = await F.Send('POST', C.RefreshPath, await F.Bearer())
        assert.equal((JSON.parse(again.body) as { approval: { id: string } }).approval.id, approval.id, 'an identical re-send gives the same id')

        const cookie = await F.Cookie()
        const approved = await F.Send('POST', C.ApprovalsPath + approval.id + C.ApproveSuffix, cookie)
        assert.ok(approved.status >= 200 && approved.status < 300, 'human approve 2xx')

        const redeemed = await F.Send('POST', C.RefreshPath, { ...await F.Bearer(), [C.ApprovalHeader]: approval.id })
        assert.equal(redeemed.status, 200, 'the agent re-sends with the approval id and it executes')

        const replay = await F.Send('POST', C.RefreshPath, { ...await F.Bearer(), [C.ApprovalHeader]: approval.id })
        assert.equal(replay.status, 409)
        assert.equal((JSON.parse(replay.body) as { reason: string }).reason, 'used')

        const log = await F.Audit.Recent(50)
        const queueEntry = log.find(e => e.Target === C.RefreshPath && e.Status === 202)
        const approveEntry = log.find(e => e.Target.endsWith(approval.id + C.ApproveSuffix))
        const executeEntry = log.find(e => e.Target === C.RefreshPath && e.Status === 200)
        assert.equal(queueEntry?.Actor, C.Agent, 'queued under the agent')
        assert.equal(approveEntry?.Actor, StubOperator.Email, 'the approve is logged under the human actor')
        assert.equal(executeEntry?.Actor, C.Agent, 'executed under the agent')
        // The redeem note names the resolver (C1 records the session Subject as the approval ResolvedBy) and the approval id,
        // and carries no body/secret.
        assert.match(executeEntry?.Note ?? '', new RegExp('approved by ' + StubOperator.PrincipalId + ', approval ' + approval.id))
    })

    it('scenario 3 — a None action refuses the service principal (403 ceiling)', async () =>
    {
        const reply = await F.Send('POST', C.OwnerPasswordPath, await F.Bearer())
        assert.equal(reply.status, 403)
        assert.equal((JSON.parse(reply.body) as { reason: string }).reason, 'ceiling')
    })

    it('scenario 4 — the agent cannot loosen its own leash: policy PUT, approve and refuse are all 403 automation_forbidden', async () =>
    {
        const bearer = await F.Bearer()
        const put = await F.Send('PUT', C.PolicyPath, bearer, { schema: 1, enabled: true, settings: [] })
        const approve = await F.Send('POST', C.ApprovalsPath + 'anything' + C.ApproveSuffix, bearer)
        const refuse = await F.Send('POST', C.ApprovalsPath + 'anything' + C.RefuseSuffix, bearer, { reason: 'no' })
        for (const reply of [put, approve, refuse])
        {
            assert.equal(reply.status, 403)
            assert.equal((JSON.parse(reply.body) as { error: string }).error, 'automation_forbidden')
        }
    })

    it('scenario 5 — the kill switch refuses even an Autonomous action (403 disabled), and turning it back on restores it', async () =>
    {
        const cookie = await F.Cookie()
        const policy = await F.GetPolicy(cookie)
        const off = await F.Send('PUT', C.PolicyPath, cookie, { ...policy, enabled: false })
        assert.ok(off.status >= 200 && off.status < 300)
        const refused = await F.Send('POST', C.WsTicketPath, await F.Bearer())
        assert.equal(refused.status, 403)
        assert.equal((JSON.parse(refused.body) as { reason: string }).reason, 'disabled')

        const on = await F.Send('PUT', C.PolicyPath, cookie, { ...policy, enabled: true })
        assert.ok(on.status >= 200 && on.status < 300)
        const ran = await F.Send('POST', C.WsTicketPath, await F.Bearer())
        assert.equal(ran.status, 200)
    })

    it('scenario 6 — a per-principal None setting refuses (403 setting); a * Supervised setting on an Autonomous action queues it', async () =>
    {
        const cookie = await F.Cookie()
        const base = await F.GetPolicy(cookie)
        const lowered = await F.Send('PUT', C.PolicyPath, cookie, { ...base, settings: [{ action: C.RefreshAction, principal: C.ClientId, level: 'none' }] })
        assert.ok(lowered.status >= 200 && lowered.status < 300)
        const refused = await F.Send('POST', C.RefreshPath, await F.Bearer())
        assert.equal(refused.status, 403)
        assert.equal((JSON.parse(refused.body) as { reason: string }).reason, 'setting')

        const supervised = await F.Send('PUT', C.PolicyPath, cookie, { ...base, settings: [{ action: C.WsTicketAction, principal: '*', level: 'supervised' }] })
        assert.ok(supervised.status >= 200 && supervised.status < 300)
        const queued = await F.Send('POST', C.WsTicketPath, await F.Bearer())
        assert.equal(queued.status, 202, 'a Supervised setting on an Autonomous action makes it queue')
    })

    it('scenario 7 — a Sensitive field is redacted in the approval preview (the credential reference never stored)', async () =>
    {
        const bearer = await F.Bearer()
        const queued = await F.Send('POST', C.HivesPath, bearer, { id: 'h1', tenantId: 't1', displayName: 'Hive One', cluster: { backend: 'kind', mode: 'in-cluster' }, registry: { mode: 'pull-through', endpoint: 'reg.example', [C.CredentialRefField]: 'super-secret-ref' } })
        assert.equal(queued.status, 202)
        const id = (JSON.parse(queued.body) as { approval: { id: string } }).approval.id
        const view = await F.Send('GET', C.ApprovalsPath + id, bearer)
        assert.equal(view.status, 200)
        const preview = (JSON.parse(view.body) as { preview: string }).preview
        assert.doesNotMatch(preview, /super-secret-ref/, 'the credential reference is never in the preview')
        assert.match(preview, /\[sensitive\]/, 'the registry field is masked')
    })

    it("scenario 7b — provision's nested credential reference is redacted under the Sensitive 'hive' field", async () =>
    {
        const bearer = await F.Bearer()
        const queued = await F.Send('POST', C.ProvisionPath, bearer, {
            client: { existing: true, id: 'acme' },
            tenant: { existing: true, id: 't1' },
            hive: { id: 'h1', displayName: 'Hive One', cluster: { backend: 'kind', mode: 'in-cluster' }, registry: { mode: 'pull-through', endpoint: 'reg.example', [C.CredentialRefField]: 'super-secret-ref' } },
        })
        assert.equal(queued.status, 202)
        const id = (JSON.parse(queued.body) as { approval: { id: string } }).approval.id
        const view = await F.Send('GET', C.ApprovalsPath + id, bearer)
        assert.equal(view.status, 200)
        const preview = (JSON.parse(view.body) as { preview: string }).preview
        assert.doesNotMatch(preview, /super-secret-ref/, 'the nested credential reference is never in the preview')
        assert.match(preview, /\[sensitive\]/, 'the hive field is masked')
    })
})

describe('platform-admin automation — a supervised, body-bearing action redeemed by the agent round-trips its body (regression: it must not hang on a drained request stream)', () =>
{
    const C = Fixture
    const TenantsPath = '/api/tenants'
    const ClientId = 'acme'
    let F: Fixture
    let parent: string

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-automation-create-'))
        const directory = new PlatformDirectory(
            new ClientRegistry(join(parent, 'clients.json')),
            new TenantRegistry(join(parent, 'tenants.json')),
            new HiveRegistry(join(parent, 'hives.json')),
            { List: () => [] })
        await directory.Load()
        await directory.RecordClient({ id: ClientId, displayName: 'Acme' })
        F = await Fixture.Start(undefined, { Directory: directory, Provisioning: new FakeProvisioning(directory).AsService(), Entitlements: TestEntitlements.Gate(directory) })
    })

    afterEach(async () =>
    {
        await F.Stop()
        rmSync(parent, { recursive: true, force: true })
    })

    it('redeems the create and echoes the posted body instead of hanging', { timeout: 10000 }, async () =>
    {
        // The agent queues a supervised create carrying a body; the gate buffers that body (to compute the approval digest),
        // which drains the request stream. On redeem the handler must read the buffered body — before the fix it re-read the
        // already-drained stream, which never ends, so the request hung to the caller's ~300s deadline (this test's timeout).
        const body = { id: 'acme-prod', clientId: ClientId, displayName: 'Acme Prod', ownerEmail: 'owner@acme.test' }
        const queued = await F.Send('POST', TenantsPath, await F.Bearer(), body)
        assert.equal(queued.status, 202, 'a supervised create queues for approval')
        const approval = (JSON.parse(queued.body) as { approval: { id: string } }).approval

        const approved = await F.Send('POST', C.ApprovalsPath + approval.id + C.ApproveSuffix, await F.Cookie())
        assert.ok(approved.status >= 200 && approved.status < 300, 'the human approves the queued create')

        const redeemed = await F.Send('POST', TenantsPath, { ...await F.Bearer(), [C.ApprovalHeader]: approval.id }, body)
        assert.equal(redeemed.status, 201, 'the redeemed create runs to completion instead of hanging')
        const created = JSON.parse(redeemed.body) as { id: string, displayName: string }
        assert.equal(created.id, 'acme-prod', 'the created tenant id comes from the posted body')
        assert.equal(created.displayName, 'Acme Prod', 'the display name comes from the posted body')
    })
})

/** An SMTP relay that accepts connections and never says a word (no greeting): a hung relay. Stop drops every
 *  connection, so the sender waiting on it fails at once instead of at its greeting timeout. */
class SilentSmtpRelay
{
    private static readonly Loopback = '127.0.0.1'
    private static readonly PollMs = 10
    private static readonly MaxPolls = 200

    private readonly server: Server = createServer(socket => { this.sockets.push(socket) })
    private readonly sockets: Socket[] = []

    public async Start(): Promise<number>
    {
        await new Promise<void>(resolve => this.server.listen(0, SilentSmtpRelay.Loopback, resolve))
        return (this.server.address() as { port: number }).port
    }

    /** Waits (bounded) until the sender has connected: the send is in flight, hanging on the greeting. */
    public async Connected(): Promise<void>
    {
        for (let i = 0; i < SilentSmtpRelay.MaxPolls && this.sockets.length === 0; i++)
        {
            await new Promise(resolve => setTimeout(resolve, SilentSmtpRelay.PollMs))
        }
        assert.ok(this.sockets.length > 0, 'the sender connected to the relay')
    }

    public async Stop(): Promise<void>
    {
        for (const socket of this.sockets)
        {
            socket.destroy()
        }
        await new Promise<void>(resolve => this.server.close(() => resolve()))
    }
}

/** An in-memory mail sink in place of the SMTP sender (pragmatic-mail's own suite covers real SMTP). */
class MailSink implements IMailSender
{
    public readonly Sent: MailMessage[] = []

    public async Send(message: MailMessage): Promise<void>
    {
        this.Sent.push(message)
    }
}

/**
 * Approval email composed as production composes it (PlatformAdminApprovalMail over the settings group, its gate
 * options over the console's public URL), the sender swapped for a sink or a real SMTP sender aimed at a closed port.
 */
class MailFixture
{
    public static readonly PublicUrl = 'https://admin.pragmatic.test'
    public static readonly Password = 'smtp-pa55-NEVER-LOGGED'
    public static readonly Recipients = 'owner@pragmatic.test, ops@pragmatic.test'
    public static readonly LinkPrefix = MailFixture.PublicUrl + '/?approval='
    public static readonly SettleMs = 200

    public readonly Dir = mkdtempSync(join(tmpdir(), 'automation-mail-'))
    public readonly Sink = new MailSink()

    public Env(host: string, port: number): NodeJS.ProcessEnv
    {
        const M = PlatformAdminApprovalMail
        const passwordFile = join(this.Dir, 'smtp-password')
        writeFileSync(passwordFile, MailFixture.Password + '\n')
        return {
            [M.HostEnvVar]: host, [M.PortEnvVar]: String(port), [M.TlsEnvVar]: 'starttls', [M.UserEnvVar]: 'mailer',
            [M.PasswordFileEnvVar]: passwordFile, [M.FromEnvVar]: 'noreply@pragmatic.test', [M.NotifyToEnvVar]: MailFixture.Recipients,
        }
    }

    /** A loopback port nothing listens on (bound, then closed): an SMTP relay that is down. */
    public static async ClosedPort(): Promise<number>
    {
        const server = createServer()
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
        const port = (server.address() as { port: number }).port
        await new Promise<void>(resolve => server.close(() => resolve()))
        return port
    }

    /** Gate options with the real SMTP sender aimed at `port` on the loopback. */
    public SmtpOptions(port: number): AutomationGateOptions
    {
        return PlatformAdminApprovalMail.Of(this.Env('127.0.0.1', port)).GateOptions(MailFixture.PublicUrl)
    }

    /** Gate options with the sink as the sender. */
    public SinkOptions(): AutomationGateOptions
    {
        return PlatformAdminApprovalMail.Of(this.Env('smtp.relay.test', 587), () => this.Sink).GateOptions(MailFixture.PublicUrl)
    }

    /** Waits (bounded) until the sink holds `count` mails; the notifier runs after the 202, fire-and-forget. */
    public async SentAtLeast(count: number): Promise<void>
    {
        for (let i = 0; i < 100 && this.Sink.Sent.length < count; i++)
        {
            await new Promise(resolve => setTimeout(resolve, 10))
        }
    }

    public static async Settle(): Promise<void>
    {
        await new Promise(resolve => setTimeout(resolve, MailFixture.SettleMs))
    }

    public Close(): void
    {
        rmSync(this.Dir, { recursive: true, force: true })
    }
}

describe('platform-admin approval link and approval email (Lane F2)', () =>
{
    let F: Fixture
    let mail: MailFixture
    const C = Fixture
    const M = MailFixture

    beforeEach(() => { mail = new MailFixture() })
    afterEach(async () =>
    {
        await F.Stop()
        mail.Close()
    })

    it('the 202 and the approval view carry the console link <publicUrl>/?approval=<id>', async () =>
    {
        F = await Fixture.Start(mail.SinkOptions())
        const queued = await F.Send('POST', C.RefreshPath, await F.Bearer())
        assert.equal(queued.status, 202)
        const approval = (JSON.parse(queued.body) as { approval: { id: string, link?: string } }).approval
        assert.equal(approval.link, M.LinkPrefix + encodeURIComponent(approval.id))
        const view = await F.Send('GET', C.ApprovalsPath + approval.id, await F.Cookie())
        assert.equal((JSON.parse(view.body) as { link?: string }).link, approval.link)
    })

    it('without a public URL (operator sign-in off) the 202 carries no link', async () =>
    {
        F = await Fixture.Start(PlatformAdminApprovalMail.Of({}).GateOptions(undefined))
        const queued = await F.Send('POST', C.RefreshPath, await F.Bearer())
        assert.equal(queued.status, 202)
        assert.equal((JSON.parse(queued.body) as { approval: { link?: string } }).approval.link, undefined)
    })

    it('the mail: exactly one, to the configured recipients, subject Approval needed: <action>, the link, never the request', async () =>
    {
        const sentinel = 'SENTINEL-body-text-7f3a'
        F = await Fixture.Start(mail.SinkOptions())
        const queued = await F.Send('POST', C.HivesPath, await F.Bearer(), { id: 'h1', tenantId: 't1', displayName: sentinel, cluster: { backend: 'kind', mode: 'in-cluster' } })
        assert.equal(queued.status, 202)
        const approval = (JSON.parse(queued.body) as { approval: { id: string, action: string, link: string } }).approval
        await mail.SentAtLeast(1)
        await MailFixture.Settle()
        assert.equal(mail.Sink.Sent.length, 1, 'exactly one mail')
        const sent = mail.Sink.Sent[0]
        assert.deepEqual([...sent.To], ['owner@pragmatic.test', 'ops@pragmatic.test'])
        assert.equal(sent.Subject, 'Approval needed: ' + approval.action)
        assert.ok(sent.Text.includes(approval.link), 'the body has the console link')
        assert.ok(sent.Text.includes(PlatformAdminApprovalMail.ConsoleTitle), 'the body names the console')
        assert.ok(sent.Text.includes('coordinator'), 'the body names the agent')
        for (const absent of [sentinel, 'displayName', 'POST', C.HivesPath, 'preview', 'in-cluster'])
        {
            assert.ok(!sent.Text.includes(absent) && !sent.Subject.includes(absent), 'the mail never carries ' + absent)
        }
    })

    it('SMTP configured but unreachable: the 202 is prompt, and one log line names the failure without the password', async () =>
    {
        const logged: string[] = []
        const original = console.error
        console.error = (...items: unknown[]) => { logged.push(items.map(i => i instanceof Error ? i.name + ': ' + i.message + '\n' + (i.stack ?? '') : String(i)).join(' ')) }
        try
        {
            F = await Fixture.Start(mail.SmtpOptions(await MailFixture.ClosedPort()))
            const bearer = await F.Bearer()
            const started = Date.now()
            const queued = await F.Send('POST', C.RefreshPath, bearer)
            const elapsed = Date.now() - started
            assert.equal(queued.status, 202)
            assert.ok(elapsed < 1000, 'the 202 came in ' + elapsed + ' ms')
            const id = (JSON.parse(queued.body) as { approval: { id: string } }).approval.id
            for (let i = 0; i < 200 && !logged.some(l => l.includes(id)); i++)
            {
                await new Promise(resolve => setTimeout(resolve, 25))
            }
            await MailFixture.Settle()
            const lines = logged.filter(l => l.includes(id))
            assert.equal(lines.length, 1, 'one log line: ' + JSON.stringify(logged))
            assert.match(lines[0], /ApprovalNotifyError/)
            assert.match(lines[0], /SmtpSendError: .*ECONNREFUSED/, 'the line names the SMTP failure')
            for (const secret of [MailFixture.Password, 'mailer', 'owner@pragmatic.test', 'ops@pragmatic.test'])
            {
                assert.ok(!lines[0].includes(secret), 'the line holds no ' + secret)
            }
        }
        finally
        {
            console.error = original
        }
    })

    it('SMTP relay that accepts but never answers: the 202 is still prompt (the send hangs after it)', async () =>
    {
        const silent = new SilentSmtpRelay()
        const port = await silent.Start()
        try
        {
            F = await Fixture.Start(mail.SmtpOptions(port))
            const bearer = await F.Bearer()
            const started = Date.now()
            const queued = await F.Send('POST', C.RefreshPath, bearer)
            const elapsed = Date.now() - started
            assert.equal(queued.status, 202)
            assert.ok(elapsed < 1000, 'the 202 came in ' + elapsed + ' ms')
            await silent.Connected()
        }
        finally
        {
            await silent.Stop()
        }
    })

    it('a queued approval mails once; an identical re-send (the pending approval found again) mails nobody', async () =>
    {
        F = await Fixture.Start(mail.SinkOptions())
        const first = await F.Send('POST', C.RefreshPath, await F.Bearer())
        assert.equal(first.status, 202)
        const firstId = (JSON.parse(first.body) as { approval: { id: string } }).approval.id
        await mail.SentAtLeast(1)
        assert.equal(mail.Sink.Sent.length, 1)
        const again = await F.Send('POST', C.RefreshPath, await F.Bearer())
        assert.equal(again.status, 202)
        assert.equal((JSON.parse(again.body) as { approval: { id: string } }).approval.id, firstId, 'the pending approval found again (Existing)')
        await MailFixture.Settle()
        assert.equal(mail.Sink.Sent.length, 1, 'no second mail for the re-send')
    })
})
