import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    ApprovalStatus,
    AutomationCeiling,
    AutomationGate,
    AutomationPolicy,
    InMemoryApprovalRepository,
    InMemoryAutomationPolicyRepository,
    type SessionRecord,
} from '@pragmatic-tech-ai/pragmatic-app-host'
import { GroupRequestDigest, type GroupItem } from '../group-approval.js'
import { InMemoryGroupApprovalRepository } from '../group-approval-repository.js'
import { GroupApprovalGate, GroupConflictReason, GroupDecisionKind, GroupRedeemKind, GroupRefuseReason, type GroupItemRequest } from '../group-approval-gate.js'
import { GroupItemOutcome, type GroupExecutionContext, type GroupItemExecution, type GroupResolution, type IGroupActionExecutor, type IGroupActionResolver } from '../group-action-dispatch.js'

/** A resolver backed by a fixed table of `METHOD path -> resolution`; an unlisted item resolves to undefined. Items in
 *  `refuse` (keyed `METHOD path`) model a route the redeeming session's roles are no longer allowed. */
class FakeResolver implements IGroupActionResolver
{
    public constructor(
        private readonly table: ReadonlyMap<string, GroupResolution>,
        private readonly refuse: ReadonlySet<string> = new Set())
    {
    }

    public Resolve(method: string, pathname: string): GroupResolution | undefined
    {
        return this.table.get(method + ' ' + pathname)
    }

    public Permits(method: string, pathname: string): boolean
    {
        return !this.refuse.has(method + ' ' + pathname)
    }
}

/** An executor that records every run, answers a per-path status (default 200), and throws for paths in `throwOn`. */
class FakeExecutor implements IGroupActionExecutor
{
    public readonly Runs: { Path: string; Actor: string; GroupId: string }[] = []

    public constructor(
        private readonly status: ReadonlyMap<string, number> = new Map(),
        private readonly throwOn: ReadonlySet<string> = new Set())
    {
    }

    public Execute(item: GroupItem, context: GroupExecutionContext, groupId: string): Promise<GroupItemExecution>
    {
        this.Runs.push({ Path: item.Path, Actor: context.Actor, GroupId: groupId })
        if (this.throwOn.has(item.Path))
        {
            return Promise.reject(new Error('boom'))
        }
        return Promise.resolve({ Status: this.status.get(item.Path) ?? 200, Body: { ok: true } })
    }
}

const Console = 'platform'
const Principal = 'coordinator'
const Actor = 'agent:coordinator'

function session(): SessionRecord
{
    return { Subject: Actor } as unknown as SessionRecord
}

function context(): GroupExecutionContext
{
    return { Actor: Actor, Session: session() }
}

function supervised(actionId: string): GroupResolution
{
    return { ActionId: actionId, Ceiling: AutomationCeiling.Supervised, Sensitive: [] }
}

interface Harness
{
    Gate: GroupApprovalGate
    Groups: InMemoryGroupApprovalRepository
    Policies: InMemoryAutomationPolicyRepository
    Executor: FakeExecutor
    Clock: { Now: Date }
}

function harness(resolutions: ReadonlyMap<string, GroupResolution>, executor: FakeExecutor = new FakeExecutor(), refuse: ReadonlySet<string> = new Set()): Harness
{
    const policies = new InMemoryAutomationPolicyRepository()
    const clock = { Now: new Date('2026-01-01T00:00:00.000Z') }
    const automation = new AutomationGate(policies, new InMemoryApprovalRepository(), () => clock.Now)
    const groups = new InMemoryGroupApprovalRepository()
    const gate = new GroupApprovalGate(groups, new FakeResolver(resolutions, refuse), executor, automation, { Console })
    return { Gate: gate, Groups: groups, Policies: policies, Executor: executor, Clock: clock }
}

const delTenantA: GroupItemRequest = { Method: 'DELETE', Path: '/api/tenants/a', Body: undefined }
const delTenantB: GroupItemRequest = { Method: 'DELETE', Path: '/api/tenants/b', Body: undefined }
const delTenantC: GroupItemRequest = { Method: 'DELETE', Path: '/api/tenants/c', Body: undefined }

function tenantTable(): Map<string, GroupResolution>
{
    return new Map([
        ['DELETE /api/tenants/a', supervised('platform.tenant.delete')],
        ['DELETE /api/tenants/b', supervised('platform.tenant.delete')],
        ['DELETE /api/tenants/c', supervised('platform.tenant.delete')],
    ])
}

/** Queue a group, approve it as a human, and return its id. */
async function queueAndApprove(h: Harness, requests: readonly GroupItemRequest[]): Promise<string>
{
    const decision = await h.Gate.Queue(Principal, requests)
    assert.equal(decision.Kind, GroupDecisionKind.Queued)
    const id = decision.Kind === GroupDecisionKind.Queued ? decision.Group.Id : ''
    const policy = await h.Policies.Load()
    const ticketExpiresAt = new Date(h.Clock.Now.getTime() + policy.TicketLifetimeMs)
    assert.equal(await h.Groups.Resolve(id, ApprovalStatus.Approved, 'owner@example.test', undefined, ticketExpiresAt, h.Clock.Now), true)
    return id
}

test('a group freezes its ordered items under one stable digest', async () =>
{
    const h = harness(tenantTable())
    const decision = await h.Gate.Queue(Principal, [delTenantA, delTenantB, delTenantC])
    assert.equal(decision.Kind, GroupDecisionKind.Queued)
    if (decision.Kind !== GroupDecisionKind.Queued)
    {
        return
    }
    assert.equal(decision.Group.Items.length, 3)
    assert.equal(decision.Group.Stored, ApprovalStatus.Pending)
    // The stored digest is exactly the digest over the frozen items.
    assert.equal(decision.Group.Digest, GroupRequestDigest.Of(decision.Group.Items))
})

test('the digest is order-sensitive: a reordered set is a different group digest', () =>
{
    const item = (path: string): GroupItem => ({ Console, ActionId: 'platform.tenant.delete', Method: 'DELETE', Path: path, Query: '', Body: undefined, Preview: '<0 bytes>' } as unknown as GroupItem)
    const forward = GroupRequestDigest.Of([item('/api/tenants/a'), item('/api/tenants/b')])
    const reversed = GroupRequestDigest.Of([item('/api/tenants/b'), item('/api/tenants/a')])
    assert.notEqual(forward, reversed)
})

test('a None-ceiling action is refused from a group and nothing is queued', async () =>
{
    const table = tenantTable()
    table.set('POST /api/operators/x/password-reset', { ActionId: 'platform.operators.password-reset', Ceiling: AutomationCeiling.None, Sensitive: [] })
    const h = harness(table)
    const decision = await h.Gate.Queue(Principal, [delTenantA, { Method: 'POST', Path: '/api/operators/x/password-reset', Body: undefined }])
    assert.equal(decision.Kind, GroupDecisionKind.Refused)
    if (decision.Kind === GroupDecisionKind.Refused)
    {
        assert.equal(decision.Reason, GroupRefuseReason.Ceiling)
        assert.equal(decision.Index, 1)
    }
    assert.equal((await h.Groups.List(undefined, h.Clock.Now, 10)).length, 0)
})

test('an item naming no governed route is refused', async () =>
{
    const h = harness(tenantTable())
    const decision = await h.Gate.Queue(Principal, [{ Method: 'GET', Path: '/api/unknown', Body: undefined }])
    assert.equal(decision.Kind, GroupDecisionKind.Refused)
    if (decision.Kind === GroupDecisionKind.Refused)
    {
        assert.equal(decision.Reason, GroupRefuseReason.Ceiling)
    }
})

test('the automation-governance surface itself is never groupable', async () =>
{
    const table = tenantTable()
    table.set('POST /api/automation/groups/g/redeem', { ActionId: 'platform.automation.group-redeem', Ceiling: AutomationCeiling.Autonomous, Sensitive: [] })
    const h = harness(table)
    const decision = await h.Gate.Queue(Principal, [{ Method: 'POST', Path: '/api/automation/groups/g/redeem', Body: undefined }])
    assert.equal(decision.Kind, GroupDecisionKind.Refused)
    if (decision.Kind === GroupDecisionKind.Refused)
    {
        assert.equal(decision.Reason, GroupRefuseReason.Ungoverned)
    }
})

test('the kill switch refuses a queue (nothing is delegable)', async () =>
{
    const h = harness(tenantTable())
    await h.Policies.Save(new AutomationPolicy(false, [], 1000, 1000, undefined, undefined))
    const decision = await h.Gate.Queue(Principal, [delTenantA])
    assert.equal(decision.Kind, GroupDecisionKind.Refused)
    if (decision.Kind === GroupDecisionKind.Refused)
    {
        assert.equal(decision.Reason, GroupRefuseReason.Disabled)
    }
})

test('an empty group is refused', async () =>
{
    const h = harness(tenantTable())
    const decision = await h.Gate.Queue(Principal, [])
    assert.equal(decision.Kind, GroupDecisionKind.Refused)
    if (decision.Kind === GroupDecisionKind.Refused)
    {
        assert.equal(decision.Reason, GroupRefuseReason.Empty)
    }
})

test('one approval redeems once, executing each item in order, then a re-redeem is a conflict', async () =>
{
    const h = harness(tenantTable())
    const id = await queueAndApprove(h, [delTenantA, delTenantB, delTenantC])
    const first = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(first.Kind, GroupRedeemKind.Report)
    if (first.Kind === GroupRedeemKind.Report)
    {
        assert.equal(first.Report.Executed, 3)
        assert.equal(first.Report.Failed, 0)
        assert.equal(first.Report.Skipped, 0)
        assert.deepEqual(first.Report.Items.map(r => r.Outcome), [GroupItemOutcome.Executed, GroupItemOutcome.Executed, GroupItemOutcome.Executed])
    }
    // Executed once each, in order, as the agent.
    assert.deepEqual(h.Executor.Runs.map(r => r.Path), ['/api/tenants/a', '/api/tenants/b', '/api/tenants/c'])
    assert.ok(h.Executor.Runs.every(r => r.Actor === Actor && r.GroupId === id))
    // A second redeem is refused and runs nothing more.
    const second = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(second.Kind, GroupRedeemKind.Conflict)
    if (second.Kind === GroupRedeemKind.Conflict)
    {
        assert.equal(second.Reason, GroupConflictReason.Used)
    }
    assert.equal(h.Executor.Runs.length, 3)
})

test('partial failures are reported per item and never roll back the ones that ran', async () =>
{
    const executor = new FakeExecutor(new Map([['/api/tenants/b', 409]]), new Set(['/api/tenants/c']))
    const h = harness(tenantTable(), executor)
    const id = await queueAndApprove(h, [delTenantA, delTenantB, delTenantC])
    const decision = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(decision.Kind, GroupRedeemKind.Report)
    if (decision.Kind === GroupRedeemKind.Report)
    {
        assert.equal(decision.Report.Executed, 1)
        assert.equal(decision.Report.Failed, 2)
        assert.equal(decision.Report.Items[0].Outcome, GroupItemOutcome.Executed)
        assert.equal(decision.Report.Items[1].Outcome, GroupItemOutcome.Failed)
        assert.equal(decision.Report.Items[1].Status, 409)
        assert.equal(decision.Report.Items[2].Outcome, GroupItemOutcome.Failed)
        assert.equal(decision.Report.Items[2].Error, 'Error')
    }
    // All three were attempted in order (no rollback, no early stop).
    assert.equal(executor.Runs.length, 3)
})

test('a group whose every attempt fails keeps the approval, so the same group can be retried', async () =>
{
    // All three items fail (none executed): the operator's approval must not be burned.
    const status = new Map([['/api/tenants/a', 500], ['/api/tenants/b', 500], ['/api/tenants/c', 500]])
    const executor = new FakeExecutor(status)
    const h = harness(tenantTable(), executor)
    const id = await queueAndApprove(h, [delTenantA, delTenantB, delTenantC])
    const first = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(first.Kind, GroupRedeemKind.Report)
    if (first.Kind === GroupRedeemKind.Report)
    {
        assert.equal(first.Report.Executed, 0)
        assert.equal(first.Report.Failed, 3)
    }
    assert.equal(executor.Runs.length, 3)
    // Nothing executed and attempts failed → the ticket is restored to Approved, not burned.
    assert.equal((await h.Groups.Get(id))?.Stored, ApprovalStatus.Approved)
    // The same group redeems again; this time the downstream succeeds and the group commits (spent).
    status.clear()
    const retry = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(retry.Kind, GroupRedeemKind.Report)
    if (retry.Kind === GroupRedeemKind.Report)
    {
        assert.equal(retry.Report.Executed, 3)
    }
    assert.equal(executor.Runs.length, 6)
    assert.equal((await h.Groups.Get(id))?.Stored, ApprovalStatus.Used)
})

test('a partially-executed group stays spent — a retry cannot re-run the executed item', async () =>
{
    const executor = new FakeExecutor(new Map([['/api/tenants/b', 409]]))
    const h = harness(tenantTable(), executor)
    const id = await queueAndApprove(h, [delTenantA, delTenantB])
    const first = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(first.Kind, GroupRedeemKind.Report)
    if (first.Kind === GroupRedeemKind.Report)
    {
        assert.equal(first.Report.Executed, 1)
        assert.equal(first.Report.Failed, 1)
    }
    // One item executed → the group did real work, so it stays spent even though one item failed.
    assert.equal((await h.Groups.Get(id))?.Stored, ApprovalStatus.Used)
    const second = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(second.Kind, GroupRedeemKind.Conflict)
    if (second.Kind === GroupRedeemKind.Conflict)
    {
        assert.equal(second.Reason, GroupConflictReason.Used)
    }
    assert.equal(executor.Runs.length, 2)
})

test('an all-skipped group stays spent — a skip is a policy decision, not a failure', async () =>
{
    const h = harness(tenantTable())
    const id = await queueAndApprove(h, [delTenantA, delTenantB])
    // Pin tenant.delete to None for everyone after approval: every item is skipped at execution.
    await h.Policies.Save(new AutomationPolicy(true, [{ ActionId: 'platform.tenant.delete', Principal: AutomationPolicy.StarPrincipal, Level: AutomationCeiling.None }], 86_400_000, 86_400_000, undefined, undefined))
    const decision = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(decision.Kind, GroupRedeemKind.Report)
    if (decision.Kind === GroupRedeemKind.Report)
    {
        assert.equal(decision.Report.Executed, 0)
        assert.equal(decision.Report.Failed, 0)
        assert.equal(decision.Report.Skipped, 2)
    }
    // Nothing failed → the approval is consumed (not restored); a second redeem conflicts.
    assert.equal((await h.Groups.Get(id))?.Stored, ApprovalStatus.Used)
    const second = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(second.Kind, GroupRedeemKind.Conflict)
})

test('redeem of a not-yet-approved group is a conflict and runs nothing', async () =>
{
    const h = harness(tenantTable())
    const decision = await h.Gate.Queue(Principal, [delTenantA])
    const id = decision.Kind === GroupDecisionKind.Queued ? decision.Group.Id : ''
    const redeem = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(redeem.Kind, GroupRedeemKind.Conflict)
    if (redeem.Kind === GroupRedeemKind.Conflict)
    {
        assert.equal(redeem.Reason, GroupConflictReason.NotApproved)
    }
    assert.equal(h.Executor.Runs.length, 0)
})

test('redeem by the wrong principal is a conflict', async () =>
{
    const h = harness(tenantTable())
    const id = await queueAndApprove(h, [delTenantA])
    const redeem = await h.Gate.Redeem('someone-else', context(), id, undefined)
    assert.equal(redeem.Kind, GroupRedeemKind.Conflict)
    if (redeem.Kind === GroupRedeemKind.Conflict)
    {
        assert.equal(redeem.Reason, GroupConflictReason.Principal)
    }
})

test('a digest mismatch on redeem is a conflict', async () =>
{
    const h = harness(tenantTable())
    const id = await queueAndApprove(h, [delTenantA])
    const redeem = await h.Gate.Redeem(Principal, context(), id, 'not-the-digest')
    assert.equal(redeem.Kind, GroupRedeemKind.Conflict)
    if (redeem.Kind === GroupRedeemKind.Conflict)
    {
        assert.equal(redeem.Reason, GroupConflictReason.Digest)
    }
})

test('an item that fell below its ceiling since approval is skipped at execution, never elevated', async () =>
{
    const h = harness(tenantTable())
    const id = await queueAndApprove(h, [delTenantA, delTenantB])
    // After approval, pin tenant.delete to None for everyone: the per-action policy still applies at execution.
    await h.Policies.Save(new AutomationPolicy(true, [{ ActionId: 'platform.tenant.delete', Principal: AutomationPolicy.StarPrincipal, Level: AutomationCeiling.None }], 86_400_000, 86_400_000, undefined, undefined))
    const decision = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(decision.Kind, GroupRedeemKind.Report)
    if (decision.Kind === GroupRedeemKind.Report)
    {
        assert.equal(decision.Report.Executed, 0)
        assert.equal(decision.Report.Skipped, 2)
    }
    assert.equal(h.Executor.Runs.length, 0)
})

test('an item whose route the redeeming session is no longer allowed is skipped, never run', async () =>
{
    // The second item's route authorizer refuses this session: it must be skipped (never elevated), not executed.
    const h = harness(tenantTable(), new FakeExecutor(), new Set(['DELETE /api/tenants/b']))
    const id = await queueAndApprove(h, [delTenantA, delTenantB])
    const decision = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(decision.Kind, GroupRedeemKind.Report)
    if (decision.Kind === GroupRedeemKind.Report)
    {
        assert.equal(decision.Report.Executed, 1)
        assert.equal(decision.Report.Skipped, 1)
        assert.equal(decision.Report.Items[0].Outcome, GroupItemOutcome.Executed)
        assert.equal(decision.Report.Items[1].Outcome, GroupItemOutcome.Skipped)
    }
    assert.deepEqual(h.Executor.Runs.map(r => r.Path), ['/api/tenants/a'])
})

test('an expired (unredeemed) approval is a conflict', async () =>
{
    const h = harness(tenantTable())
    const id = await queueAndApprove(h, [delTenantA])
    // Move the clock past the ticket lifetime.
    const policy = await h.Policies.Load()
    h.Clock.Now = new Date(h.Clock.Now.getTime() + policy.TicketLifetimeMs + 1)
    const decision = await h.Gate.Redeem(Principal, context(), id, undefined)
    assert.equal(decision.Kind, GroupRedeemKind.Conflict)
    if (decision.Kind === GroupRedeemKind.Conflict)
    {
        assert.equal(decision.Reason, GroupConflictReason.Expired)
    }
})
