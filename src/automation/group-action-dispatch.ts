import type { AutomationCeiling, SessionRecord } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { GroupItem } from './group-approval.js'

/** How one frozen group item executed. */
export enum GroupItemOutcome
{
    /** The console ran the action; `Status` and `Body` are what it answered. */
    Executed = 'executed',
    /** The action was still catalogued and permitted but its handler failed; `Status`/`Error` say how. */
    Failed = 'failed',
    /** The action was skipped without running: it was no longer within its own ceiling at execution time (the kill
     *  switch, a policy change, or a now-`None` ceiling), so the group refused it rather than elevate it. */
    Skipped = 'skipped',
}

/** What a route resolution of a group item found: the catalogued action id and ceiling it maps to, and the top-level
 *  body fields that must be redacted in the operator preview. Undefined when the (method, path) names no governed,
 *  catalogued mutation on this console. */
export interface GroupResolution
{
    ActionId: string
    Ceiling: AutomationCeiling
    Sensitive: readonly string[]
}

/** Resolves a frozen group item's (method, path, body) to its catalogued action on the executing console. Pure lookup;
 *  no state change. The gate layers the runtime policy (effective level, kill switch) on top of the ceiling this gives. */
export interface IGroupActionResolver
{
    Resolve(method: string, pathname: string, query: string, body: Buffer | undefined): GroupResolution | undefined
}

/** The result of running one group item through its console handler. */
export interface GroupItemExecution
{
    Status: number
    Body: unknown
}

/** Who a group redeem runs each item as: the audit subject (`agent:<id>`) and the live service session the handlers
 *  see (so a handler's claim reads and the console's own authorization reflect the true principal). */
export interface GroupExecutionContext
{
    Actor: string
    Session: SessionRecord
}

/** Executes one frozen group item once, as the service principal, through the same handler the route would run, and
 *  audits it as `context.Actor` noting the group id. The gate has already decided the item is approved and within its
 *  ceiling; the executor only runs it and reports the console's answer. A thrown error is a per-item failure, never a
 *  group rollback. */
export interface IGroupActionExecutor
{
    Execute(item: GroupItem, context: GroupExecutionContext, groupId: string): Promise<GroupItemExecution>
}
