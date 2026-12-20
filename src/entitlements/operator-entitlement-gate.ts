import { EntitledOperations, EntitlementDecision, EntitlementScope, EntitlementState, TenantEntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { EntitledOperation, EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { CustomerApiError, CustomerErrorCode, CustomerErrorCodes } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { ClientLock } from '../customer/client-lock.js'
import type { ClientUsage, ReservationEntry } from '../customer/client-usage.js'
import type { IClientStatements } from './client-statements.js'
import type { ITenantStatements } from './tenant-statements.js'

/** What the operator's clients view shows of a client's statement: its account state and its client-wide `tenants`
 *  cap (a plan belongs to each tenant, not the client), never a price. */
export type ClientEntitlementSummary = {
    state: string
    limits: Record<string, number>
    version: number
    issuedAt: string
    admins: Array<{ issuer: string; subject: string; email: string }>
}

/** What the operator's tenant view shows of a tenant's statement: its plan, its own state and its
 *  `hives`/`verified-domains` budget (never a price). */
export type TenantEntitlementSummary = {
    planId: string
    state: string
    limits: Record<string, number>
    version: number
    issuedAt: string
}

/** Which client and, for tenant-scope operations, which tenant an operator's gated work is for. */
export type GateContext = {
    ClientId: string
    /** Required when the operations include a tenant-scope one (`enrol-hive`, `verify-email-domain`). */
    TenantId?: string
}

/** A tenant-scope operation was asked for without the tenant it is counted against. */
export class MissingTenantScopeError extends Error
{
    private static readonly ErrorName = 'MissingTenantScopeError'
    private static readonly MessagePrefix = 'a tenant-scope operation needs a TenantId: '

    public constructor(operation: EntitledOperation)
    {
        super(MissingTenantScopeError.MessagePrefix + operation)
        this.name = MissingTenantScopeError.ErrorName
    }
}

/**
 * The operator side's entitlement check, in the two-scope model: `create-tenant` is decided against the client's
 * client-scope statement (its `tenants` cap) at the client's current tenant count; `enrol-hive` and
 * `verify-email-domain` are decided against a `hives`/`verified-domains` budget — the tenant's own tenant-scope
 * statement when the ledger has issued one, otherwise the client/org plan's budget (the plan is org-level, so a
 * just-born tenant with no statement of its own is judged against the org plan, not refused for a statement it does
 * not have yet) — at that tenant's current usage, and additionally require the client's statement to be non-suspended
 * (a client-level hold cascades to every tenant). An operator creating a tenant or a hive for a client passes the same
 * decision as the client's own admins. A client-scope decision and reservation are taken in the client's ClientLock
 * section; a tenant-scope one in the tenant's; a call spanning both nests client then tenant. The operator's work (an
 * IdP set-up, a provisioning: slow) runs after the section, outside the lock, and the reservation is released when the
 * work ends, so the customer API never waits on an operator's provisioning and a concurrent decision still counts it.
 * A scope the console holds no statement for allows nothing (deny by default, `not-in-plan`). A refusal is the 403
 * `not-entitled` problem with its reason. Without statements or usage (a console composed without them) every gated
 * operation is refused.
 */
export class OperatorEntitlementGate
{
    public constructor(
        private readonly clientStatements: IClientStatements | undefined,
        private readonly tenantStatements: ITenantStatements | undefined,
        private readonly usage: ClientUsage | undefined,
        private readonly lock: ClientLock = new ClientLock())
    {
    }

    /** A gate that refuses every gated operation (a console without the ledger's statements). */
    public static DenyAll(): OperatorEntitlementGate
    {
        return new OperatorEntitlementGate(undefined, undefined, undefined)
    }

    /** Runs `work` once every operation is allowed: each decided and reserved in its scope's lock section (a client's
     *  for `create-tenant`, a tenant's for the rest), the work itself after the section, the reservation released when
     *  it ends. */
    public async Run<T>(context: GateContext, operations: readonly EntitledOperation[], work: () => Promise<T>): Promise<T>
    {
        const tenantId = OperatorEntitlementGate.TenantScopeOf(context, operations)
        const keys: string[] = []
        if (operations.some(operation => EntitledOperations.ScopeOf(operation) === EntitlementScope.Client))
        {
            keys.push(context.ClientId)
        }
        if (tenantId !== undefined)
        {
            keys.push(tenantId)
        }
        const reservation = await this.WithLocks(keys, () => this.DecideAndReserve(context, operations, tenantId))
        try
        {
            return await work()
        }
        finally
        {
            reservation.Release()
        }
    }

    /** The client's statement summary for the operator, or undefined when the console holds none. */
    public async Summary(clientId: string): Promise<ClientEntitlementSummary | undefined>
    {
        const statement = await this.clientStatements?.Current(clientId)
        return statement === undefined ? undefined : OperatorEntitlementGate.SummaryOf(statement)
    }

    /** The tenant's statement summary for the operator (its plan, state and budget), or undefined when the console
     *  holds none (an unentitled tenant). */
    public async TenantSummary(tenantId: string): Promise<TenantEntitlementSummary | undefined>
    {
        const statement = await this.tenantStatements?.CurrentTenant(tenantId)
        return statement === undefined ? undefined : OperatorEntitlementGate.TenantSummaryOf(statement)
    }

    /** The tenant id a tenant-scope operation needs, or undefined when none of the operations is tenant-scope. */
    private static TenantScopeOf(context: GateContext, operations: readonly EntitledOperation[]): string | undefined
    {
        const tenantOp = operations.find(operation => EntitledOperations.ScopeOf(operation) === EntitlementScope.Tenant)
        if (tenantOp === undefined)
        {
            return undefined
        }
        if (context.TenantId === undefined)
        {
            throw new MissingTenantScopeError(tenantOp)
        }
        return context.TenantId
    }

    private async DecideAndReserve(context: GateContext, operations: readonly EntitledOperation[], tenantId: string | undefined): Promise<{ Release: () => void }>
    {
        const entries: ReservationEntry[] = []
        for (const operation of operations)
        {
            if (EntitledOperations.ScopeOf(operation) === EntitlementScope.Client)
            {
                await this.RequireClientScope(context.ClientId, operation)
                entries.push({ Operation: operation, ScopeId: context.ClientId })
            }
            else
            {
                await this.RequireTenantScope(context.ClientId, tenantId as string, operation)
                entries.push({ Operation: operation, ScopeId: tenantId as string })
            }
        }
        return (this.usage as ClientUsage).Reserve(entries)
    }

    /** A client-scope operation (`create-tenant`): the client's cap at its current tenant count. */
    private async RequireClientScope(clientId: string, operation: EntitledOperation): Promise<void>
    {
        const statement = await this.clientStatements?.Current(clientId)
        const decision = statement === undefined || this.usage === undefined
            ? EntitlementDecision.NotInPlan
            : statement.Entitlement.Decide(operation, await this.usage.Of(clientId, operation))
        OperatorEntitlementGate.Admit(decision)
    }

    /** A tenant-scope operation (`enrol-hive`/`verify-email-domain`): the budget at the tenant's current usage, and the
     *  client's statement must be non-suspended (the client-level hold cascades). The plan is org/client-level, so the
     *  budget is the tenant's own statement when the ledger has issued one and otherwise the client/org plan — a
     *  just-born tenant (no statement of its own yet) is judged against the org plan, not refused `not-in-plan` for a
     *  per-tenant statement it does not have. A client whose plan carries no such budget still refuses by default. */
    private async RequireTenantScope(clientId: string, tenantId: string, operation: EntitledOperation): Promise<void>
    {
        const client = await this.clientStatements?.Current(clientId)
        if (client === undefined || this.usage === undefined)
        {
            OperatorEntitlementGate.Admit(EntitlementDecision.NotInPlan)
            return
        }
        if (client.State === EntitlementState.Suspended)
        {
            OperatorEntitlementGate.Admit(EntitlementDecision.Suspended)
            return
        }
        // The plan is org/client-level: a tenant's own statement refines it once the ledger has issued one; until then
        // the client/org plan (which carries the hives/verified-domains budget too) governs, so a just-born tenant can
        // enrol its first hive. A client plan that carries no such budget still yields `not-in-plan` by default.
        const tenant = await this.tenantStatements?.CurrentTenant(tenantId)
        const entitlement = tenant?.Entitlement ?? client.Entitlement
        const decision = entitlement.Decide(operation, await this.usage.Of(tenantId, operation))
        OperatorEntitlementGate.Admit(decision)
    }

    private static Admit(decision: EntitlementDecision): void
    {
        if (decision !== EntitlementDecision.Allowed)
        {
            throw new CustomerApiError(CustomerErrorCode.NotEntitled, CustomerErrorCodes.ReasonOf(decision))
        }
    }

    private WithLocks<T>(keys: readonly string[], work: () => Promise<T>): Promise<T>
    {
        return keys.reduceRight<() => Promise<T>>((inner, key) => () => this.lock.Run(key, inner), work)()
    }

    private static SummaryOf(statement: EntitlementStatement): ClientEntitlementSummary
    {
        return {
            state: statement.State,
            limits: statement.Limits.ToJson(),
            version: statement.Version,
            issuedAt: statement.IssuedAt.toISOString(),
            admins: statement.Admins.map(admin => ({ issuer: admin.Issuer, subject: admin.Subject, email: admin.Email })),
        }
    }

    private static TenantSummaryOf(statement: EntitlementStatement): TenantEntitlementSummary
    {
        return {
            planId: statement instanceof TenantEntitlementStatement ? statement.PlanId : '',
            state: statement.State,
            limits: statement.Limits.ToJson(),
            version: statement.Version,
            issuedAt: statement.IssuedAt.toISOString(),
        }
    }
}
