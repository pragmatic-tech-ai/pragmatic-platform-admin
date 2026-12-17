/** One stored entitlement statement: the newest the console accepted for one scope (a client or a tenant), kept in
 *  that scope's own store. */
export type EntitlementRecord = {
    /** The scope's id: the client id in the client-scope store, the tenant id in the tenant-scope store. */
    id: string
    /** The statement's wire form (EntitlementStatement.ToJson). */
    statement: unknown
    /** The statement's own version (not the row version). */
    version: number
    receivedAt: string
}
