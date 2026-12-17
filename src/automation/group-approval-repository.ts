import { ApprovalStatus } from '@pragmatic-tech-ai/pragmatic-app-host'
import { GroupApproval } from './group-approval.js'

/** Storage of queued group approvals. Resolve, Consume and Restore are conditional and atomic, exactly as the
 *  single-approval repository, so one human decision and one single-use redeem can never race into two. */
export interface IGroupApprovalRepository
{
    /** Stores the group and prunes rows submitted more than 90 days before now. */
    Create(group: GroupApproval, now: Date): Promise<void>
    Get(id: string): Promise<GroupApproval | undefined>
    /** Newest first; the status filter applies to the derived status at now. With `principal`, only the groups that
     *  principal submitted (a service principal's own list). */
    List(status: ApprovalStatus | undefined, now: Date, limit: number, principal?: string): Promise<readonly GroupApproval[]>
    /** True only if the group was Pending and unexpired. */
    Resolve(id: string, outcome: ApprovalStatus.Approved | ApprovalStatus.Refused, actor: string, reason: string | undefined, ticketExpiresAt: Date | undefined, now: Date): Promise<boolean>
    /** Single use: true on exactly one call for an Approved group whose ticket is live. Claims the ticket (Approved →
     *  Used) before the group runs, so a concurrent or repeated redeem loses the race. */
    Consume(id: string, now: Date): Promise<boolean>
    /** Un-spends a redeem that accomplished nothing (Used → Approved), keeping the original ticket expiry so the same
     *  group can be retried without a new human decision. True only if the group was Used. */
    Restore(id: string): Promise<boolean>
}

/** Process-local group-approval storage, for tests and single-process tools only. */
export class InMemoryGroupApprovalRepository implements IGroupApprovalRepository
{
    private static readonly DuplicateIdMessage = 'Duplicate group approval id: '

    private readonly rows = new Map<string, GroupApproval>()

    public Create(group: GroupApproval, now: Date): Promise<void>
    {
        if (this.rows.has(group.Id))
        {
            return Promise.reject(new Error(InMemoryGroupApprovalRepository.DuplicateIdMessage + group.Id))
        }
        this.rows.set(group.Id, group)
        const cutoff = GroupApproval.PruneCutoff(now).getTime()
        for (const [id, row] of this.rows)
        {
            if (row.SubmittedAt.getTime() < cutoff)
            {
                this.rows.delete(id)
            }
        }
        return Promise.resolve()
    }

    public Get(id: string): Promise<GroupApproval | undefined>
    {
        return Promise.resolve(this.rows.get(id))
    }

    public List(status: ApprovalStatus | undefined, now: Date, limit: number, principal?: string): Promise<readonly GroupApproval[]>
    {
        const all = this.Newest().filter(g => (principal === undefined || g.Principal === principal) && (status === undefined || g.StatusAt(now) === status))
        return Promise.resolve(all.slice(0, limit))
    }

    // Check-and-write run synchronously (no await between read and write) so concurrent callers cannot both win.
    public Resolve(id: string, outcome: ApprovalStatus.Approved | ApprovalStatus.Refused, actor: string, reason: string | undefined, ticketExpiresAt: Date | undefined, now: Date): Promise<boolean>
    {
        const row = this.rows.get(id)
        if (row === undefined || row.StatusAt(now) !== ApprovalStatus.Pending)
        {
            return Promise.resolve(false)
        }
        this.rows.set(id, new GroupApproval(row.Id, row.Principal, row.Items, row.Digest, row.SubmittedAt, row.ExpiresAt, outcome, actor, now, reason, ticketExpiresAt))
        return Promise.resolve(true)
    }

    public Consume(id: string, now: Date): Promise<boolean>
    {
        const row = this.rows.get(id)
        if (row === undefined || row.Stored !== ApprovalStatus.Approved || row.TicketExpiresAt === undefined || row.TicketExpiresAt.getTime() <= now.getTime())
        {
            return Promise.resolve(false)
        }
        this.rows.set(id, new GroupApproval(row.Id, row.Principal, row.Items, row.Digest, row.SubmittedAt, row.ExpiresAt, ApprovalStatus.Used, row.ResolvedBy, row.ResolvedAt, row.Reason, row.TicketExpiresAt))
        return Promise.resolve(true)
    }

    public Restore(id: string): Promise<boolean>
    {
        const row = this.rows.get(id)
        if (row === undefined || row.Stored !== ApprovalStatus.Used)
        {
            return Promise.resolve(false)
        }
        this.rows.set(id, new GroupApproval(row.Id, row.Principal, row.Items, row.Digest, row.SubmittedAt, row.ExpiresAt, ApprovalStatus.Approved, row.ResolvedBy, row.ResolvedAt, row.Reason, row.TicketExpiresAt))
        return Promise.resolve(true)
    }

    private Newest(): GroupApproval[]
    {
        return [...this.rows.values()].sort((a, b) => b.SubmittedAt.getTime() - a.SubmittedAt.getTime())
    }
}
