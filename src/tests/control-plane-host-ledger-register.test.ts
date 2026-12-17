import { CustomerApiError, CustomerErrorCode, CustomerErrorCodes } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { TestEntitlements } from './test-entitlements.js'
import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { FakeProvisioning } from './fake-provisioning.js'
import { RolloutFixture } from './rollout-fixture.js'
import { ControlPlaneHost } from '../control-plane-host.js'
import type { ControlPlaneHostOptions } from '../control-plane-host.js'
import { type IEnvironmentService, type IGraphService, HiveOrchestratorFactory } from '../tenant-plane/index.js'
import { ClientRegistry } from '../client-registry.js'
import { TenantRegistry } from '../tenant-registry.js'
import { HiveRegistry } from '../hive-registry.js'
import { PlatformDirectory } from '../platform-directory.js'
import type { ILedgerTenants } from '../customer/ledger-tenant-client.js'
import { OperatorRole, type IOperatorIdentity, type OperatorPrincipal, type OperatorSummary } from '../operator-identity.js'
import { HostSessions } from './host-sessions.js'

type Reply = { status: number; body: string }

/** The operator the planted session names (a Full operator, as every mutating route needs). */
class FakeOperator implements IOperatorIdentity
{
    public static readonly Token = 'valid-token'
    public static readonly Email = 'op@example.com'
    public static readonly PrincipalId = 'p1'

    public static Principal(): OperatorPrincipal
    {
        return { email: FakeOperator.Email, principalId: FakeOperator.PrincipalId, role: OperatorRole.Full }
    }

    public async Verify(_email: string, _password: string): Promise<OperatorPrincipal | null>
    {
        return null
    }

    public async PrincipalOf(principalId: string): Promise<OperatorPrincipal | null>
    {
        return { email: FakeOperator.Email, principalId, role: OperatorRole.Full }
    }

    public async ListOperators(): Promise<readonly OperatorSummary[]>
    {
        return []
    }

    public async SetOperatorRole(_email: string, _role: OperatorRole, _actorPrincipalId: string): Promise<void>
    {
    }

    public async ChangeOwnPassword(_p: string, _c: string, _n: string): Promise<boolean>
    {
        return false
    }

    public async ResetOperatorPassword(_email: string): Promise<string>
    {
        return ''
    }

    public async SetOperatorDisabled(_email: string, _disabled: boolean, _actorPrincipalId: string): Promise<void>
    {
    }

    public async RevokeOperatorSessions(_email: string): Promise<void>
    {
    }

    public async CreateOperator(_email: string, _password: string, _role: OperatorRole): Promise<void>
    {
    }
}

/** A ledger link that records every register call and, when given a refusal, throws it (to assert the status a ledger
 *  refusal answers with). */
class RecordingLedger implements ILedgerTenants
{
    public readonly Calls: Array<readonly [string, string, string]> = []

    public constructor(private readonly failWith?: unknown)
    {
    }

    public async Register(clientId: string, tenantId: string, displayName: string): Promise<void>
    {
        this.Calls.push([clientId, tenantId, displayName])
        if (this.failWith !== undefined)
        {
            throw this.failWith
        }
    }
}

class Harness
{
    public static readonly AuthCookie = 'cp_session=valid-token'
    public static readonly ContentType = 'application/json'
    public static readonly Post = 'POST'
    public static readonly ClientId = 'acme'
    public static readonly ClientName = 'Acme'
    public static readonly TenantId = 't1'
    public static readonly TenantName = 'T'
    public static readonly OwnerEmail = 'o@x.test'
    public static readonly TenantsPath = '/api/tenants'
    public static readonly RegisterPath = '/api/tenants/t1/ledger-register'
    public static readonly UnknownRegisterPath = '/api/tenants/nope/ledger-register'

    public static async BuildDirectory(parent: string): Promise<PlatformDirectory>
    {
        const directory = new PlatformDirectory(
            new ClientRegistry(join(parent, 'clients.json')),
            new TenantRegistry(join(parent, 'tenants.json')),
            new HiveRegistry(join(parent, 'hives.json')),
            { List: () => [] })
        await directory.Load()
        await directory.RecordClient({ id: Harness.ClientId, displayName: Harness.ClientName })
        return directory
    }

    public static async Build(parent: string, directory: PlatformDirectory, ledger?: ILedgerTenants): Promise<ControlPlaneHost>
    {
        const sessions = await HostSessions.With(FakeOperator.Token, FakeOperator.Principal())
        const options: ControlPlaneHostOptions = {
            Service: {} as IEnvironmentService,
            Graphs: {} as IGraphService,
            Operator: new FakeOperator(),
            Sessions: sessions.Sessions,
            Directory: directory,
            Entitlements: TestEntitlements.Gate(directory, new TestEntitlements()),
            Deployments: await RolloutFixture.Create(parent, directory, new HiveOrchestratorFactory()),
            Provisioning: new FakeProvisioning(directory).AsService(),
            Observations: RolloutFixture.Observations(parent),
            ...(ledger === undefined ? {} : { Ledger: ledger }),
        }
        const host = new ControlPlaneHost(options)
        await host.Listen(0, '127.0.0.1')
        return host
    }

    public static Send(host: ControlPlaneHost, method: string, path: string, body?: unknown): Promise<Reply>
    {
        const text = body === undefined ? undefined : JSON.stringify(body)
        const headers: Record<string, string> = { 'content-type': Harness.ContentType, cookie: Harness.AuthCookie }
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

    public static CreateTenant(host: ControlPlaneHost): Promise<Reply>
    {
        return Harness.Send(host, Harness.Post, Harness.TenantsPath, { id: Harness.TenantId, clientId: Harness.ClientId, displayName: Harness.TenantName, ownerEmail: Harness.OwnerEmail })
    }
}

describe('ControlPlaneHost tenant ledger-register reconcile route', () =>
{
    let parent: string
    let directory: PlatformDirectory

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-ledger-register-'))
        directory = await Harness.BuildDirectory(parent)
    })

    afterEach(() =>
    {
        rmSync(parent, { recursive: true, force: true })
    })

    it('registers an existing tenant in the ledger under its client and is idempotent', async () =>
    {
        const ledger = new RecordingLedger()
        const host = await Harness.Build(parent, directory, ledger)
        try
        {
            assert.equal((await Harness.CreateTenant(host)).status, 201)
            const first = await Harness.Send(host, Harness.Post, Harness.RegisterPath)
            assert.equal(first.status, 200)
            assert.deepEqual(ledger.Calls, [[Harness.ClientId, Harness.TenantId, Harness.TenantName]])
            // A second call is a no-op success at the ledger (the route calls again; the ledger's Register is idempotent).
            const second = await Harness.Send(host, Harness.Post, Harness.RegisterPath)
            assert.equal(second.status, 200)
            assert.equal(ledger.Calls.length, 2)
        }
        finally
        {
            await host.Close()
        }
    })

    it('answers 404 for a tenant the console does not hold', async () =>
    {
        const ledger = new RecordingLedger()
        const host = await Harness.Build(parent, directory, ledger)
        try
        {
            const r = await Harness.Send(host, Harness.Post, Harness.UnknownRegisterPath)
            assert.equal(r.status, 404)
            assert.deepEqual(ledger.Calls, [])
        }
        finally
        {
            await host.Close()
        }
    })

    it('surfaces a ledger refusal with its own status', async () =>
    {
        const ledger = new RecordingLedger(new CustomerApiError(CustomerErrorCode.TenantTaken))
        const host = await Harness.Build(parent, directory, ledger)
        try
        {
            assert.equal((await Harness.CreateTenant(host)).status, 201)
            const r = await Harness.Send(host, Harness.Post, Harness.RegisterPath)
            assert.equal(r.status, CustomerErrorCodes.StatusOf(CustomerErrorCode.TenantTaken))
        }
        finally
        {
            await host.Close()
        }
    })

    it('leaves the route unmounted when no ledger link is configured', async () =>
    {
        const host = await Harness.Build(parent, directory)
        try
        {
            assert.equal((await Harness.CreateTenant(host)).status, 201)
            const r = await Harness.Send(host, Harness.Post, Harness.RegisterPath)
            assert.equal(r.status, 404)
        }
        finally
        {
            await host.Close()
        }
    })
})
