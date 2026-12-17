import type { EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'

/** Where the console reads a tenant's newest entitlement statement (SqlEntitlementSink in production). A tenant-scope
 *  statement carries the tenant's plan, its own state and its `hives`/`verified-domains` budget. */
export interface ITenantStatements
{
    /** The tenant's newest statement, or undefined when the console holds none (an unentitled tenant). */
    CurrentTenant(tenantId: string): Promise<EntitlementStatement | undefined>
}
