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

// Automation: the kill switch, the action catalogue grouped by area (ceilings read-only; the `*` setting and the
// per-principal overrides editable, never above the ceiling) and the ticket / pending lifetimes.
// - The kill switch is an emergency control: it persists at once, against the policy as last loaded, so no unsaved edit
//   can block it (or travel with it); turning it off is confirmed first. Once saved only the policy is re-read, so the
//   operator's unsaved edits stay on the page.
// - Save sends the whole document (settings and lifetimes); it is disabled while a lifetime is out of range. A rejected
//   save lists every problem the console names; an accepted one reloads.
// - Every document sent carries each field of the console's schema: its parser is strict and refuses one without the
//   audit fields, which travel as null (the console stamps who and when itself).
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
    private static readonly KillSwitchTitle = 'Turn automation off'
    private static readonly DialogsUnavailableMessage = 'Dialogs are not available yet. Try again once the page has finished loading.'
    private static readonly FooterTemplate = 'Last changed by {who} at {when}'
    private static readonly WhoToken = '{who}'
    private static readonly WhenToken = '{when}'
    private static readonly ProblemSeparator = '\n'
    private static readonly NoText = ''

    private readonly groups = new ObservableCollection<AutomationAreaGroupViewModel>()
    private readonly problems = new ObservableCollection<string>()
    private readonly saveCommand: RelayCommand
    private readonly toggleEnabledCommand: RelayCommand
    // The inputs the view binds to live as long as the page: a load sets their values, never replaces them.
    private readonly ticket = LifetimeInputViewModel.FromMs(AutomationPageViewModel.TicketMinMs, AutomationPageViewModel.TicketMaxMs, AutomationPageViewModel.DefaultTicketMs)
    private readonly pending = LifetimeInputViewModel.FromMs(AutomationPageViewModel.PendingMinMs, AutomationPageViewModel.PendingMaxMs, AutomationPageViewModel.DefaultPendingMs)
    private enabled = true
    private footerLabel = AutomationPageViewModel.NoText
    // The policy as last loaded (its lifetimes and settings are valid): the kill switch persists against this, so it is
    // never blocked by unsaved form edits.
    private loaded: AutomationPolicyDto = AutomationPageViewModel.Document(true, [], AutomationPageViewModel.DefaultTicketMs, AutomationPageViewModel.DefaultPendingMs)

    public constructor(session: PortalSessionService, private readonly section: AutomationSectionService)
    {
        super(session)
        this.saveCommand = this.MutatingCommand(() => this.Save(), () => this.CanSave)
        this.toggleEnabledCommand = this.MutatingCommand(() => this.ToggleEnabled())
        // Save follows the lifetimes' validity as they are edited.
        for (const input of [this.ticket, this.pending])
        {
            input.PropertyChanged(LifetimeInputViewModel.ValueProperty).subscribe(() => this.saveCommand.RaiseCanExecuteChanged())
            input.PropertyChanged(LifetimeInputViewModel.UnitProperty).subscribe(() => this.saveCommand.RaiseCanExecuteChanged())
        }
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
        return this.problems.ToArray().join(AutomationPageViewModel.ProblemSeparator)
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
        this.ticket.SetMs(policy.ticketLifetimeMs)
        this.pending.SetMs(policy.pendingLifetimeMs)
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

    // The kill switch persists at once against the last-loaded policy (only `enabled` changes), so an unsaved or
    // out-of-range edit never blocks it and is not sent with it; turning it off is confirmed first. The switch shows the
    // new state only once the console has saved it; then only the policy is re-read, so unsaved edits stay on the page.
    private async ToggleEnabled(): Promise<void>
    {
        const next = !this.enabled
        if (!next)
        {
            const dialog = new KillSwitchConfirmDialogViewModel(this.Session, this.RequireDialogs())
            if (await dialog.Open(AutomationPageViewModel.KillSwitchTitle) !== true)
            {
                return
            }
        }
        const L = this.loaded
        if (await this.Persist(AutomationPageViewModel.Document(next, L.settings, L.ticketLifetimeMs, L.pendingLifetimeMs)))
        {
            this.SetEnabled(next)
            await this.ReloadPolicy()
        }
    }

    // Re-reads the saved policy only (the switch, the footer, what the kill switch persists against), never the rows or
    // the lifetime inputs.
    private async ReloadPolicy(): Promise<void>
    {
        const policy = await this.Session.Client.AutomationPolicy()
        this.loaded = policy
        this.SetEnabled(policy.enabled)
        this.SetFooter(policy)
    }

    private async Save(): Promise<void>
    {
        if (await this.Persist(this.ToDocument()))
        {
            await this.Refresh()
        }
    }

    // Saves a document; false when the console refused it (its problems are then listed). Other failures propagate to
    // the command's guard.
    private async Persist(document: AutomationPolicyDto): Promise<boolean>
    {
        this.ClearProblems()
        try
        {
            await this.Session.Client.SaveAutomationPolicy(document)
            return true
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
                return false
            }
            throw e
        }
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
        return AutomationPageViewModel.Document(this.enabled, settings, this.ticket.Ms, this.pending.Ms)
    }

    // The policy document the console takes on PUT (the one home of its shape): every field of its schema, the audit
    // fields null.
    private static Document(enabled: boolean, settings: AutomationPolicyDto['settings'], ticketLifetimeMs: number, pendingLifetimeMs: number): AutomationPolicyDto
    {
        return { schema: AutomationPageViewModel.SchemaVersion, enabled, settings, ticketLifetimeMs, pendingLifetimeMs, updatedBy: null, updatedAt: null }
    }

    private SetEnabled(next: boolean): void
    {
        const P = AutomationPageViewModel
        const old = this.enabled
        if (old === next)
        {
            return
        }
        const labels = [this.EnabledLabel, this.ToggleLabel] as const
        this.enabled = next
        this.RaisePropertyChanged(P.EnabledProperty, old, next)
        this.RaisePropertyChanged(P.EnabledLabelProperty, labels[0], this.EnabledLabel)
        this.RaisePropertyChanged(P.ToggleLabelProperty, labels[1], this.ToggleLabel)
    }

    // "Last changed by" names who and when; a never-changed policy (the audit fields null) names nobody.
    private SetFooter(policy: AutomationPolicyDto): void
    {
        const P = AutomationPageViewModel
        const old = this.footerLabel
        const who = policy.updatedBy ?? null
        const when = policy.updatedAt ?? null
        this.footerLabel = who === null || when === null
            ? P.NoText
            : P.FooterTemplate.replace(P.WhoToken, this.Session.NameOf(who)).replace(P.WhenToken, PortalDates.DateTimeLabel(when))
        if (old !== this.footerLabel)
        {
            this.RaisePropertyChanged(P.FooterLabelProperty, old, this.footerLabel)
        }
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
