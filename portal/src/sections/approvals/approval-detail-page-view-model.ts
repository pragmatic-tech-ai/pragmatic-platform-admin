import type { RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { ApiError } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { PortalDates } from '../../portal-dates.js'
import type { ApprovalDto } from '../../portal-types.js'
import { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import { ApprovalResolution } from './approval-resolution.js'
import type { ApprovalsSectionService } from './approvals-section-service.js'

// One approval's detail: the action, the request it covers, the server-redacted preview, the lifetimes, and — once
// resolved — who resolved it, when, and the refusal reason. While it is pending a resolver approves or refuses it here
// too (the same routes and dialogs as the list rows). Loading re-fetches the approval so a just-resolved one shows its
// resolution. Opened from a list row (ForApproval) or by id from an approval link (ForId): an id the console does not
// have hands back to the section, which shows the list with a not-found notice.
export class ApprovalDetailPageViewModel extends PortalPageViewModel
{
    private static readonly NoText = ''
    private static readonly Space = ' '
    private static readonly PendingStatus = 'pending'
    // Every property the page shows from the approval, raised when a load changes it.
    private static readonly ShownProperties: readonly string[] = ['ActionLabel', 'StatusLabel', 'MethodPathLabel', 'Preview', 'SubmittedLabel', 'ExpiresLabel', 'ResolvedByLabel', 'ResolvedAtLabel', 'ReasonLabel', 'IsResolved', 'HasReason', 'IsPending', 'ShowsDecision']

    private approval: ApprovalDto | undefined
    private readonly resolution: ApprovalResolution
    private readonly approveCommand: RelayCommand
    private readonly refuseCommand: RelayCommand

    private constructor(session: PortalSessionService, private readonly section: ApprovalsSectionService, private readonly id: string, approval: ApprovalDto | undefined)
    {
        super(session)
        this.approval = approval
        this.resolution = new ApprovalResolution(session, () => section.Dialogs, () => this.Refresh())
        this.approveCommand = this.MutatingCommand(() => this.Decide(() => this.resolution.Approve(this.id)), () => this.IsPending)
        this.refuseCommand = this.MutatingCommand(() => this.Decide(() => this.resolution.Refuse(this.id)), () => this.IsPending)
    }

    // The detail of an approval already in hand (a list row).
    public static ForApproval(session: PortalSessionService, section: ApprovalsSectionService, approval: ApprovalDto): ApprovalDetailPageViewModel
    {
        return new ApprovalDetailPageViewModel(session, section, approval.id, approval)
    }

    // The detail of the approval an approval link names, fetched on load.
    public static ForId(session: PortalSessionService, section: ApprovalsSectionService, id: string): ApprovalDetailPageViewModel
    {
        return new ApprovalDetailPageViewModel(session, section, id, undefined)
    }

    public get ApprovalId(): string
    {
        return this.id
    }

    public get ActionLabel(): string
    {
        return this.approval?.action ?? ApprovalDetailPageViewModel.NoText
    }

    public get StatusLabel(): string
    {
        return this.approval?.status ?? ApprovalDetailPageViewModel.NoText
    }

    public get MethodPathLabel(): string
    {
        return this.approval === undefined ? ApprovalDetailPageViewModel.NoText : this.approval.method + ApprovalDetailPageViewModel.Space + this.approval.path
    }

    public get Preview(): string
    {
        return this.approval?.preview ?? ApprovalDetailPageViewModel.NoText
    }

    public get SubmittedLabel(): string
    {
        return this.approval === undefined ? ApprovalDetailPageViewModel.NoText : PortalDates.DateTimeLabel(this.approval.submittedAt)
    }

    public get ExpiresLabel(): string
    {
        return this.approval === undefined ? ApprovalDetailPageViewModel.NoText : PortalDates.DateTimeLabel(this.approval.expiresAt)
    }

    public get ResolvedByLabel(): string
    {
        const by = this.approval?.resolvedBy
        return by === undefined ? ApprovalDetailPageViewModel.NoText : this.Session.NameOf(by)
    }

    public get ResolvedAtLabel(): string
    {
        const at = this.approval?.resolvedAt
        return at === undefined ? ApprovalDetailPageViewModel.NoText : PortalDates.DateTimeLabel(at)
    }

    public get ReasonLabel(): string
    {
        return this.approval?.reason ?? ApprovalDetailPageViewModel.NoText
    }

    public get IsResolved(): boolean
    {
        return this.approval?.resolvedBy !== undefined
    }

    public get HasReason(): boolean
    {
        return this.ReasonLabel.length > 0
    }

    // Whether the approval still waits for a decision (Approve and Refuse are offered only then).
    public get IsPending(): boolean
    {
        return this.approval?.status === ApprovalDetailPageViewModel.PendingStatus
    }

    // Whether Approve / Refuse show: a pending approval, to an operator who may resolve it.
    public get ShowsDecision(): boolean
    {
        return this.IsPending && this.CanMutate
    }

    public get ApproveCommand(): RelayCommand
    {
        return this.approveCommand
    }

    public get RefuseCommand(): RelayCommand
    {
        return this.refuseCommand
    }

    public get BackCommand(): RelayCommand
    {
        return this.section.BackCommand
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        let latest: ApprovalDto
        try
        {
            latest = await this.Session.Client.Approval(this.id)
        }
        catch (e)
        {
            if (e instanceof ApiError && e.Status === ApiError.NotFoundStatus && generation === this.LoadGeneration)
            {
                this.section.ShowNotFound(this)
                return false
            }
            throw e
        }
        if (generation === this.LoadGeneration)
        {
            const before = this.Shown()
            this.approval = latest
            this.RaiseShownChanged(before)
        }
        return true
    }

    // A decision (or a 409 that found it decided) re-reads this page (the resolution's refresh) and recounts the badge.
    private async Decide(decide: () => Promise<boolean>): Promise<void>
    {
        try
        {
            if (await decide())
            {
                await this.section.Badge.Recount()
            }
        }
        catch (e)
        {
            await this.section.Badge.Recount()
            throw e
        }
    }

    // The shown properties' values, in ShownProperties order.
    private Shown(): unknown[]
    {
        return ApprovalDetailPageViewModel.ShownProperties.map(name => (this as unknown as Record<string, unknown>)[name])
    }

    // Raises each shown property a load changed, and re-evaluates Approve / Refuse.
    private RaiseShownChanged(before: readonly unknown[]): void
    {
        const after = this.Shown()
        ApprovalDetailPageViewModel.ShownProperties.forEach((name, i) =>
        {
            if (before[i] !== after[i])
            {
                this.RaisePropertyChanged(name, before[i], after[i])
            }
        })
        this.approveCommand.RaiseCanExecuteChanged()
        this.refuseCommand.RaiseCanExecuteChanged()
    }
}
