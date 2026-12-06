import { ServiceKey, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import type { ApprovalDto } from '../../portal-types.js'
import { PollScheduling, TimerPollScheduler, type IPollScheduler } from '../../shell/poll-scheduler.js'
import { PortalSectionService } from '../../shell/portal-section-service.js'
import type { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import { ApprovalDetailPageViewModel } from './approval-detail-page-view-model.js'
import { ApprovalsPageViewModel } from './approvals-page-view-model.js'

// The Approvals rail section (operator.full only): the Supervised approval queue, then one approval's detail. Operators
// approve or refuse from the list; the list refreshes on the poll scheduler.
export class ApprovalsSectionService extends PortalSectionService
{
    public static readonly Key = new ServiceKey<ApprovalsSectionService>('ApprovalsSectionService')

    private readonly timers = new TimerPollScheduler()

    public constructor(provider: IServiceProvider)
    {
        super(provider)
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

    public OpenApproval(approval: ApprovalDto): void
    {
        this.Present(new ApprovalDetailPageViewModel(this.Session, this, approval))
    }

    protected override CreateRoot(): PortalPageViewModel
    {
        return new ApprovalsPageViewModel(this.Session, this)
    }
}
