import { ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { Observable } from '@pragmatic-tech-ai/todl-runtime'
import { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import type { TemplateSourceDto } from '../../portal-types.js'
import { AddSourceDialogViewModel } from './add-source-dialog-view-model.js'
import { TemplateLabels } from './template-labels.js'
import type { TemplatesSectionService } from './templates-section-service.js'

// One template source: its name, where it points (OCI endpoint), the credential it uses shown BY REFERENCE NAME ONLY
// (never a secret value), how many templates it carries, and whether it is enabled. The built-in global and
// org-catalog sources cannot be disabled or removed, so they show no actions; a configured source can be enabled,
// disabled and removed (platform-admin only; the page's lock greys the row's buttons too).
export class TemplateSourceRowViewModel extends Observable
{
    private static readonly EnabledLabel = 'Enabled'
    private static readonly DisabledLabel = 'Disabled'
    private static readonly EnableText = 'Enable'
    private static readonly DisableText = 'Disable'
    private static readonly NoCredentialLabel = 'None (anonymous)'
    private static readonly OneTemplateLabel = '1 template'
    private static readonly ImageCatalogCountLabel = 'Image catalog'

    private readonly toggleCommand: RelayCommand
    private readonly removeCommand: RelayCommand
    private readonly forwardToggle: () => void
    private readonly forwardRemove: () => void

    public constructor(public readonly Record: TemplateSourceDto, private readonly toggle: RelayCommand, private readonly remove: RelayCommand)
    {
        super()
        this.toggleCommand = new RelayCommand(() => toggle.Execute(this), () => !this.Record.builtIn && toggle.CanExecute(this))
        this.removeCommand = new RelayCommand(() => remove.Execute(this), () => !this.Record.builtIn && remove.CanExecute(this))
        this.forwardToggle = () => this.toggleCommand.RaiseCanExecuteChanged()
        this.forwardRemove = () => this.removeCommand.RaiseCanExecuteChanged()
        toggle.AddCanExecuteChangedListener(this.forwardToggle)
        remove.AddCanExecuteChangedListener(this.forwardRemove)
    }

    // Stops following the page commands (the page drops its rows on every reload).
    public dispose(): void
    {
        this.toggle.RemoveCanExecuteChangedListener(this.forwardToggle)
        this.remove.RemoveCanExecuteChangedListener(this.forwardRemove)
    }

    public get Id(): string
    {
        return this.Record.id
    }

    public get DisplayName(): string
    {
        return this.Record.displayName
    }

    public get ScopeLabel(): string
    {
        return TemplateLabels.ScopeLabel(this.Record.scope, this.Record.displayName)
    }

    public get Endpoint(): string
    {
        return this.Record.endpoint
    }

    public get KindLabel(): string
    {
        return TemplateLabels.SourceKindLabel(this.Record.kind)
    }

    // The credential's reference name only — the stored secret value is never sent to the console or shown here.
    public get CredentialLabel(): string
    {
        return this.Record.credentialRef !== undefined && this.Record.credentialRef.length > 0 ? this.Record.credentialRef : TemplateSourceRowViewModel.NoCredentialLabel
    }

    // An image catalog (Docker Hub) carries images, not enumerated templates, so it shows its kind here instead of a count.
    public get TemplateCountLabel(): string
    {
        if (this.Record.kind === 'docker-hub')
        {
            return TemplateSourceRowViewModel.ImageCatalogCountLabel
        }
        return this.Record.templateCount === 1 ? TemplateSourceRowViewModel.OneTemplateLabel : `${this.Record.templateCount} templates`
    }

    public get StatusLabel(): string
    {
        return this.Record.enabled ? TemplateSourceRowViewModel.EnabledLabel : TemplateSourceRowViewModel.DisabledLabel
    }

    public get ToggleText(): string
    {
        return this.Record.enabled ? TemplateSourceRowViewModel.DisableText : TemplateSourceRowViewModel.EnableText
    }

    // The built-in sources (global, org catalog) cannot be disabled or removed.
    public get ShowsActions(): boolean
    {
        return !this.Record.builtIn
    }

    public get ToggleCommand(): RelayCommand
    {
        return this.toggleCommand
    }

    public get RemoveCommand(): RelayCommand
    {
        return this.removeCommand
    }
}

// The template sources surface: the built-in global and org-catalog sources, then any the admin configured. Add a
// source opens a dialog; a configured source can be enabled, disabled or removed. Reading is open to any operator;
// the mutations are platform-admin only.
export class TemplateSourcesPageViewModel extends PortalPageViewModel
{
    private static readonly AddTitle = 'Add template source'
    private static readonly RemoveTitle = 'Remove template source'

    private readonly rows = new ObservableCollection<TemplateSourceRowViewModel>()
    private readonly backCommand: RelayCommand
    private readonly addCommand: RelayCommand
    private readonly toggleCommand: RelayCommand
    private readonly removeCommand: RelayCommand

    public constructor(session: PortalSessionService, private readonly section: TemplatesSectionService)
    {
        super(session)
        this.backCommand = new RelayCommand(() => this.section.Back())
        this.addCommand = this.MutatingCommand(() => this.Add())
        this.toggleCommand = this.MutatingCommand(row => this.Toggle(row))
        this.removeCommand = this.MutatingCommand(row => this.Remove(row))
    }

    public get Sources(): ObservableCollection<TemplateSourceRowViewModel>
    {
        return this.rows
    }

    public get BackCommand(): RelayCommand
    {
        return this.backCommand
    }

    public get AddCommand(): RelayCommand
    {
        return this.addCommand
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const sources = await this.Session.Client.ListTemplateSources()
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        for (const row of this.rows.ToArray())
        {
            row.dispose()
        }
        this.rows.Clear()
        for (const source of sources)
        {
            this.rows.Add(new TemplateSourceRowViewModel(source, this.toggleCommand, this.removeCommand))
        }
        return true
    }

    private async Toggle(row: unknown): Promise<void>
    {
        if (!(row instanceof TemplateSourceRowViewModel))
        {
            return
        }
        await this.Session.Client.SetTemplateSourceEnabled(row.Id, !row.Record.enabled)
        await this.Refresh()
    }

    private async Remove(row: unknown): Promise<void>
    {
        if (!(row instanceof TemplateSourceRowViewModel))
        {
            return
        }
        const id = row.Id
        await this.ConfirmByName(this.section.Dialogs,
        {
            Expected: id,
            Title: TemplateSourcesPageViewModel.RemoveTitle,
            Message: `Removing "${id}" takes its templates out of the library. Instances already deployed are not affected.`,
            Action: async () => { await this.Session.Client.RemoveTemplateSource(id) },
            OnConfirmed: async () => { await this.Refresh() },
        })
    }

    private Add(): Promise<void>
    {
        return this.OpenCreate(this.section.Dialogs, dialogs => new AddSourceDialogViewModel(this.Session, dialogs),
            TemplateSourcesPageViewModel.AddTitle, () => this.Refresh())
    }
}
