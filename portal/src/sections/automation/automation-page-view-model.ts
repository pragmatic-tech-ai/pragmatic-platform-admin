import { ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import type { DialogService } from '@pragmatic-tech-ai/mural/framework/shell/services/dialog-service.js'
import { Observable } from '@pragmatic-tech-ai/todl-runtime'
import { AutomationPolicyRejected } from '../../api-client.js'
import { PortalDates } from '../../portal-dates.js'
import type { AutomationPolicyDto } from '../../portal-types.js'
import { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import { AutomationActionRowViewModel } from './automation-action-row-view-model.js'
import { KillSwitchConfirmDialogViewModel } from './kill-switch-confirm-dialog-view-model.js'
import { LifetimeInputViewModel } from './lifetime-input-view-model.js'
import type { AutomationSectionService } from './automation-section-service.js'

// One area of the catalogue (the middle segment of the action ids), with its actions.
export class AutomationAreaGroupViewModel extends Observable
{
    private readonly rows = new ObservableCollection<AutomationActionRowViewModel>()

    public constructor(public readonly AreaLabel: string)
    {
        super()
    }

    public get Rows(): ObservableCollection<AutomationActionRowViewModel>
    {
        return this.rows
    }
}

// Automation: the kill switch, the action catalogue (ceilings read-only; the `*` setting and per-principal overrides
// editable, never above the ceiling) and the ticket / pending lifetimes. Save sends the whole policy document; a 400
// lists its problems, a success reloads. Grouped by area for the table.
export class AutomationPageViewModel extends PortalPageViewModel
{
    private static readonly SchemaVersion = 1
    private static readonly TicketMinMs = 5 * 60 * 1000
    private static readonly TicketMaxMs = 7 * 24 * 60 * 60 * 1000
    private static readonly PendingMinMs = 60 * 60 * 1000
    private static readonly PendingMaxMs = 30 * 24 * 60 * 60 * 1000
    private static readonly DefaultTicketMs = 24 * 60 * 60 * 1000
    private static readonly DefaultPendingMs = 7 * 24 * 60 * 60 * 1000
    private static readonly StarPrincipal = '*'
    private static readonly EnabledProperty = 'Enabled'
    private static readonly EnabledLabelProperty = 'EnabledLabel'
    private static readonly ToggleLabelProperty = 'ToggleLabel'
    private static readonly OnLabel = 'On'
    private static readonly OffLabel = 'Off'
    private static readonly TurnOffLabel = 'Turn off'
    private static readonly TurnOnLabel = 'Turn on'
    private static readonly FooterLabelProperty = 'FooterLabel'
    private static readonly ProblemsTextProperty = 'ProblemsText'
    private static readonly HasProblemsProperty = 'HasProblems'
    private static readonly ApproveTitle = 'Turn automation off'
    private static readonly DialogsUnavailableMessage = 'Dialogs are not available yet. Try again once the page has finished loading.'
    private static readonly FooterTemplate = 'Last changed by {who} at {when}'
    private static readonly WhoToken = '{who}'
    private static readonly WhenToken = '{when}'
    private static readonly NoText = ''

    private readonly groups = new ObservableCollection<AutomationAreaGroupViewModel>()
    private readonly problems = new ObservableCollection<string>()
    private readonly saveCommand: RelayCommand
    private readonly toggleEnabledCommand: RelayCommand
    private ticket = new LifetimeInputViewModel(AutomationPageViewModel.TicketMinMs, AutomationPageViewModel.TicketMaxMs)
    private pending = new LifetimeInputViewModel(AutomationPageViewModel.PendingMinMs, AutomationPageViewModel.PendingMaxMs)
    private enabled = true
    private footerLabel = AutomationPageViewModel.NoText
    // The policy as last loaded (its lifetimes and settings are valid): the kill switch persists against this, so it is
    // never blocked by unsaved form edits.
    private loaded: AutomationPolicyDto = { schema: AutomationPageViewModel.SchemaVersion, enabled: true, settings: [], ticketLifetimeMs: AutomationPageViewModel.DefaultTicketMs, pendingLifetimeMs: AutomationPageViewModel.DefaultPendingMs }

    public constructor(session: PortalSessionService, private readonly section: AutomationSectionService)
    {
        super(session)
        this.saveCommand = this.MutatingCommand(() => this.Save(), () => this.CanSave)
        this.toggleEnabledCommand = this.MutatingCommand(() => this.ToggleEnabled())
    }

    public get Groups(): ObservableCollection<AutomationAreaGroupViewModel>
    {
        return this.groups
    }

    public get Problems(): ObservableCollection<string>
    {
        return this.problems
    }

    // The rejected-save problems as one block for the view; '' when the last save was accepted.
    public get ProblemsText(): string
    {
        return this.problems.ToArray().join('\n')
    }

    public get HasProblems(): boolean
    {
        return this.problems.Count > 0
    }

    public get Enabled(): boolean
    {
        return this.enabled
    }

    public get EnabledLabel(): string
    {
        return this.enabled ? AutomationPageViewModel.OnLabel : AutomationPageViewModel.OffLabel
    }

    // The kill-switch button's verb: turning it off is the guarded direction.
    public get ToggleLabel(): string
    {
        return this.enabled ? AutomationPageViewModel.TurnOffLabel : AutomationPageViewModel.TurnOnLabel
    }

    public get TicketLifetime(): LifetimeInputViewModel
    {
        return this.ticket
    }

    public get PendingLifetime(): LifetimeInputViewModel
    {
        return this.pending
    }

    public get FooterLabel(): string
    {
        return this.footerLabel
    }

    public get SaveCommand(): RelayCommand
    {
        return this.saveCommand
    }

    public get ToggleEnabledCommand(): RelayCommand
    {
        return this.toggleEnabledCommand
    }

    // Whether Save can run now: both lifetimes are in range.
    public get CanSave(): boolean
    {
        return this.ticket.IsValid && this.pending.IsValid
    }

    // Finds a catalogued action's row across the area groups (tests and the overrides round-trip).
    public Row(action: string): AutomationActionRowViewModel | undefined
    {
        for (const group of this.groups.ToArray())
        {
            const row = group.Rows.ToArray().find(r => r.Action === action)
            if (row !== undefined)
            {
                return row
            }
        }
        return undefined
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const actions = await this.Session.Client.AutomationActions()
        const policy = await this.Session.Client.AutomationPolicy()
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.groups.Clear()
        const byArea = new Map<string, AutomationAreaGroupViewModel>()
        for (const action of [...actions].sort((a, b) => a.action.localeCompare(b.action)))
        {
            const row = new AutomationActionRowViewModel(action)
            let group = byArea.get(row.Area)
            if (group === undefined)
            {
                group = new AutomationAreaGroupViewModel(row.Area)
                byArea.set(row.Area, group)
                this.groups.Add(group)
            }
            group.Rows.Add(row)
        }
        this.loaded = policy
        this.Apply(policy)
        this.SetEnabled(policy.enabled)
        this.ticket = LifetimeInputViewModel.FromMs(AutomationPageViewModel.TicketMinMs, AutomationPageViewModel.TicketMaxMs, policy.ticketLifetimeMs)
        this.pending = LifetimeInputViewModel.FromMs(AutomationPageViewModel.PendingMinMs, AutomationPageViewModel.PendingMaxMs, policy.pendingLifetimeMs)
        this.SetFooter(policy)
        this.ClearProblems()
        return this.groups.Count > 0
    }

    private Apply(policy: AutomationPolicyDto): void
    {
        for (const setting of policy.settings)
        {
            const row = this.Row(setting.action)
            if (row === undefined)
            {
                continue
            }
            if (setting.principal === AutomationPageViewModel.StarPrincipal)
            {
                row.SetStar(setting.level)
            }
            else
            {
                row.AddOverride(setting.principal, setting.level)
            }
        }
    }

    // The kill switch is an emergency control: it persists immediately against the last-loaded (valid) policy, so it is
    // never blocked by an unsaved out-of-range lifetime or other form edits (the Save button persists those). Turning it
    // off is confirmed first.
    private async ToggleEnabled(): Promise<void>
    {
        const next = !this.enabled
        if (!next)
        {
            const dialog = new KillSwitchConfirmDialogViewModel(this.Session, this.RequireDialogs())
            if (await dialog.Open(AutomationPageViewModel.ApproveTitle) !== true)
            {
                return
            }
        }
        this.SetEnabled(next)
        await this.PersistEnabled(next)
    }

    private async PersistEnabled(enabled: boolean): Promise<void>
    {
        this.ClearProblems()
        try
        {
            await this.Session.Client.SaveAutomationPolicy({ ...this.loaded, enabled })
        }
        catch (e)
        {
            if (e instanceof AutomationPolicyRejected)
            {
                for (const problem of e.Problems)
                {
                    this.problems.Add(problem)
                }
                this.RaiseProblems()
                return
            }
            throw e
        }
        await this.Refresh()
    }

    private async Save(): Promise<void>
    {
        this.ClearProblems()
        try
        {
            await this.Session.Client.SaveAutomationPolicy(this.ToDocument())
        }
        catch (e)
        {
            if (e instanceof AutomationPolicyRejected)
            {
                for (const problem of e.Problems)
                {
                    this.problems.Add(problem)
                }
                this.RaiseProblems()
                return
            }
            throw e
        }
        await this.Refresh()
    }

    private ClearProblems(): void
    {
        if (this.problems.Count === 0)
        {
            return
        }
        this.problems.Clear()
        this.RaiseProblems()
    }

    private RaiseProblems(): void
    {
        this.RaisePropertyChanged(AutomationPageViewModel.ProblemsTextProperty, undefined, this.ProblemsText)
        this.RaisePropertyChanged(AutomationPageViewModel.HasProblemsProperty, undefined, this.HasProblems)
    }

    private ToDocument(): AutomationPolicyDto
    {
        const settings = this.groups.ToArray().flatMap(group => group.Rows.ToArray().flatMap(row => [...row.Settings()]))
        return {
            schema: AutomationPageViewModel.SchemaVersion,
            enabled: this.enabled,
            settings,
            ticketLifetimeMs: this.ticket.Ms,
            pendingLifetimeMs: this.pending.Ms,
        }
    }

    private SetEnabled(next: boolean): void
    {
        const old = this.enabled
        if (old === next)
        {
            return
        }
        this.enabled = next
        this.RaisePropertyChanged(AutomationPageViewModel.EnabledProperty, old, next)
        this.RaisePropertyChanged(AutomationPageViewModel.EnabledLabelProperty, undefined, this.EnabledLabel)
        this.RaisePropertyChanged(AutomationPageViewModel.ToggleLabelProperty, undefined, this.ToggleLabel)
    }

    private SetFooter(policy: AutomationPolicyDto): void
    {
        const old = this.footerLabel
        this.footerLabel = policy.updatedBy === undefined || policy.updatedAt === undefined
            ? AutomationPageViewModel.NoText
            : AutomationPageViewModel.FooterTemplate.replace(AutomationPageViewModel.WhoToken, policy.updatedBy).replace(AutomationPageViewModel.WhenToken, PortalDates.DateTimeLabel(policy.updatedAt))
        this.RaisePropertyChanged(AutomationPageViewModel.FooterLabelProperty, old, this.footerLabel)
    }

    private RequireDialogs(): DialogService
    {
        const dialogs = this.section.Dialogs
        if (dialogs === undefined)
        {
            throw new Error(AutomationPageViewModel.DialogsUnavailableMessage)
        }
        return dialogs
    }
}
