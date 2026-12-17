import { ApprovalPreview, ApprovalStatus, AutomationCeiling, type AutomationGate } from '@pragmatic-tech-ai/pragmatic-app-host'
import { GroupApproval, GroupApprovalIds, GroupItem, GroupRequestDigest } from './group-approval.js'
import type { IGroupApprovalRepository } from './group-approval-repository.js'
import { GroupItemOutcome, type GroupExecutionContext, type IGroupActionExecutor, type IGroupActionResolver } from './group-action-dispatch.js'

/** One request line of a group to freeze: the exact method and path (path may carry a query) and the frozen body bytes. */
export interface GroupItemRequest
{
    Method: string
    Path: string
    Body: Buffer | undefined
}

export enum GroupDecisionKind
{
    Queued = 'queued',
    Refused = 'refused',
}

export enum GroupRefuseReason
{
    /** No items, or more than the allowed maximum. */
    Empty = 'empty',
    TooMany = 'too_many',
    /** An item names no governed catalogued mutation, or its own ceiling is the non-delegable wall (`None`). A group can
     *  never carry a `None`-ceiling action. */
    Ceiling = 'ceiling',
    /** An item's action is below its ceiling because the runtime policy lowered it. */
    Setting = 'setting',
    /** The kill switch is off, so nothing is delegable. */
    Disabled = 'disabled',
    /** An item targets the automation-governance surface itself (policy, approvals, groups); never groupable, so a group
     *  can never approve or redeem another group or change policy. */
    Ungoverned = 'ungoverned',
}

export enum GroupConflictReason
{
    NotFound = 'not_found',
    Principal = 'principal',
    Digest = 'digest',
    NotApproved = 'not_approved',
    Used = 'used',
    Expired = 'expired',
}

export interface GroupQueuedDecision
{
    Kind: GroupDecisionKind.Queued
    Group: GroupApproval
}

/** A refusal at freeze time: nothing is queued. `Index` names the offending item (undefined for a whole-group reason). */
export interface GroupRefuseDecision
{
    Kind: GroupDecisionKind.Refused
    Reason: GroupRefuseReason
    Index: number | undefined
    ActionId: string | undefined
    Ceiling: AutomationCeiling | undefined
}

export type GroupQueueDecision = GroupQueuedDecision | GroupRefuseDecision

/** One item's execution record in the group report. */
export interface GroupItemResult
{
    Index: number
    ActionId: string
    Method: string
    Path: string
    Outcome: GroupItemOutcome
    Status: number | undefined
    Error: string | undefined
}

export interface GroupExecutionReport
{
    GroupId: string
    ResolvedBy: string | undefined
    Items: readonly GroupItemResult[]
    Executed: number
    Failed: number
    Skipped: number
}

export enum GroupRedeemKind
{
    Report = 'report',
    Conflict = 'conflict',
}

export interface GroupReportDecision
{
    Kind: GroupRedeemKind.Report
    Report: GroupExecutionReport
}

export interface GroupConflictDecision
{
    Kind: GroupRedeemKind.Conflict
    Reason: GroupConflictReason
}

export type GroupRedeemDecision = GroupReportDecision | GroupConflictDecision

/** The gate's collaborators; one object so later additions never reorder positional arguments. */
export interface GroupApprovalGateOptions
{
    /** The console kind every item of a group runs on (its action ids must all begin with it). */
    Console: string
    /** The most items one group may freeze (default 100). */
    MaxItems?: number
    /** Builds the per-group console link carried in every group view; absent: no link. */
    Links?: { For(id: string): string }
}

/**
 * The group-approval permission decision: freeze an ordered list of catalogued actions under one digest, govern it with
 * one human approval, and redeem it once to execute each action in order. The security invariants, in one place:
 *
 *  - FREEZE: every item must resolve to a governed, catalogued mutation on this console whose own ceiling is NOT `None`
 *    and whose effective level (runtime policy, kill switch, per-action setting) is not `None`; the automation-governance
 *    surface itself is never groupable. A group that would carry anything outside its own ceiling is refused whole,
 *    nothing is queued, and the group can never elevate an action above the level it would have alone.
 *  - ONE APPROVAL: the whole group is Supervised — it always needs the single human decision (approve/refuse), exactly
 *    as one Supervised approval does; an all-Autonomous group still waits for the human.
 *  - ONE-SHOT REDEEM: redemption verifies the group is this principal's, matches the frozen digest, is Approved and
 *    unexpired, then claims a single-use ticket (Consume) before any item runs; a second or concurrent redeem loses
 *    the race and is a conflict. The ticket is restored (kept for a retry) only when the run accomplished nothing
 *    because every attempt failed — a failed run never burns the operator's approval.
 *  - PER-ITEM, NO ROLLBACK: each item is re-checked against the live policy AND its route's own claims guard at
 *    execution and skipped (never elevated) if it is no longer within its ceiling or the redeeming session's roles
 *    would be refused the route; executed items run once, in order, and a failure is reported per item without rolling
 *    back the ones that ran.
 *
 * Execution and audit are the injected executor's; this gate holds no HTTP or audit logic.
 */
export class GroupApprovalGate
{
    private static readonly DefaultMaxItems = 100
    private static readonly OkLow = 200
    private static readonly OkHigh = 300
    private static readonly IdSeparator = '.'
    private static readonly AutomationArea = 'automation'
    private static readonly QueryMark = '?'
    private static readonly EmptyQuery = ''
    private static readonly UnknownErrorName = 'Error'

    public readonly Console: string
    public readonly MaxItems: number
    public readonly Links: { For(id: string): string } | undefined

    public constructor(
        public readonly Groups: IGroupApprovalRepository,
        private readonly resolver: IGroupActionResolver,
        private readonly executor: IGroupActionExecutor,
        private readonly gate: AutomationGate,
        options: GroupApprovalGateOptions)
    {
        this.Console = options.Console
        this.MaxItems = options.MaxItems ?? GroupApprovalGate.DefaultMaxItems
        this.Links = options.Links
    }

    /** The console link of a group, when the gate has links. */
    public LinkFor(group: GroupApproval): string | undefined
    {
        return this.Links?.For(group.Id)
    }

    /** Freeze and queue a group for `principal` (the service client id). Refuses the whole group — queuing nothing — if
     *  any item is outside its own ceiling. */
    public async Queue(principal: string, requests: readonly GroupItemRequest[]): Promise<GroupQueueDecision>
    {
        const G = GroupApprovalGate
        if (requests.length === 0)
        {
            return G.Refuse(GroupRefuseReason.Empty, undefined, undefined, undefined)
        }
        if (requests.length > this.MaxItems)
        {
            return G.Refuse(GroupRefuseReason.TooMany, undefined, undefined, undefined)
        }
        const now = this.gate.Clock()
        const policy = await this.gate.Policies.Load()
        const frozen: GroupItem[] = []
        for (let index = 0; index < requests.length; index++)
        {
            const request = requests[index]
            const [pathname, query] = G.SplitPath(request.Path)
            const resolution = this.resolver.Resolve(request.Method, pathname, query, request.Body)
            if (resolution === undefined)
            {
                return G.Refuse(GroupRefuseReason.Ceiling, index, undefined, undefined)
            }
            if (G.IsGovernanceAction(resolution.ActionId))
            {
                return G.Refuse(GroupRefuseReason.Ungoverned, index, resolution.ActionId, resolution.Ceiling)
            }
            if (resolution.Ceiling === AutomationCeiling.None)
            {
                return G.Refuse(GroupRefuseReason.Ceiling, index, resolution.ActionId, resolution.Ceiling)
            }
            const level = policy.EffectiveLevel(resolution.ActionId, resolution.Ceiling, principal)
            if (level === AutomationCeiling.None)
            {
                const reason = policy.Enabled ? GroupRefuseReason.Setting : GroupRefuseReason.Disabled
                return G.Refuse(reason, index, resolution.ActionId, resolution.Ceiling)
            }
            const preview = ApprovalPreview.Of(request.Body ?? Buffer.alloc(0), resolution.Sensitive)
            frozen.push(new GroupItem(this.Console, resolution.ActionId, request.Method, pathname, query, request.Body, preview))
        }
        const digest = GroupRequestDigest.Of(frozen)
        const group = new GroupApproval(
            GroupApprovalIds.New(), principal, frozen, digest, now,
            new Date(now.getTime() + policy.PendingLifetimeMs), ApprovalStatus.Pending,
            undefined, undefined, undefined, undefined)
        await this.Groups.Create(group, now)
        return { Kind: GroupDecisionKind.Queued, Group: group }
    }

    /**
     * Redeem an approved group for `principal` once, executing each item in order as `actor` (`agent:<id>`). Any binding
     * failure (unknown, wrong principal, digest mismatch, not approved, expired, or already used) is a conflict and runs
     * nothing. On success the single-use ticket is claimed before any item runs, so a concurrent or repeated redeem is
     * a conflict, and each item is executed (or skipped if no longer within its ceiling) and reported. The ticket is
     * restored for a retry only when the group executed nothing and at least one item failed (or execution throws
     * wholesale); a group that did any real work, or that only skipped items, stays spent.
     */
    public async Redeem(principal: string, context: GroupExecutionContext, groupId: string, expectedDigest: string | undefined): Promise<GroupRedeemDecision>
    {
        const G = GroupApprovalGate
        const now = this.gate.Clock()
        const group = await this.Groups.Get(groupId)
        if (group === undefined)
        {
            return G.Conflict(GroupConflictReason.NotFound)
        }
        if (group.Principal !== principal)
        {
            return G.Conflict(GroupConflictReason.Principal)
        }
        if (expectedDigest !== undefined && expectedDigest !== group.Digest)
        {
            return G.Conflict(GroupConflictReason.Digest)
        }
        // Integrity self-check: the stored items must still hash to the frozen digest, so a tampered store cannot run.
        if (GroupRequestDigest.Of(group.Items) !== group.Digest)
        {
            return G.Conflict(GroupConflictReason.Digest)
        }
        const status = group.StatusAt(now)
        if (status === ApprovalStatus.Used)
        {
            return G.Conflict(GroupConflictReason.Used)
        }
        if (status === ApprovalStatus.Expired)
        {
            return G.Conflict(GroupConflictReason.Expired)
        }
        if (status !== ApprovalStatus.Approved)
        {
            return G.Conflict(GroupConflictReason.NotApproved)
        }
        if (!await this.Groups.Consume(groupId, now))
        {
            return G.Conflict(GroupConflictReason.Used)
        }
        // The ticket is claimed (Consumed) before any item runs, so a concurrent or repeated redeem conflicts. After
        // execution, keep it spent when the group did real work (any item executed) or had nothing to do (all skipped —
        // a deliberate policy decision). Restore it (Used → Approved, keeping its expiry) only when the group
        // accomplished nothing because its attempts FAILED, so a failed run never burns the operator's approval and the
        // same group can be retried. A wholesale failure (Execute itself throws) restores too, then propagates — with
        // no rollback, items that already executed are never re-run, so a partially-executed group stays spent.
        let report: GroupExecutionReport
        try
        {
            report = await this.Execute(group, context)
        }
        catch (err)
        {
            await this.Groups.Restore(groupId)
            throw err
        }
        if (report.Executed === 0 && report.Failed > 0)
        {
            await this.Groups.Restore(groupId)
        }
        return { Kind: GroupRedeemKind.Report, Report: report }
    }

    /** Runs each item in order under the live policy, never elevating: an item no longer within its ceiling is skipped. */
    private async Execute(group: GroupApproval, context: GroupExecutionContext): Promise<GroupExecutionReport>
    {
        const G = GroupApprovalGate
        const policy = await this.gate.Policies.Load()
        const results: GroupItemResult[] = []
        for (let index = 0; index < group.Items.length; index++)
        {
            const item = group.Items[index]
            const resolution = this.resolver.Resolve(item.Method, item.Path, item.Query, item.Body)
            const level = resolution === undefined ? AutomationCeiling.None : policy.EffectiveLevel(resolution.ActionId, resolution.Ceiling, group.Principal)
            // Re-check, at execution, both the live ceiling AND the route's own claims guard for the redeeming session;
            // either refusing skips the item (never elevates), never runs it.
            if (resolution === undefined || resolution.Ceiling === AutomationCeiling.None || level === AutomationCeiling.None || G.IsGovernanceAction(resolution.ActionId) || !this.resolver.Permits(item.Method, item.Path, context.Session))
            {
                results.push({ Index: index, ActionId: item.ActionId, Method: item.Method, Path: item.Path, Outcome: GroupItemOutcome.Skipped, Status: undefined, Error: undefined })
                continue
            }
            results.push(await this.RunOne(item, index, context, group.Id))
        }
        return {
            GroupId: group.Id,
            ResolvedBy: group.ResolvedBy,
            Items: results,
            Executed: results.filter(r => r.Outcome === GroupItemOutcome.Executed).length,
            Failed: results.filter(r => r.Outcome === GroupItemOutcome.Failed).length,
            Skipped: results.filter(r => r.Outcome === GroupItemOutcome.Skipped).length,
        }
    }

    private async RunOne(item: GroupItem, index: number, context: GroupExecutionContext, groupId: string): Promise<GroupItemResult>
    {
        const G = GroupApprovalGate
        try
        {
            const execution = await this.executor.Execute(item, context, groupId)
            const ok = execution.Status >= G.OkLow && execution.Status < G.OkHigh
            return { Index: index, ActionId: item.ActionId, Method: item.Method, Path: item.Path, Outcome: ok ? GroupItemOutcome.Executed : GroupItemOutcome.Failed, Status: execution.Status, Error: undefined }
        }
        catch (err)
        {
            return { Index: index, ActionId: item.ActionId, Method: item.Method, Path: item.Path, Outcome: GroupItemOutcome.Failed, Status: undefined, Error: err instanceof Error ? err.name : G.UnknownErrorName }
        }
    }

    /** True for an action id in the automation-governance area (`<console>.automation.*`): never groupable. */
    private static IsGovernanceAction(actionId: string): boolean
    {
        return actionId.split(GroupApprovalGate.IdSeparator)[1] === GroupApprovalGate.AutomationArea
    }

    /** The path split into pathname and (bare, without `?`) query string. */
    private static SplitPath(path: string): [string, string]
    {
        const mark = path.indexOf(GroupApprovalGate.QueryMark)
        if (mark < 0)
        {
            return [path, GroupApprovalGate.EmptyQuery]
        }
        return [path.slice(0, mark), path.slice(mark + 1)]
    }

    private static Refuse(reason: GroupRefuseReason, index: number | undefined, actionId: string | undefined, ceiling: AutomationCeiling | undefined): GroupRefuseDecision
    {
        return { Kind: GroupDecisionKind.Refused, Reason: reason, Index: index, ActionId: actionId, Ceiling: ceiling }
    }

    private static Conflict(reason: GroupConflictReason): GroupConflictDecision
    {
        return { Kind: GroupRedeemKind.Conflict, Reason: reason }
    }
}
