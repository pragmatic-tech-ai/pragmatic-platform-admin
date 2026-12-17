import { SqlRecordStore, SqlRecordVersionConflictError } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { EntitlementScope, EntitlementStatements, TenantEntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { EntitlementStatement, IEntitlementSink } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { PlatformAdminDatabase } from '../platform-admin-database.js'
import { PlatformAdminRegistry } from '../platform-admin-database.js'
import type { ClientProjection } from './client-projection.js'
import type { EntitlementRecord } from './entitlement-record.js'
import type { IClientStatements } from './client-statements.js'
import type { ITenantStatements } from './tenant-statements.js'

/** Apply lost the conditional write on every attempt (another writer kept changing the subject's row). */
export class EntitlementSinkContentionError extends Error
{
    private static readonly ErrorName = 'EntitlementSinkContentionError'
    private static readonly MessagePrefix = 'entitlement statement not stored after repeated conflicts: '

    public constructor(subject: string)
    {
        super(EntitlementSinkContentionError.MessagePrefix + subject)
        this.name = EntitlementSinkContentionError.ErrorName
    }
}

/**
 * The console's entitlement sink: the newest statement per scope, each in its own store — client-scope statements
 * (account state + the `tenants` cap) in `records_entitlements` keyed by client id, tenant-scope statements (plan +
 * state + `hives`/`verified-domains`) in `records_tenant_entitlements` keyed by tenant id. The sink routes each
 * statement to its store by {@link EntitlementStatement.Scope}, and keys versioning (the sink interface's `subject`)
 * by {@link EntitlementStatement.Subject}, so a client and a tenant never share a version sequence. A row is written
 * only when it is newer than the stored one, conditionally on the row version read (PutIfVersion), so two writers
 * racing (an outbox retry and a restart) end with the higher version whatever the order. Each stored client-scope
 * statement is projected onto the client record (ClientProjection); opening the sink re-projects every stored
 * client-scope statement, so a crash between the write and the projection cannot leave the record behind. A
 * tenant-scope statement is kept for the per-tenant gate to read ({@link CurrentTenant}); the console derives no
 * record from it here (that is the console UI's concern), so it needs no projection and nothing to heal.
 */
export class SqlEntitlementSink implements IEntitlementSink, IClientStatements, ITenantStatements
{
    private static readonly MaxAttempts = 8
    private static readonly SubjectSeparator = ':'

    private constructor(
        private readonly clientStore: SqlRecordStore<EntitlementRecord>,
        private readonly tenantStore: SqlRecordStore<EntitlementRecord>,
        private readonly projection: ClientProjection,
        private readonly now: () => Date)
    {
    }

    public static async Open(database: PlatformAdminDatabase, projection: ClientProjection, now: () => Date = () => new Date()): Promise<SqlEntitlementSink>
    {
        const clientStore = await SqlRecordStore.Open<EntitlementRecord>(database.Session, PlatformAdminRegistry.Entitlements)
        const tenantStore = await SqlRecordStore.Open<EntitlementRecord>(database.Session, PlatformAdminRegistry.TenantEntitlements)
        const sink = new SqlEntitlementSink(clientStore, tenantStore, projection, now)
        await sink.ProjectAll()
        return sink
    }

    /** The version held for the statement's subject (a `client:<id>` or `tenant:<id>`), or undefined. For a client the
     *  stored statement's version is reported only once the client record is derived from it, so a projection that
     *  failed after its statement was stored is not hidden behind a duplicate: the ledger's retry reaches Apply, which
     *  projects the stored statement again (Project is idempotent). A tenant statement derives no record, so its stored
     *  version is reported as held. */
    public async CurrentVersion(subject: string): Promise<number | undefined>
    {
        const separator = subject.indexOf(SqlEntitlementSink.SubjectSeparator)
        const scope = separator < 0 ? subject : subject.slice(0, separator)
        const id = separator < 0 ? '' : subject.slice(separator + 1)
        if (scope === EntitlementScope.Tenant)
        {
            return (await this.tenantStore.Get(id))?.version
        }
        const stored = (await this.clientStore.Get(id))?.version
        const projected = this.projection.VersionOf(id)
        return stored !== undefined && projected !== undefined && projected >= stored ? stored : projected
    }

    /** The client's newest client-scope statement, or undefined when the console holds none. */
    public async Current(clientId: string): Promise<EntitlementStatement | undefined>
    {
        const record = await this.clientStore.Get(clientId)
        return record === undefined ? undefined : EntitlementStatements.Parse(record.statement)
    }

    /** The tenant's newest tenant-scope statement, or undefined when the console holds none (an unentitled tenant). */
    public async CurrentTenant(tenantId: string): Promise<EntitlementStatement | undefined>
    {
        const record = await this.tenantStore.Get(tenantId)
        return record === undefined ? undefined : EntitlementStatements.Parse(record.statement)
    }

    /** Every stored client-scope statement (the operator's clients view). */
    public async All(): Promise<readonly EntitlementStatement[]>
    {
        return (await this.clientStore.List()).map(record => EntitlementStatements.Parse(record.statement))
    }

    public async Apply(statement: EntitlementStatement): Promise<void>
    {
        if (statement instanceof TenantEntitlementStatement)
        {
            await this.ApplyTo(this.tenantStore, undefined, statement.TenantId, statement)
            return
        }
        await this.ApplyTo(this.clientStore, this.projection, statement.ClientId, statement)
    }

    /** The version-conditional write of one scope's store, projecting the stored statement through `projection` when
     *  one is given (the client-scope store). */
    private async ApplyTo(store: SqlRecordStore<EntitlementRecord>, projection: ClientProjection | undefined, id: string, statement: EntitlementStatement): Promise<void>
    {
        const record: EntitlementRecord = { id, statement: statement.ToJson(), version: statement.Version, receivedAt: this.now().toISOString() }
        for (let attempt = 0; attempt < SqlEntitlementSink.MaxAttempts; attempt++)
        {
            const current = await store.GetVersioned(id)
            if (current !== undefined && current.Record.version >= statement.Version)
            {
                await projection?.Project(EntitlementStatements.Parse(current.Record.statement))
                return
            }
            try
            {
                await store.PutIfVersion(record, current?.Version ?? 0)
            }
            catch (err)
            {
                if (err instanceof SqlRecordVersionConflictError)
                {
                    continue
                }
                throw err
            }
            await projection?.Project(statement)
            return
        }
        throw new EntitlementSinkContentionError(statement.Subject)
    }

    private async ProjectAll(): Promise<void>
    {
        for (const statement of await this.All())
        {
            await this.projection.Project(statement)
        }
    }
}
