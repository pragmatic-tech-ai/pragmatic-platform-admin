import { CentralLoginSubject, ClientEntitlementStatement, ClientKind, EntitlementLimits, EntitlementState, EntitlementStatement, TenantEntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { ISqlSession } from '@pragmatic-tech-ai/todl'
import { ClientRegistry } from '../../client-registry.js'
import { PlatformAdminDatabase, PlatformAdminRegistry } from '../../platform-admin-database.js'

/** What a sample statement may differ in. */
export interface SampleStatementOptions
{
    ClientId?: string
    TenantId?: string
    PlanId?: string
    ClientName?: string
    ClientKind?: ClientKind
    State?: EntitlementState
    Limits?: Record<string, number>
    IssuedAt?: Date
    Admins?: readonly CentralLoginSubject[]
}

/** Statements for the entitlement and customer tests, in both scopes. */
export class EntitlementSamples
{
    public static readonly ClientId = 'acme'
    public static readonly TenantId = 'acme-primary'
    public static readonly ClientName = 'Acme Ltd'
    public static readonly Issuer = 'https://login.pragmatic-tech.ai/realms/central'
    public static readonly AdminSubject = 'gip-admin-1'
    public static readonly AdminEmail = 'admin@acme.test'
    public static readonly PlanId = 'starter'
    public static readonly IssuedAt = new Date('2026-11-20T10:00:00.000Z')
    /** The sample carries every gated limit so a client statement has a `tenants` cap and a tenant statement a
     *  `hives`/`verified-domains` budget; a scope's gate reads only the limits of its own scope. */
    public static readonly DefaultLimits: Readonly<Record<string, number>> = { 'tenants': 1, 'hives': 1, 'verified-domains': 1 }

    public static Admin(): CentralLoginSubject
    {
        return CentralLoginSubject.Of(EntitlementSamples.Issuer, EntitlementSamples.AdminSubject, EntitlementSamples.AdminEmail)
    }

    /** The IEntitlementSink subject (`client:<id>`) of a client-scope statement. */
    public static ClientSubject(clientId: string = EntitlementSamples.ClientId): string
    {
        return EntitlementSamples.Statement(1, { ClientId: clientId }).Subject
    }

    /** The IEntitlementSink subject (`tenant:<id>`) of a tenant-scope statement. */
    public static TenantSubject(tenantId: string = EntitlementSamples.TenantId): string
    {
        return EntitlementSamples.TenantStatement(1, { TenantId: tenantId }).Subject
    }

    /** A client-scope statement (account state + the `tenants` cap). */
    public static Statement(version: number, options: SampleStatementOptions = {}): EntitlementStatement
    {
        const S = EntitlementSamples
        return ClientEntitlementStatement.Create({
            ClientId: options.ClientId ?? S.ClientId,
            ClientKind: options.ClientKind ?? ClientKind.Organisation,
            ClientName: options.ClientName ?? S.ClientName,
            Admins: options.Admins ?? [S.Admin()],
            Limits: EntitlementLimits.Of(options.Limits ?? S.DefaultLimits),
            State: options.State ?? EntitlementState.Active,
            Version: version,
            IssuedAt: options.IssuedAt ?? S.IssuedAt,
        })
    }

    /** A tenant-scope statement (the tenant's plan, state and `hives`/`verified-domains` budget). */
    public static TenantStatement(version: number, options: SampleStatementOptions = {}): TenantEntitlementStatement
    {
        const S = EntitlementSamples
        return TenantEntitlementStatement.Create({
            ClientId: options.ClientId ?? S.ClientId,
            TenantId: options.TenantId ?? S.TenantId,
            PlanId: options.PlanId ?? S.PlanId,
            ClientKind: options.ClientKind ?? ClientKind.Organisation,
            ClientName: options.ClientName ?? S.ClientName,
            Admins: options.Admins ?? [S.Admin()],
            Limits: EntitlementLimits.Of(options.Limits ?? S.DefaultLimits),
            State: options.State ?? EntitlementState.Active,
            Version: version,
            IssuedAt: options.IssuedAt ?? S.IssuedAt,
        })
    }

    /** The database and a loaded client registry over one session. */
    public static async Open(session: ISqlSession): Promise<{ Database: PlatformAdminDatabase; Clients: ClientRegistry }>
    {
        const database = PlatformAdminDatabase.Over(session)
        const clients = new ClientRegistry(await database.Map(PlatformAdminRegistry.Clients))
        await clients.Load()
        return { Database: database, Clients: clients }
    }
}
