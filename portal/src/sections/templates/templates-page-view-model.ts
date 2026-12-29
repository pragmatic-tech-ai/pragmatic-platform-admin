import { ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { OptionViewModel } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { Observable } from '@pragmatic-tech-ai/todl-runtime'
import { PortalDates } from '../../portal-dates.js'
import { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import type { TemplateDto } from '../../portal-types.js'
import { NewTemplateDialogViewModel } from './new-template-dialog-view-model.js'
import { TemplateLabels } from './template-labels.js'
import type { TemplatesSectionService } from './templates-section-service.js'

// One template in the library list: its manifest values as labels, which source it came from, and whether it can be
// deleted here (only an org-catalog template; a global/configured template is read-only). Open shows its detail;
// Delete runs the page's confirm-by-name (platform-admin only; the page's lock greys the row's button too).
export class TemplateRowViewModel extends Observable
{
    private readonly openCommand: RelayCommand
    private readonly deleteCommand: RelayCommand
    private readonly forwardCanExecute: () => void

    public constructor(public readonly Record: TemplateDto, open: RelayCommand, private readonly remove: RelayCommand)
    {
        super()
        this.openCommand = new RelayCommand(() => open.Execute(this))
        this.deleteCommand = new RelayCommand(() => remove.Execute(this), () => !this.Record.readOnly && remove.CanExecute(this))
        this.forwardCanExecute = () => this.deleteCommand.RaiseCanExecuteChanged()
        remove.AddCanExecuteChangedListener(this.forwardCanExecute)
    }

    // Stops following the page command (the page drops its rows on every reload).
    public dispose(): void
    {
        this.remove.RemoveCanExecuteChangedListener(this.forwardCanExecute)
    }

    public get Id(): string
    {
        return this.Record.id
    }

    public get DisplayName(): string
    {
        return this.Record.displayName
    }

    public get SourceLabel(): string
    {
        return TemplateLabels.ScopeLabel(this.Record.scope)
    }

    public get VersionLabel(): string
    {
        return this.Record.version
    }

    public get KindLabel(): string
    {
        return TemplateLabels.KindLabel(this.Record)
    }

    public get CapabilitiesLabel(): string
    {
        return TemplateLabels.CapabilitiesLabel(this.Record.capabilities)
    }

    public get TierLabel(): string
    {
        return TemplateLabels.TierLabel(this.Record.governance.defaultTier)
    }

    public get UpdatedLabel(): string
    {
        return PortalDates.DateTimeLabel(this.Record.updatedAt)
    }

    // Only an org-catalog template can be deleted here; a read-only one shows no Delete.
    public get ShowsDelete(): boolean
    {
        return !this.Record.readOnly
    }

    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }

    public get DeleteCommand(): RelayCommand
    {
        return this.deleteCommand
    }
}

// The Hive Templates library: every template across the org's enabled sources, filtered by source and free text. New
// template publishes into the org catalog (platform-admin only); Manage sources opens the sources surface; a row opens
// the template's detail or deletes it (confirm by name).
export class TemplatesPageViewModel extends PortalPageViewModel
{
    private static readonly NewTitle = 'New template'
    private static readonly DeleteTitle = 'Delete template'
    private static readonly AllSourcesValue = ''
    private static readonly AllSourcesLabel = 'All sources'
    private static readonly FilterTextProperty = 'FilterText'
    private static readonly SelectedSourceProperty = 'SelectedSource'
    private static readonly HasTemplatesProperty = 'HasTemplates'
    private static readonly HasNoTemplatesProperty = 'HasNoTemplates'

    private readonly rows = new ObservableCollection<TemplateRowViewModel>()
    private readonly sourceFilters = new ObservableCollection<OptionViewModel<string>>()
    private readonly newCommand: RelayCommand
    private readonly manageSourcesCommand: RelayCommand
    private readonly openCommand: RelayCommand
    private readonly deleteCommand: RelayCommand
    private all: readonly TemplateDto[] = []
    private filterText = ''
    private selectedSource: OptionViewModel<string> | undefined

    public constructor(session: PortalSessionService, private readonly section: TemplatesSectionService)
    {
        super(session)
        this.newCommand = this.MutatingCommand(() => this.New())
        this.manageSourcesCommand = new RelayCommand(() => this.section.OpenSources())
        this.openCommand = new RelayCommand(row => this.Open(row))
        this.deleteCommand = this.MutatingCommand(row => this.Delete(row))
        this.selectedSource = this.AllOption()
        this.sourceFilters.Add(this.selectedSource)
    }

    public get Templates(): ObservableCollection<TemplateRowViewModel>
    {
        return this.rows
    }

    public get SourceFilters(): ObservableCollection<OptionViewModel<string>>
    {
        return this.sourceFilters
    }

    public get HasTemplates(): boolean
    {
        return this.rows.Count > 0
    }

    public get HasNoTemplates(): boolean
    {
        return this.rows.Count === 0
    }

    public get NewCommand(): RelayCommand
    {
        return this.newCommand
    }

    public get ManageSourcesCommand(): RelayCommand
    {
        return this.manageSourcesCommand
    }

    // Opens a row's template detail; the parameter is the TemplateRowViewModel.
    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }

    public get FilterText(): string
    {
        return this.filterText
    }

    public set FilterText(value: string)
    {
        if (this.filterText === value)
        {
            return
        }
        const old = this.filterText
        this.filterText = value
        this.RaisePropertyChanged(TemplatesPageViewModel.FilterTextProperty, old, value)
        this.ApplyFilter()
    }

    public get SelectedSource(): OptionViewModel<string> | undefined
    {
        return this.selectedSource
    }

    public set SelectedSource(value: OptionViewModel<string> | undefined)
    {
        if (this.selectedSource === value)
        {
            return
        }
        const old = this.selectedSource
        this.selectedSource = value
        this.RaisePropertyChanged(TemplatesPageViewModel.SelectedSourceProperty, old, value)
        this.ApplyFilter()
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const templates = await this.Session.Client.ListTemplates()
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.all = templates
        this.RebuildSourceFilters()
        this.ApplyFilter()
        return this.all.length > 0
    }

    // The source filter options: "All sources" plus one per distinct source present, keeping the current selection
    // when its source is still there.
    private RebuildSourceFilters(): void
    {
        const current = this.selectedSource?.Value ?? TemplatesPageViewModel.AllSourcesValue
        this.sourceFilters.Clear()
        const all = this.AllOption()
        this.sourceFilters.Add(all)
        const seen = new Set<string>()
        let keep: OptionViewModel<string> = all
        for (const template of this.all)
        {
            if (seen.has(template.sourceId))
            {
                continue
            }
            seen.add(template.sourceId)
            const option = new OptionViewModel(template.sourceId, TemplateLabels.ScopeLabel(template.scope))
            this.sourceFilters.Add(option)
            if (template.sourceId === current)
            {
                keep = option
            }
        }
        this.selectedSource = keep
        this.RaisePropertyChanged(TemplatesPageViewModel.SelectedSourceProperty, undefined, this.selectedSource)
    }

    private ApplyFilter(): void
    {
        const source = this.selectedSource?.Value ?? TemplatesPageViewModel.AllSourcesValue
        const needle = this.filterText.trim().toLowerCase()
        const had = this.HasTemplates
        for (const row of this.rows.ToArray())
        {
            row.dispose()
        }
        this.rows.Clear()
        for (const template of this.all)
        {
            if (source !== TemplatesPageViewModel.AllSourcesValue && template.sourceId !== source)
            {
                continue
            }
            if (needle.length > 0 && !this.Matches(template, needle))
            {
                continue
            }
            this.rows.Add(new TemplateRowViewModel(template, this.openCommand, this.deleteCommand))
        }
        this.RaisePropertyChanged(TemplatesPageViewModel.HasTemplatesProperty, had, this.HasTemplates)
        this.RaisePropertyChanged(TemplatesPageViewModel.HasNoTemplatesProperty, !had, this.HasNoTemplates)
    }

    private Matches(template: TemplateDto, needle: string): boolean
    {
        return template.id.toLowerCase().includes(needle) || template.displayName.toLowerCase().includes(needle)
    }

    private AllOption(): OptionViewModel<string>
    {
        return new OptionViewModel(TemplatesPageViewModel.AllSourcesValue, TemplatesPageViewModel.AllSourcesLabel)
    }

    private Open(row: unknown): void
    {
        if (row instanceof TemplateRowViewModel)
        {
            this.section.OpenTemplate(row.Id)
        }
    }

    private async Delete(row: unknown): Promise<void>
    {
        if (!(row instanceof TemplateRowViewModel))
        {
            return
        }
        const id = row.Id
        await this.ConfirmByName(this.section.Dialogs,
        {
            Expected: id,
            Title: TemplatesPageViewModel.DeleteTitle,
            Message: `Deleting "${id}" removes it from the org catalog. Instances already deployed from it are not affected.`,
            Action: async () => { await this.Session.Client.DeleteTemplate(id) },
            OnConfirmed: async () => { await this.Refresh() },
        })
    }

    private New(): Promise<void>
    {
        return this.OpenCreate(this.section.Dialogs, dialogs => new NewTemplateDialogViewModel(this.Session, dialogs),
            TemplatesPageViewModel.NewTitle, () => this.Refresh())
    }
}
