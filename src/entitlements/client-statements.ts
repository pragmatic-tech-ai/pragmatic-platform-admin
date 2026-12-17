import type { EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'

/** Where the console reads a client's newest entitlement statement (SqlEntitlementSink in production). A client-scope
 *  statement carries the client's account state and its client-wide `tenants` cap, and gates `create-tenant`. */
export interface IClientStatements
{
    /** The client's newest statement, or undefined when the console holds none. */
    Current(clientId: string): Promise<EntitlementStatement | undefined>
}
