import type { RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { PortalDates } from '../../portal-dates.js'
import type { ApprovalDto } from '../../portal-types.js'
import { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import type { ApprovalsSectionService } from './approvals-section-service.js'

// One approval's detail (read-only): the action, the request it covers, the server-redacted preview, the lifetimes, and —
// once resolved — who resolved it, when, and the refusal reason. Loading re-fetches the approval so a just-resolved one
// shows its resolution.
export class ApprovalDetailPageViewModel extends PortalPageViewModel
{
    private static readonly NoText = ''

    private approval: ApprovalDto

    public constructor(session: PortalSessionService, private readonly section: ApprovalsSectionService, approval: ApprovalDto)
    {
        super(session)
        this.approval = approval
    }

    public get ActionLabel(): string
    {
        return this.approval.action
    }

    public get StatusLabel(): string
    {
        return this.approval.status
    }

    public get MethodPathLabel(): string
    {
        return this.approval.method + ' ' + this.approval.path
    }

    public get Preview(): string
    {
        return this.approval.preview
    }

    public get SubmittedLabel(): string
    {
        return PortalDates.DateTimeLabel(this.approval.submittedAt)
    }

    public get ExpiresLabel(): string
    {
        return PortalDates.DateTimeLabel(this.approval.expiresAt)
    }

    public get ResolvedByLabel(): string
    {
        const by = this.approval.resolvedBy
        return by === undefined ? ApprovalDetailPageViewModel.NoText : this.Session.NameOf(by)
    }

    public get ResolvedAtLabel(): string
    {
        return this.approval.resolvedAt === undefined ? ApprovalDetailPageViewModel.NoText : PortalDates.DateTimeLabel(this.approval.resolvedAt)
    }

    public get ReasonLabel(): string
    {
        return this.approval.reason ?? ApprovalDetailPageViewModel.NoText
    }

    public get IsResolved(): boolean
    {
        return this.approval.resolvedBy !== undefined
    }

    public get HasReason(): boolean
    {
        return this.ReasonLabel.length > 0
    }

    public get BackCommand(): RelayCommand
    {
        return this.section.BackCommand
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const latest = await this.Session.Client.Approval(this.approval.id)
        if (generation === this.LoadGeneration)
        {
            this.approval = latest
        }
        return true
    }
}
