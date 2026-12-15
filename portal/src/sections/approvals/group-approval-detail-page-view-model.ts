import { ObservableCollection, type RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { PortalDates } from '../../portal-dates.js'
import { GroupApprovalStatus, type GroupApprovalDto } from '../../portal-types.js'
import { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import { ApprovalResolution } from './approval-resolution.js'
import type { ApprovalsSectionService } from './approvals-section-service.js'
import { GroupItemRowViewModel } from './group-item-row-view-model.js'

// One group approval's detail: its id, status, the ORDERED list of action items it freezes (one row each, in the
// server's order) and the lifetimes; once resolved, who resolved it, when and the refusal reason. While it is pending a
// resolver approves or refuses the whole group as a unit (the same dialogs as a single approval). Loading re-fetches the
// group so a just-resolved one shows its resolution. Opened from a list row (ForGroup); a group the console no longer
// has is the page's own error.
export class GroupApprovalDetailPageViewModel extends PortalPageViewModel
{
    private static readonly NoText = ''
    private static readonly ItemsSuffixOne = ' action'
    private static readonly ItemsSuffixMany = ' actions'
    // Every property the page shows from the group, raised when a load changes it.
    private static readonly ShownProperties: readonly string[] = ['StatusLabel', 'ItemCountLabel', 'SubmittedLabel', 'ExpiresLabel', 'ResolvedByLabel', 'ResolvedAtLabel', 'ReasonLabel', 'IsResolved', 'HasReason', 'IsPending', 'ShowsDecision']

    private group: GroupApprovalDto | undefined
    private readonly items = new ObservableCollection<GroupItemRowViewModel>()
    private readonly resolution: ApprovalResolution
    private readonly approveCommand: RelayCommand
    private readonly refuseCommand: RelayCommand

    private constructor(session: PortalSessionService, private readonly section: ApprovalsSectionService, private readonly id: string, group: GroupApprovalDto | undefined)
    {
        super(session)
        this.resolution = new ApprovalResolution(session, () => section.Dialogs, () => this.Refresh(), () => section.Badge.Recount(), {
            Approve: groupId => session.Client.ApproveGroup(groupId),
            Refuse: (groupId, reason) => session.Client.RefuseGroup(groupId, reason),
        })
        this.approveCommand = this.MutatingCommand(async () => { await this.resolution.Approve(this.id) }, () => this.IsPending)
        this.refuseCommand = this.MutatingCommand(async () => { await this.resolution.Refuse(this.id) }, () => this.IsPending)
        if (group !== undefined)
        {
            this.Adopt(group)
        }
    }

    // The detail of a group already in hand (a list row).
    public static ForGroup(session: PortalSessionService, section: ApprovalsSectionService, group: GroupApprovalDto): GroupApprovalDetailPageViewModel
    {
        return new GroupApprovalDetailPageViewModel(session, section, group.id, group)
    }

    public get GroupId(): string
    {
        return this.id
    }

    // The group's actions, in the order they will run.
    public get Items(): ObservableCollection<GroupItemRowViewModel>
    {
        return this.items
    }

    public get StatusLabel(): string
    {
        return this.group?.status ?? GroupApprovalDetailPageViewModel.NoText
    }

    // "3 actions".
    public get ItemCountLabel(): string
    {
        if (this.group === undefined)
        {
            return GroupApprovalDetailPageViewModel.NoText
        }
        const count = this.group.items.length
        return String(count) + (count === 1 ? GroupApprovalDetailPageViewModel.ItemsSuffixOne : GroupApprovalDetailPageViewModel.ItemsSuffixMany)
    }

    public get SubmittedLabel(): string
    {
        return this.group === undefined ? GroupApprovalDetailPageViewModel.NoText : PortalDates.DateTimeLabel(this.group.submittedAt)
    }

    public get ExpiresLabel(): string
    {
        return this.group === undefined ? GroupApprovalDetailPageViewModel.NoText : PortalDates.DateTimeLabel(this.group.expiresAt)
    }

    public get ResolvedByLabel(): string
    {
        const by = this.group?.resolvedBy
        return by === undefined ? GroupApprovalDetailPageViewModel.NoText : this.Session.NameOf(by)
    }

    public get ResolvedAtLabel(): string
    {
        const at = this.group?.resolvedAt
        return at === undefined ? GroupApprovalDetailPageViewModel.NoText : PortalDates.DateTimeLabel(at)
    }

    public get ReasonLabel(): string
    {
        return this.group?.reason ?? GroupApprovalDetailPageViewModel.NoText
    }

    public get IsResolved(): boolean
    {
        return this.group?.resolvedBy !== undefined
    }

    public get HasReason(): boolean
    {
        return this.ReasonLabel.length > 0
    }

    // Whether the group still waits for a decision (Approve and Refuse are offered only then).
    public get IsPending(): boolean
    {
        return this.group?.status === GroupApprovalStatus.Pending
    }

    // Whether Approve / Refuse show: a pending group, to an operator who may resolve it.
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
        const latest = await this.Session.Client.GroupApproval(this.id)
        if (generation === this.LoadGeneration)
        {
            const before = this.Shown()
            this.Adopt(latest)
            this.RaiseShownChanged(before)
        }
        return true
    }

    // Takes `group` as the shown one and rebuilds the ordered item rows from it.
    private Adopt(group: GroupApprovalDto): void
    {
        this.group = group
        this.items.Clear()
        group.items.forEach((item, i) => this.items.Add(new GroupItemRowViewModel(i + 1, item)))
    }

    private Shown(): unknown[]
    {
        return GroupApprovalDetailPageViewModel.ShownProperties.map(name => (this as unknown as Record<string, unknown>)[name])
    }

    // Raises each shown property a load changed, and re-evaluates Approve / Refuse.
    private RaiseShownChanged(before: readonly unknown[]): void
    {
        const after = this.Shown()
        GroupApprovalDetailPageViewModel.ShownProperties.forEach((name, i) =>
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
