import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EntitledOperation, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { CustomerApiError, CustomerErrorCode, NotEntitledReason } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { ClientLock } from '../../customer/client-lock.js'
import { ClientUsage } from '../../customer/client-usage.js'
import { ClientRegistry } from '../../client-registry.js'
import { HiveRegistry } from '../../hive-registry.js'
import { PlatformDirectory } from '../../platform-directory.js'
import { TenantRegistry } from '../../tenant-registry.js'
import { HiveBackend, InfraMode } from '../../tenant-plane/index.js'
import { TestEntitlements } from '../../tests/test-entitlements.js'
import { OperatorEntitlementGate } from '../operator-entitlement-gate.js'

/** A work the test finishes when it chooses (an operator's slow provisioning). */
class HeldWork
{
    private release: (() => void) | undefined

    public Run(): Promise<void>
    {
        return new Promise<void>(resolve =>
        {
            this.release = resolve
        })
    }

    public Finish(): void
    {
        this.release?.()
    }
}

class GateFixture
{
    public static readonly ClientId = 'acme'
    public static readonly ClientName = 'Acme'
    public static readonly OneTenant = { 'tenants': 1 }
    public static readonly DirPrefix = 'operator-gate-'
    public static readonly ClientsFile = 'clients.json'
    public static readonly TenantsFile = 'tenants.json'
    public static readonly HivesFile = 'hives.json'
    public static readonly PromptMs = 200

    public static async Directory(parent: string): Promise<PlatformDirectory>
    {
        const F = GateFixture
        const directory = new PlatformDirectory(new ClientRegistry(join(parent, F.ClientsFile)), new TenantRegistry(join(parent, F.TenantsFile)),
            new HiveRegistry(join(parent, F.HivesFile)), { List: () => [] })
        await directory.Load()
        await directory.RecordClient({ id: F.ClientId, displayName: F.ClientName })
        return directory
    }

    public static async Within<T>(ms: number, work: Promise<T>): Promise<T>
    {
        let timer: NodeJS.Timeout | undefined
        const late = new Promise<never>((_resolve, reject) =>
        {
            timer = setTimeout(() => reject(new Error(String(ms))), ms)
        })
        try
        {
            return await Promise.race([work, late])
        }
        finally
        {
            clearTimeout(timer)
        }
    }
}

describe('OperatorEntitlementGate', () =>
{
    const F = GateFixture

    it('decides and reserves inside the client lock, then works outside it: the customer side never waits, yet counts the reservation', async () =>
    {
        const parent = mkdtempSync(join(tmpdir(), F.DirPrefix))
        try
        {
            const directory = await F.Directory(parent)
            const statements = new TestEntitlements()
            statements.State(F.ClientId, { Limits: F.OneTenant })
            const lock = new ClientLock()
            const usage = new ClientUsage(directory, { HeldCount: () => 0 })
            const gate = new OperatorEntitlementGate(statements, statements, usage, lock)
            const held = new HeldWork()
            const provisioning = gate.Run({ ClientId: F.ClientId }, [EntitledOperation.CreateTenant], () => held.Run())
            await F.Within(F.PromptMs, lock.Run(F.ClientId, async () => undefined))
            assert.equal(await usage.Of(F.ClientId, EntitledOperation.CreateTenant), 1, 'the running provisioning holds the tenant slot')
            await assert.rejects(F.Within(F.PromptMs, gate.Run({ ClientId: F.ClientId }, [EntitledOperation.CreateTenant], async () => undefined)),
                (err: unknown) => err instanceof CustomerApiError && err.CustomerCode === CustomerErrorCode.NotEntitled && err.Reason === NotEntitledReason.LimitReached)
            held.Finish()
            await provisioning
            assert.equal(await usage.Of(F.ClientId, EntitledOperation.CreateTenant), 0, 'released when the work ended (it created nothing)')
        }
        finally
        {
            rmSync(parent, { recursive: true, force: true })
        }
    })

    it('a failing work releases its reservation', async () =>
    {
        const parent = mkdtempSync(join(tmpdir(), F.DirPrefix))
        try
        {
            const directory = await F.Directory(parent)
            const statements = new TestEntitlements()
            statements.State(F.ClientId, { Limits: F.OneTenant })
            const usage = new ClientUsage(directory, { HeldCount: () => 0 })
            const gate = new OperatorEntitlementGate(statements, statements, usage, new ClientLock())
            await assert.rejects(gate.Run({ ClientId: F.ClientId }, [EntitledOperation.CreateTenant], async () =>
            {
                throw new RangeError(F.ClientId)
            }), RangeError)
            assert.equal(await usage.Of(F.ClientId, EntitledOperation.CreateTenant), 0)
        }
        finally
        {
            rmSync(parent, { recursive: true, force: true })
        }
    })
})

describe('OperatorEntitlementGate tenant scope', () =>
{
    const F = GateFixture
    const TenantA = 'tenant-a'
    const TenantB = 'tenant-b'
    const OneHive = { 'hives': 1 }
    const OrgPlanWithHives = { 'tenants': 1000, 'hives': 1000 }
    const OrgPlanOneHive = { 'tenants': 1000, 'hives': 1 }
    const Cluster = { backend: HiveBackend.Local, mode: InfraMode.Attach }
    const Registry = { mode: InfraMode.Attach }

    async function World(): Promise<{ parent: string; directory: PlatformDirectory }>
    {
        const parent = mkdtempSync(join(tmpdir(), F.DirPrefix))
        const directory = await F.Directory(parent)
        await directory.CreateTenant({ id: TenantA, clientId: F.ClientId, displayName: TenantA })
        await directory.CreateTenant({ id: TenantB, clientId: F.ClientId, displayName: TenantB })
        return { parent, directory }
    }

    it('decides enrol-hive against the tenant own plan, independent of a sibling', async () =>
    {
        const { parent, directory } = await World()
        try
        {
            // Tenant B already holds its one hive; tenant A holds none. Each tenant's budget is its own.
            await directory.CreateHive({ id: 'hive-b', tenantId: TenantB, displayName: 'B', cluster: Cluster, registry: Registry })
            const statements = new TestEntitlements()
            statements.TenantState(TenantA, { Limits: OneHive })
            statements.TenantState(TenantB, { Limits: OneHive })
            const usage = new ClientUsage(directory, { HeldCount: () => 0 })
            const gate = new OperatorEntitlementGate(statements, statements, usage, new ClientLock())
            let ran = false
            await gate.Run({ ClientId: F.ClientId, TenantId: TenantA }, [EntitledOperation.EnrolHive], async () => { ran = true })
            assert.equal(ran, true, 'tenant A may enrol a hive though its sibling is full')
            await assert.rejects(gate.Run({ ClientId: F.ClientId, TenantId: TenantB }, [EntitledOperation.EnrolHive], async () => undefined),
                (err: unknown) => err instanceof CustomerApiError && err.CustomerCode === CustomerErrorCode.NotEntitled && err.Reason === NotEntitledReason.LimitReached)
        }
        finally
        {
            rmSync(parent, { recursive: true, force: true })
        }
    })

    it('a client suspend cascades to deny a tenant enrol-hive', async () =>
    {
        const { parent, directory } = await World()
        try
        {
            const statements = new TestEntitlements()
            statements.State(F.ClientId, { State: EntitlementState.Suspended })
            statements.TenantState(TenantA, { Limits: OneHive })
            const gate = new OperatorEntitlementGate(statements, statements, new ClientUsage(directory, { HeldCount: () => 0 }), new ClientLock())
            await assert.rejects(gate.Run({ ClientId: F.ClientId, TenantId: TenantA }, [EntitledOperation.EnrolHive], async () => undefined),
                (err: unknown) => err instanceof CustomerApiError && err.CustomerCode === CustomerErrorCode.NotEntitled && err.Reason === NotEntitledReason.Suspended)
        }
        finally
        {
            rmSync(parent, { recursive: true, force: true })
        }
    })

    it('a just-born tenant with no statement of its own enrols its first hive against the org plan', async () =>
    {
        const { parent, directory } = await World()
        try
        {
            // The ledger has not issued the new tenant its own statement yet; the plan is org-level, so the client/org
            // plan's hives budget governs its first hive rather than refusing it `not-in-plan`.
            const statements = new TestEntitlements()
            statements.State(F.ClientId, { Limits: OrgPlanWithHives })
            statements.TenantState(TenantA, undefined)
            const gate = new OperatorEntitlementGate(statements, statements, new ClientUsage(directory, { HeldCount: () => 0 }), new ClientLock())
            let ran = false
            await gate.Run({ ClientId: F.ClientId, TenantId: TenantA }, [EntitledOperation.EnrolHive], async () => { ran = true })
            assert.equal(ran, true, 'the org plan governs a tenant that has no statement of its own yet')
        }
        finally
        {
            rmSync(parent, { recursive: true, force: true })
        }
    })

    it('the org plan still bounds a statement-less tenant: enrol-hive is refused once the plan hives budget is reached', async () =>
    {
        const { parent, directory } = await World()
        try
        {
            // Tenant A already holds the one hive the org plan allows; a second is refused even with no tenant statement.
            await directory.CreateHive({ id: 'hive-a', tenantId: TenantA, displayName: 'A', cluster: Cluster, registry: Registry })
            const statements = new TestEntitlements()
            statements.State(F.ClientId, { Limits: OrgPlanOneHive })
            statements.TenantState(TenantA, undefined)
            const gate = new OperatorEntitlementGate(statements, statements, new ClientUsage(directory, { HeldCount: () => 0 }), new ClientLock())
            await assert.rejects(gate.Run({ ClientId: F.ClientId, TenantId: TenantA }, [EntitledOperation.EnrolHive], async () => undefined),
                (err: unknown) => err instanceof CustomerApiError && err.CustomerCode === CustomerErrorCode.NotEntitled && err.Reason === NotEntitledReason.LimitReached)
        }
        finally
        {
            rmSync(parent, { recursive: true, force: true })
        }
    })

    it('a statement-less tenant under a client plan that carries no hives budget is unentitled', async () =>
    {
        const { parent, directory } = await World()
        try
        {
            // The fallback is not a weakening: a client/org plan that states no hives budget refuses by default.
            const statements = new TestEntitlements()
            statements.State(F.ClientId, { Limits: F.OneTenant })
            statements.TenantState(TenantA, undefined)
            const gate = new OperatorEntitlementGate(statements, statements, new ClientUsage(directory, { HeldCount: () => 0 }), new ClientLock())
            await assert.rejects(gate.Run({ ClientId: F.ClientId, TenantId: TenantA }, [EntitledOperation.EnrolHive], async () => undefined),
                (err: unknown) => err instanceof CustomerApiError && err.CustomerCode === CustomerErrorCode.NotEntitled && err.Reason === NotEntitledReason.NotInPlan)
        }
        finally
        {
            rmSync(parent, { recursive: true, force: true })
        }
    })

    it('a client the console holds no statement for is unentitled for a tenant enrol-hive', async () =>
    {
        const { parent, directory } = await World()
        try
        {
            const statements = new TestEntitlements()
            statements.State(F.ClientId, undefined)
            statements.TenantState(TenantA, undefined)
            const gate = new OperatorEntitlementGate(statements, statements, new ClientUsage(directory, { HeldCount: () => 0 }), new ClientLock())
            await assert.rejects(gate.Run({ ClientId: F.ClientId, TenantId: TenantA }, [EntitledOperation.EnrolHive], async () => undefined),
                (err: unknown) => err instanceof CustomerApiError && err.CustomerCode === CustomerErrorCode.NotEntitled && err.Reason === NotEntitledReason.NotInPlan)
        }
        finally
        {
            rmSync(parent, { recursive: true, force: true })
        }
    })
})
