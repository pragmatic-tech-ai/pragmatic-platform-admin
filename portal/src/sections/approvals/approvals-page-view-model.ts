import { ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { IDisposable } from '@pragmatic-tech-ai/todl-runtime'
import { OptionViewModel } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { Observable } from '@pragmatic-tech-ai/todl-runtime'
import { PortalDates } from '../../portal-dates.js'
import { GroupApprovalStatus, type ApprovalDto, type GroupApprovalDto } from '../../portal-types.js'
import { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import { ApprovalResolution } from './approval-resolution.js'
import type { ApprovalsSectionService } from './approvals-section-service.js'
import { GroupRowViewModel } from './group-row-view-model.js'

// One approval in the queue: its action, the request it covers, when it was submitted and when it expires. Approve and
// Refuse are offered only while it is pending and run the page's commands, so the page's lock (another resolve in
// flight) greys this row's buttons too; the action opens its detail.
export class ApprovalRowViewModel extends Observable
{
    private static readonly PendingStatus = 'pending'
    private static readonly Space = ' '

    private readonly openCommand: RelayCommand
    private readonly approveCommand: RelayCommand
    private readonly refuseCommand: RelayCommand
    private readonly forwardApprove: () => void
    private readonly forwardRefuse: () => void

    public constructor(public readonly Approval: ApprovalDto, open: RelayCommand, private readonly approve: RelayCommand, private readonly refuse: RelayCommand)
    {
        super()
        this.openCommand = new RelayCommand(() => open.Execute(this))
        this.approveCommand = new RelayCommand(() => approve.Execute(this), () => this.IsPending && approve.CanExecute(this))
        this.refuseCommand = new RelayCommand(() => refuse.Execute(this), () => this.IsPending && refuse.CanExecute(this))
        this.forwardApprove = () => this.approveCommand.RaiseCanExecuteChanged()
        this.forwardRefuse = () => this.refuseCommand.RaiseCanExecuteChanged()
        approve.AddCanExecuteChangedListener(this.forwardApprove)
        refuse.AddCanExecuteChangedListener(this.forwardRefuse)
    }

    // Stops following the page commands (the page drops its rows on every reload).
    public dispose(): void
    {
        this.approve.RemoveCanExecuteChangedListener(this.forwardApprove)
        this.refuse.RemoveCanExecuteChangedListener(this.forwardRefuse)
    }

    public get ActionLabel(): string
    {
        return this.Approval.action
    }

    public get MethodPathLabel(): string
    {
        return this.Approval.method + ApprovalRowViewModel.Space + this.Approval.path
    }

    public get SubmittedLabel(): string
    {
        return PortalDates.DateTimeLabel(this.Approval.submittedAt)
    }

    public get ExpiresLabel(): string
    {
        return PortalDates.DateTimeLabel(this.Approval.expiresAt)
    }

    public get StatusLabel(): string
    {
        return this.Approval.status
    }

    public get IsPending(): boolean
    {
        return this.Approval.status === ApprovalRowViewModel.PendingStatus
    }

    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }

    public get ApproveCommand(): RelayCommand
    {
        return this.approveCommand
    }

    public get RefuseCommand(): RelayCommand
    {
        return this.refuseCommand
    }
}

// Approvals: the Supervised approval queue, pending first. A status filter narrows it; the list refreshes on the poll
// scheduler. Approve (one click, confirmed) and Refuse (with a reason) resolve an approval and refresh; a 409 means it was
// already resolved or expired, shown to the operator with the list refreshed. An approval link naming an approval the
// console does not have lands here with the not-found notice.
export class ApprovalsPageViewModel extends PortalPageViewModel
{
    public static readonly NotFoundText = 'The approval this link names was not found. It may have been removed, or the link is incomplete.'
    private static readonly PendingStatus = 'pending'
    private static readonly AllValue = ''
    private static readonly AllLabel = 'All'
    private static readonly HasGroupsProperty = 'HasGroups'
    private static readonly SelectedStatusProperty = 'SelectedStatus'
    private static readonly SelectedStatusOptionProperty = 'SelectedStatusOption'
    private static readonly PollIntervalMs = 5000
    private static readonly FilterStatuses: readonly string[] = ['pending', 'approved', 'refused', 'used', 'expired']

    private readonly rows = new ObservableCollection<ApprovalRowViewModel>()
    private readonly groupRows = new ObservableCollection<GroupRowViewModel>()
    private readonly openGroupCommand: RelayCommand
    private readonly statusOptions = new ObservableCollection<OptionViewModel<string>>()
    private readonly openCommand: RelayCommand
    private readonly approveCommand: RelayCommand
    private readonly refuseCommand: RelayCommand
    private readonly resolution: ApprovalResolution
    private selectedStatus = ApprovalsPageViewModel.AllValue
    private pending: IDisposable | undefined

    public constructor(session: PortalSessionService, private readonly section: ApprovalsSectionService)
    {
        super(session)
        const P = ApprovalsPageViewModel
        this.statusOptions.Add(new OptionViewModel(P.AllValue, P.AllLabel))
        for (const status of P.FilterStatuses)
        {
            this.statusOptions.Add(new OptionViewModel(status, status))
        }
        this.resolution = new ApprovalResolution(session, () => section.Dialogs, () => this.Refresh(), () => section.Badge.Recount())
        this.openCommand = new RelayCommand(row => this.Open(row))
        this.openGroupCommand = new RelayCommand(row => this.OpenGroup(row))
        this.approveCommand = this.MutatingCommand(row => this.Approve(row))
        this.refuseCommand = this.MutatingCommand(row => this.Refuse(row))
    }

    public get Rows(): ObservableCollection<ApprovalRowViewModel>
    {
        return this.rows
    }

    // The pending group approvals (each approved or refused as a unit from its detail), shown above the single approvals.
    public get GroupRows(): ObservableCollection<GroupRowViewModel>
    {
        return this.groupRows
    }

    // Whether any pending group is listed (shows the groups block).
    public get HasGroups(): boolean
    {
        return this.groupRows.Count > 0
    }

    public get StatusOptions(): ObservableCollection<OptionViewModel<string>>
    {
        return this.statusOptions
    }

    // The status filter; '' is All. Setting it reloads the list for that status.
    public get SelectedStatus(): string
    {
        return this.selectedStatus
    }

    public set SelectedStatus(value: string)
    {
        if (this.selectedStatus === value)
        {
            return
        }
        const old = this.selectedStatus
        const oldOption = this.SelectedStatusOption
        this.selectedStatus = value
        this.RaisePropertyChanged(ApprovalsPageViewModel.SelectedStatusProperty, old, value)
        this.RaisePropertyChanged(ApprovalsPageViewModel.SelectedStatusOptionProperty, oldOption, this.SelectedStatusOption)
        void this.Refresh()
    }

    // The selected filter as a catalogue option, for the rail's combo box (its value is the status, '' is All).
    public get SelectedStatusOption(): OptionViewModel<string> | undefined
    {
        return this.statusOptions.ToArray().find(option => option.Value === this.selectedStatus)
    }

    public set SelectedStatusOption(value: OptionViewModel<string> | undefined)
    {
        this.SelectedStatus = value?.Value ?? ApprovalsPageViewModel.AllValue
    }

    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }

    public get ApproveCommand(): RelayCommand
    {
        return this.approveCommand
    }

    public get RefuseCommand(): RelayCommand
    {
        return this.refuseCommand
    }

    // An approval link named an approval the console does not have: says so on the list (kept across its polls,
    // cleared once the list leaves the screen).
    public ShowNotFound(): void
    {
        this.ReportCommandError(ApprovalsPageViewModel.NotFoundText)
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const status = this.selectedStatus === ApprovalsPageViewModel.AllValue ? undefined : this.selectedStatus
        const approvals = await this.Session.Client.Approvals(status)
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        for (const row of this.rows.ToArray())
        {
            row.dispose()
        }
        this.rows.Clear()
        for (const approval of ApprovalsPageViewModel.PendingFirst(approvals))
        {
            this.rows.Add(new ApprovalRowViewModel(approval, this.openCommand, this.approveCommand, this.refuseCommand))
        }
        await this.LoadGroups(generation)
        return this.rows.Count > 0 || this.groupRows.Count > 0
    }

    // Loads the pending groups beside the approvals. A console without the group routes (or a failed read) leaves the
    // group list empty rather than failing the approvals list.
    private async LoadGroups(generation: number): Promise<void>
    {
        let groups: readonly GroupApprovalDto[] = []
        try
        {
            groups = await this.Session.Client.GroupApprovals(GroupApprovalStatus.Pending)
        }
        catch
        {
            groups = []
        }
        if (generation !== this.LoadGeneration)
        {
            return
        }
        const hadGroups = this.HasGroups
        this.groupRows.Clear()
        for (const group of groups)
        {
            this.groupRows.Add(new GroupRowViewModel(group, this.openGroupCommand))
        }
        if (hadGroups !== this.HasGroups)
        {
            this.RaisePropertyChanged(ApprovalsPageViewModel.HasGroupsProperty, hadGroups, this.HasGroups)
        }
    }

    protected override OnShown(): void
    {
        this.SchedulePoll()
    }

    protected override OnHidden(): void
    {
        this.pending?.dispose()
        this.pending = undefined
        if (this.CommandErrorText === ApprovalsPageViewModel.NotFoundText)
        {
            this.ClearCommandError()
        }
    }

    private static PendingFirst(approvals: readonly ApprovalDto[]): readonly ApprovalDto[]
    {
        const pending = approvals.filter(a => a.status === ApprovalsPageViewModel.PendingStatus)
        const rest = approvals.filter(a => a.status !== ApprovalsPageViewModel.PendingStatus)
        return [...pending, ...rest]
    }

    private OpenGroup(row: unknown): void
    {
        if (row instanceof GroupRowViewModel)
        {
            this.section.OpenGroup(row.Group)
        }
    }

    private Open(row: unknown): void
    {
        if (row instanceof ApprovalRowViewModel)
        {
            this.section.OpenApproval(row.Approval)
        }
    }

    // Approve / Refuse a row (a decision recounts the header badge: ApprovalResolution's after).
    private async Approve(row: unknown): Promise<void>
    {
        if (row instanceof ApprovalRowViewModel)
        {
            await this.resolution.Approve(row.Approval.id)
        }
    }

    private async Refuse(row: unknown): Promise<void>
    {
        if (row instanceof ApprovalRowViewModel)
        {
            await this.resolution.Refuse(row.Approval.id)
        }
    }

    private SchedulePoll(): void
    {
        this.pending = this.section.PollScheduler.Schedule(ApprovalsPageViewModel.PollIntervalMs, () => { void this.PollTick() })
    }

    private async PollTick(): Promise<void>
    {
        if (!this.IsShowing)
        {
            return
        }
        await this.Refresh()
        if (this.IsShowing)
        {
            this.SchedulePoll()
        }
    }
}
