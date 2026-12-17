import type { EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { ClientLock } from '../customer/client-lock.js'
import { ClientUsage } from '../customer/client-usage.js'
import type { IClientStatements } from '../entitlements/client-statements.js'
import type { ITenantStatements } from '../entitlements/tenant-statements.js'
import { OperatorEntitlementGate } from '../entitlements/operator-entitlement-gate.js'
import { EntitlementSamples, type SampleStatementOptions } from '../entitlements/tests/entitlement-samples.js'
import type { PlatformDirectory } from '../platform-directory.js'

/**
 * Statements for the operator-side tests, in both scopes: every client and every tenant is active with generous
 * limits unless a test states another statement for it (`State` / `TenantState`, or `undefined` for none), so the
 * tests that are not about entitlements create tenants and hives as before.
 */
export class TestEntitlements implements IClientStatements, ITenantStatements
{
    public static readonly GenerousLimits: Readonly<Record<string, number>> = { 'tenants': 1000, 'hives': 1000, 'verified-domains': 1000 }
    private readonly clients = new Map<string, EntitlementStatement | undefined>()
    private readonly tenants = new Map<string, EntitlementStatement | undefined>()

    /** The operator gate over these statements (both scopes) and the directory's usage. */
    public static Gate(directory: PlatformDirectory, statements: TestEntitlements = new TestEntitlements()): OperatorEntitlementGate
    {
        return new OperatorEntitlementGate(statements, statements, new ClientUsage(directory, { HeldCount: () => 0 }), new ClientLock())
    }

    /** Overrides one client's client-scope statement (undefined: the console holds none for it). */
    public State(clientId: string, options: SampleStatementOptions | undefined): void
    {
        this.clients.set(clientId, options === undefined ? undefined : EntitlementSamples.Statement(1, { ...options, ClientId: clientId }))
    }

    /** Overrides one tenant's tenant-scope statement (undefined: the console holds none for it, so it is unentitled). */
    public TenantState(tenantId: string, options: SampleStatementOptions | undefined): void
    {
        this.tenants.set(tenantId, options === undefined ? undefined : EntitlementSamples.TenantStatement(1, { ...options, TenantId: tenantId }))
    }

    public async Current(clientId: string): Promise<EntitlementStatement | undefined>
    {
        if (this.clients.has(clientId))
        {
            return this.clients.get(clientId)
        }
        return EntitlementSamples.Statement(1, { ClientId: clientId, Limits: TestEntitlements.GenerousLimits })
    }

    public async CurrentTenant(tenantId: string): Promise<EntitlementStatement | undefined>
    {
        if (this.tenants.has(tenantId))
        {
            return this.tenants.get(tenantId)
        }
        return EntitlementSamples.TenantStatement(1, { TenantId: tenantId, Limits: TestEntitlements.GenerousLimits })
    }
}
