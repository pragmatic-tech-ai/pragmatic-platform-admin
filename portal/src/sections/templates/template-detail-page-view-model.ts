import { ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { Observable } from '@pragmatic-tech-ai/todl-runtime'
import { PortalDates } from '../../portal-dates.js'
import { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import type { TemplateComponentDto, TemplateDto, TemplateParameterDto } from '../../portal-types.js'
import { TemplateLabels } from './template-labels.js'
import type { TemplatesSectionService } from './templates-section-service.js'

// One payload component on the detail page: its name, the chart reference, and the digest it is pinned to.
export class TemplateComponentRowViewModel extends Observable
{
    private static readonly NoDigestLabel = '—'

    public constructor(private readonly component: TemplateComponentDto)
    {
        super()
    }

    public get Name(): string
    {
        return this.component.name
    }

    public get Chart(): string
    {
        return this.component.chart
    }

    public get DigestLabel(): string
    {
        return this.component.digest !== undefined && this.component.digest.length > 0 ? this.component.digest : TemplateComponentRowViewModel.NoDigestLabel
    }
}

// One parameter on the detail page: its name, type, whether it is required, its default, and the allowed values of an
// enum parameter.
export class TemplateParameterRowViewModel extends Observable
{
    private static readonly RequiredLabel = 'Required'
    private static readonly OptionalLabel = 'Optional'
    private static readonly NoneLabel = '—'
    private static readonly ValueSeparator = ', '

    public constructor(private readonly parameter: TemplateParameterDto)
    {
        super()
    }

    public get Name(): string
    {
        return this.parameter.name
    }

    public get TypeLabel(): string
    {
        return this.parameter.type
    }

    public get RequiredLabel(): string
    {
        return this.parameter.required ? TemplateParameterRowViewModel.RequiredLabel : TemplateParameterRowViewModel.OptionalLabel
    }

    public get DefaultLabel(): string
    {
        return this.parameter.default !== undefined && this.parameter.default.length > 0 ? this.parameter.default : TemplateParameterRowViewModel.NoneLabel
    }

    public get ValuesLabel(): string
    {
        return this.parameter.values !== undefined && this.parameter.values.length > 0 ? this.parameter.values.join(TemplateParameterRowViewModel.ValueSeparator) : TemplateParameterRowViewModel.NoneLabel
    }
}

// One template's read-only detail: the manifest (source, version, kind, tier, capabilities), the payload components
// pinned by digest, and the parameter schema. Edit opens the editor on an org-catalog template, and Delete removes
// one (confirm by name); a read-only global/configured template shows neither.
export class TemplateDetailPageViewModel extends PortalPageViewModel
{
    private static readonly DeleteTitle = 'Delete template'
    private static readonly NoDescriptionLabel = 'No description.'
    private static readonly DisplayNameProperty = 'DisplayName'
    private static readonly VersionLabelProperty = 'VersionLabel'
    private static readonly DescriptionProperty = 'Description'
    private static readonly SourceLabelProperty = 'SourceLabel'
    private static readonly KindLabelProperty = 'KindLabel'
    private static readonly TierLabelProperty = 'TierLabel'
    private static readonly CapabilitiesLabelProperty = 'CapabilitiesLabel'
    private static readonly UpdatedLabelProperty = 'UpdatedLabel'
    private static readonly ShowsDeleteProperty = 'ShowsDelete'
    private static readonly ShowsEditProperty = 'ShowsEdit'
    private static readonly HasParametersProperty = 'HasParameters'
    private static readonly HasNoParametersProperty = 'HasNoParameters'

    private readonly components = new ObservableCollection<TemplateComponentRowViewModel>()
    private readonly parameters = new ObservableCollection<TemplateParameterRowViewModel>()
    private readonly backCommand: RelayCommand
    private readonly editCommand: RelayCommand
    private readonly deleteCommand: RelayCommand
    private template: TemplateDto | undefined

    public constructor(session: PortalSessionService, private readonly section: TemplatesSectionService, private readonly id: string)
    {
        super(session)
        this.backCommand = new RelayCommand(() => this.section.Back())
        this.editCommand = this.MutatingCommand(() => this.Edit(), () => this.template !== undefined && !this.template.readOnly)
        this.deleteCommand = this.MutatingCommand(() => this.Delete(), () => this.template !== undefined && !this.template.readOnly)
    }

    public get Id(): string
    {
        return this.id
    }

    public get DisplayName(): string
    {
        return this.template?.displayName ?? this.id
    }

    public get VersionLabel(): string
    {
        return this.template?.version ?? ''
    }

    public get Description(): string
    {
        const description = this.template?.description
        return description !== undefined && description.length > 0 ? description : TemplateDetailPageViewModel.NoDescriptionLabel
    }

    public get SourceLabel(): string
    {
        return this.template === undefined ? '' : TemplateLabels.ScopeLabel(this.template.scope)
    }

    public get KindLabel(): string
    {
        return this.template === undefined ? '' : TemplateLabels.KindLabel(this.template)
    }

    public get TierLabel(): string
    {
        return this.template === undefined ? '' : TemplateLabels.TierLabel(this.template.governance.defaultTier)
    }

    public get CapabilitiesLabel(): string
    {
        return this.template === undefined ? '' : TemplateLabels.CapabilitiesLabel(this.template.capabilities)
    }

    public get UpdatedLabel(): string
    {
        return PortalDates.DateTimeLabel(this.template?.updatedAt)
    }

    public get Components(): ObservableCollection<TemplateComponentRowViewModel>
    {
        return this.components
    }

    public get Parameters(): ObservableCollection<TemplateParameterRowViewModel>
    {
        return this.parameters
    }

    public get HasParameters(): boolean
    {
        return this.parameters.Count > 0
    }

    public get HasNoParameters(): boolean
    {
        return this.template !== undefined && this.parameters.Count === 0
    }

    // A read-only template (global or a configured source) shows no Edit or Delete; only an org-catalog template can
    // be changed here.
    public get ShowsDelete(): boolean
    {
        return this.template !== undefined && !this.template.readOnly
    }

    public get ShowsEdit(): boolean
    {
        return this.template !== undefined && !this.template.readOnly
    }

    public get BackCommand(): RelayCommand
    {
        return this.backCommand
    }

    public get EditCommand(): RelayCommand
    {
        return this.editCommand
    }

    public get DeleteCommand(): RelayCommand
    {
        return this.deleteCommand
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const template = await this.Session.Client.GetTemplate(this.id)
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.template = template
        this.components.Clear()
        for (const component of template.payload.components)
        {
            this.components.Add(new TemplateComponentRowViewModel(component))
        }
        this.parameters.Clear()
        for (const parameter of template.parameters)
        {
            this.parameters.Add(new TemplateParameterRowViewModel(parameter))
        }
        this.RaiseAll()
        return true
    }

    private RaiseAll(): void
    {
        this.RaisePropertyChanged(TemplateDetailPageViewModel.DisplayNameProperty, undefined, this.DisplayName)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.VersionLabelProperty, undefined, this.VersionLabel)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.DescriptionProperty, undefined, this.Description)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.SourceLabelProperty, undefined, this.SourceLabel)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.KindLabelProperty, undefined, this.KindLabel)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.TierLabelProperty, undefined, this.TierLabel)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.CapabilitiesLabelProperty, undefined, this.CapabilitiesLabel)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.UpdatedLabelProperty, undefined, this.UpdatedLabel)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.ShowsDeleteProperty, undefined, this.ShowsDelete)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.ShowsEditProperty, undefined, this.ShowsEdit)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.HasParametersProperty, undefined, this.HasParameters)
        this.RaisePropertyChanged(TemplateDetailPageViewModel.HasNoParametersProperty, undefined, this.HasNoParameters)
        this.editCommand.RaiseCanExecuteChanged()
        this.deleteCommand.RaiseCanExecuteChanged()
    }

    // Opens the editor on this template (the MutatingCommand greys this for a read-only operator or template).
    private Edit(): Promise<void>
    {
        if (this.template === undefined || this.template.readOnly)
        {
            return Promise.resolve()
        }
        this.section.OpenEditTemplate(this.id)
        return Promise.resolve()
    }

    private async Delete(): Promise<void>
    {
        if (this.template === undefined || this.template.readOnly)
        {
            return
        }
        const id = this.id
        await this.ConfirmByName(this.section.Dialogs,
        {
            Expected: id,
            Title: TemplateDetailPageViewModel.DeleteTitle,
            Message: `Deleting "${id}" removes it from the org catalog. Instances already deployed from it are not affected.`,
            Action: async () => { await this.Session.Client.DeleteTemplate(id) },
            OnConfirmed: async () =>
            {
                this.section.Back()
                await this.section.RefreshCurrent()
            },
        })
    }
}
