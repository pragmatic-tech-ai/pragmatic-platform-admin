import { ServiceKey, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { ApiError } from '@pragmatic-tech-ai/pragmatic-app-shell'
import type { ApprovalDto, GroupApprovalDto } from '../../portal-types.js'
import { PollScheduling, TimerPollScheduler, type IPollScheduler } from '../../shell/poll-scheduler.js'
import { DocumentVisibility, PageVisibility, type IPageVisibility } from '../../shell/page-visibility.js'
import { PortalSectionService } from '../../shell/portal-section-service.js'
import type { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import { ApprovalDetailPageViewModel } from './approval-detail-page-view-model.js'
import { ApprovalsPageViewModel } from './approvals-page-view-model.js'
import { GroupApprovalDetailPageViewModel } from './group-approval-detail-page-view-model.js'
import { PendingApprovalsBadgeViewModel } from './pending-approvals-badge-view-model.js'

// The Approvals rail section (operator.full only): the Supervised approval queue, then one approval's detail. Operators
// approve or refuse from the list or the detail; the list refreshes on the poll scheduler. An approval link
// (`/?approval=<id>`) opens that approval's detail over the list (OpenApprovalById). The header's pending agent-approval
// badge lives here too: started for resolvers only (StartBadge), it counts the console's pending approvals every 30 s and
// after each decision, and brings this section forward on click.
export class ApprovalsSectionService extends PortalSectionService
{
    public static readonly Key = new ServiceKey<ApprovalsSectionService>('ApprovalsSectionService')
    private static readonly PendingStatus = 'pending'

    private readonly timers = new TimerPollScheduler()
    private readonly badge: PendingApprovalsBadgeViewModel
    private root: ApprovalsPageViewModel | undefined

    public constructor(provider: IServiceProvider)
    {
        super(provider)
        this.badge = new PendingApprovalsBadgeViewModel(() => this.CountPending(), this.PollScheduler, this.Visibility, () => { this.BringToFront() })
    }

    public override get RequiresOperator(): boolean
    {
        return true
    }

    // The registered scheduler (tests), else the browser's timers.
    public get PollScheduler(): IPollScheduler
    {
        return this.Provider.get(PollScheduling.Key) ?? this.timers
    }

    // The header's pending agent-approval badge (hidden until started for a resolver, and at none).
    public get Badge(): PendingApprovalsBadgeViewModel
    {
        return this.badge
    }

    // Starts the badge's counting, for a resolver only (operator.full: who may approve); a no-op for anyone else.
    public StartBadge(): void
    {
        if (this.Session.CanMutate)
        {
            this.badge.Start()
        }
    }

    public OpenApproval(approval: ApprovalDto): void
    {
        this.Present(ApprovalDetailPageViewModel.ForApproval(this.Session, this, approval))
    }

    // Opens a pending group's detail (its ordered actions, approved or refused as a unit).
    public OpenGroup(group: GroupApprovalDto): void
    {
        this.Present(GroupApprovalDetailPageViewModel.ForGroup(this.Session, this, group))
    }

    // An approval link: brings Approvals forward and shows that approval's detail over the list; resolves once the
    // detail has loaded (or handed back to the list).
    public OpenApprovalById(id: string): Promise<void>
    {
        this.BringToFront()
        return this.PresentOverRoot(ApprovalDetailPageViewModel.ForId(this.Session, this, id))
    }

    // An id-only detail found no such approval: back to the list, which says so.
    public ShowNotFound(detail: ApprovalDetailPageViewModel): void
    {
        if (this.Current === detail)
        {
            this.Back()
        }
        this.root?.ShowNotFound()
    }

    public override dispose(): void
    {
        this.badge.dispose()
        super.dispose()
    }

    protected override CreateRoot(): PortalPageViewModel
    {
        this.root = new ApprovalsPageViewModel(this.Session, this)
        return this.root
    }

    // The registered page visibility (tests), else the browser document's.
    private get Visibility(): IPageVisibility
    {
        return this.Provider.get(PageVisibility.Key) ?? new DocumentVisibility()
    }

    // The console's pending approvals (only `pending`); a 401 expires the session.
    private async CountPending(): Promise<number>
    {
        const S = ApprovalsSectionService
        try
        {
            const pending = await this.Session.Client.Approvals(S.PendingStatus)
            return pending.filter(a => a.status === S.PendingStatus).length
        }
        catch (e)
        {
            if (e instanceof ApiError && e.Status === ApiError.UnauthorizedStatus)
            {
                this.Session.Expire()
            }
            throw e
        }
    }
}
