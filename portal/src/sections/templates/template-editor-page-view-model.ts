import { ObservableCollection, RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { OptionViewModel } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { Observable } from '@pragmatic-tech-ai/todl-runtime'
import { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import type {
    GovernanceTier,
    PublishTemplateInput,
    TemplateCapability,
    TemplateComponentDto,
    TemplateParameterDto,
    TemplateParameterKind,
    TemplateSourceDto,
} from '../../portal-types.js'
import type { TemplatesSectionService } from './templates-section-service.js'

// One choice in a component's Source combobox: a real source (its endpoint composes the chart reference) or the
// Custom option (the operator types a full reference that is used as-is).
export interface ComponentSourceOption
{
    Id: string
    Label: string
    Endpoint: string
    IsCustom: boolean
    Placeholder: string
}

// One editable payload component in the editor: its name, the Source it comes from (a combobox), the image/chart
// reference within that source, and an optional digest to pin it. The published chart is composed from the chosen
// source's endpoint and the reference; the Custom option passes the reference through as a full chart reference.
// Remove drops the row from the editor's component list (an editor always keeps at least one, enforced on save).
export class EditableComponentRowViewModel extends Observable
{
    private static readonly NameProperty = 'Name'
    private static readonly SelectedSourceProperty = 'SelectedSource'
    private static readonly ReferenceProperty = 'Reference'
    private static readonly ReferencePlaceholderProperty = 'ReferencePlaceholder'
    private static readonly DigestProperty = 'Digest'
    private static readonly NoText = ''
    private static readonly PathSeparator = '/'

    private readonly removeCommand: RelayCommand
    private readonly sources = new ObservableCollection<OptionViewModel<ComponentSourceOption>>()
    private name = EditableComponentRowViewModel.NoText
    private selectedSource: OptionViewModel<ComponentSourceOption>
    private reference = EditableComponentRowViewModel.NoText
    private digest = EditableComponentRowViewModel.NoText

    public constructor(remove: (row: EditableComponentRowViewModel) => void, options: readonly ComponentSourceOption[], initial?: TemplateComponentDto)
    {
        super()
        this.removeCommand = new RelayCommand(() => remove(this))
        for (const option of options)
        {
            this.sources.Add(new OptionViewModel(option, option.Label))
        }
        this.selectedSource = this.sources.ToArray()[0]
        if (initial !== undefined)
        {
            this.name = initial.name
            this.digest = initial.digest ?? EditableComponentRowViewModel.NoText
            this.Decompose(initial.chart)
        }
    }

    public get Name(): string
    {
        return this.name
    }

    public set Name(value: string)
    {
        const old = this.name
        this.name = value
        this.RaisePropertyChanged(EditableComponentRowViewModel.NameProperty, old, value)
    }

    public get Sources(): ObservableCollection<OptionViewModel<ComponentSourceOption>>
    {
        return this.sources
    }

    public get SelectedSource(): OptionViewModel<ComponentSourceOption>
    {
        return this.selectedSource
    }

    public set SelectedSource(value: OptionViewModel<ComponentSourceOption>)
    {
        const old = this.selectedSource
        this.selectedSource = value
        this.RaisePropertyChanged(EditableComponentRowViewModel.SelectedSourceProperty, old, value)
        this.RaisePropertyChanged(EditableComponentRowViewModel.ReferencePlaceholderProperty, undefined, this.ReferencePlaceholder)
    }

    public get Reference(): string
    {
        return this.reference
    }

    public set Reference(value: string)
    {
        const old = this.reference
        this.reference = value
        this.RaisePropertyChanged(EditableComponentRowViewModel.ReferenceProperty, old, value)
    }

    // A hint that follows the chosen source (a Docker Hub image vs an OCI chart path vs a full custom reference).
    public get ReferencePlaceholder(): string
    {
        return this.selectedSource?.Value.Placeholder ?? EditableComponentRowViewModel.NoText
    }

    public get Digest(): string
    {
        return this.digest
    }

    public set Digest(value: string)
    {
        const old = this.digest
        this.digest = value
        this.RaisePropertyChanged(EditableComponentRowViewModel.DigestProperty, old, value)
    }

    public get RemoveCommand(): RelayCommand
    {
        return this.removeCommand
    }

    public get IsComplete(): boolean
    {
        return this.name.trim().length > 0 && this.reference.trim().length > 0
    }

    // The component this row publishes: the chart composed from the source + reference, digest only when pinned.
    public ToDto(): TemplateComponentDto
    {
        const digest = this.digest.trim()
        return { name: this.name.trim(), chart: this.Compose(), ...(digest.length > 0 ? { digest } : {}) }
    }

    // The full chart reference: the Custom option passes the reference through; a real source prefixes its endpoint.
    private Compose(): string
    {
        const reference = this.reference.trim()
        const option = this.selectedSource?.Value
        if (option === undefined || option.IsCustom || option.Endpoint.length === 0)
        {
            return reference
        }
        const endpoint = option.Endpoint.replace(/\/+$/, '')
        const within = reference.replace(/^\/+/, '')
        return within.length > 0 ? endpoint + EditableComponentRowViewModel.PathSeparator + within : endpoint
    }

    // Prefills the Source + reference from an existing chart: the source whose endpoint prefixes the chart, else Custom.
    private Decompose(chart: string): void
    {
        const options = this.sources.ToArray()
        const match = options.find(option => !option.Value.IsCustom && option.Value.Endpoint.length > 0 && this.Under(chart, option.Value.Endpoint))
        if (match !== undefined)
        {
            this.selectedSource = match
            const endpoint = match.Value.Endpoint.replace(/\/+$/, '')
            this.reference = chart === endpoint ? EditableComponentRowViewModel.NoText : chart.slice(endpoint.length).replace(/^\/+/, '')
            return
        }
        const custom = options.find(option => option.Value.IsCustom)
        if (custom !== undefined)
        {
            this.selectedSource = custom
        }
        this.reference = chart
    }

    private Under(chart: string, endpoint: string): boolean
    {
        const trimmed = endpoint.replace(/\/+$/, '')
        return chart === trimmed || chart.startsWith(trimmed + EditableComponentRowViewModel.PathSeparator)
    }
}

// One editable parameter in the editor: its name, type, whether an instance must fill it, an optional default, the
// allowed values of an enum parameter (comma separated), and optional help. Remove drops the row.
export class EditableParameterRowViewModel extends Observable
{
    private static readonly NameProperty = 'Name'
    private static readonly SelectedTypeProperty = 'SelectedType'
    private static readonly RequiredProperty = 'Required'
    private static readonly DefaultProperty = 'Default'
    private static readonly ValuesProperty = 'Values'
    private static readonly HelpProperty = 'Help'
    private static readonly NoText = ''
    private static readonly StringKind: TemplateParameterKind = 'string'
    private static readonly NumberKind: TemplateParameterKind = 'number'
    private static readonly BooleanKind: TemplateParameterKind = 'boolean'
    private static readonly EnumKind: TemplateParameterKind = 'enum'
    private static readonly StringLabel = 'Text'
    private static readonly NumberLabel = 'Number'
    private static readonly BooleanLabel = 'Boolean'
    private static readonly EnumLabel = 'Enum (allowed values)'
    private static readonly ValueSeparator = ','

    private readonly removeCommand: RelayCommand
    private readonly types = new ObservableCollection<OptionViewModel<TemplateParameterKind>>()
    private name = EditableParameterRowViewModel.NoText
    private selectedType: OptionViewModel<TemplateParameterKind>
    private required = false
    private defaultValue = EditableParameterRowViewModel.NoText
    private values = EditableParameterRowViewModel.NoText
    private help = EditableParameterRowViewModel.NoText

    public constructor(remove: (row: EditableParameterRowViewModel) => void, initial?: TemplateParameterDto)
    {
        super()
        this.removeCommand = new RelayCommand(() => remove(this))
        const string = new OptionViewModel(EditableParameterRowViewModel.StringKind, EditableParameterRowViewModel.StringLabel)
        this.types.Add(string)
        this.types.Add(new OptionViewModel(EditableParameterRowViewModel.NumberKind, EditableParameterRowViewModel.NumberLabel))
        this.types.Add(new OptionViewModel(EditableParameterRowViewModel.BooleanKind, EditableParameterRowViewModel.BooleanLabel))
        this.types.Add(new OptionViewModel(EditableParameterRowViewModel.EnumKind, EditableParameterRowViewModel.EnumLabel))
        this.selectedType = string
        if (initial !== undefined)
        {
            this.name = initial.name
            this.selectedType = this.types.ToArray().find(option => option.Value === initial.type) ?? string
            this.required = initial.required
            this.defaultValue = initial.default ?? EditableParameterRowViewModel.NoText
            this.values = initial.values !== undefined ? initial.values.join(EditableParameterRowViewModel.ValueSeparator + ' ') : EditableParameterRowViewModel.NoText
            this.help = initial.help ?? EditableParameterRowViewModel.NoText
        }
    }

    public get Name(): string
    {
        return this.name
    }

    public set Name(value: string)
    {
        const old = this.name
        this.name = value
        this.RaisePropertyChanged(EditableParameterRowViewModel.NameProperty, old, value)
    }

    public get Types(): ObservableCollection<OptionViewModel<TemplateParameterKind>>
    {
        return this.types
    }

    public get SelectedType(): OptionViewModel<TemplateParameterKind>
    {
        return this.selectedType
    }

    public set SelectedType(value: OptionViewModel<TemplateParameterKind>)
    {
        const old = this.selectedType
        this.selectedType = value
        this.RaisePropertyChanged(EditableParameterRowViewModel.SelectedTypeProperty, old, value)
    }

    public get Required(): boolean
    {
        return this.required
    }

    public set Required(value: boolean)
    {
        const old = this.required
        this.required = value
        this.RaisePropertyChanged(EditableParameterRowViewModel.RequiredProperty, old, value)
    }

    public get Default(): string
    {
        return this.defaultValue
    }

    public set Default(value: string)
    {
        const old = this.defaultValue
        this.defaultValue = value
        this.RaisePropertyChanged(EditableParameterRowViewModel.DefaultProperty, old, value)
    }

    public get Values(): string
    {
        return this.values
    }

    public set Values(value: string)
    {
        const old = this.values
        this.values = value
        this.RaisePropertyChanged(EditableParameterRowViewModel.ValuesProperty, old, value)
    }

    public get Help(): string
    {
        return this.help
    }

    public set Help(value: string)
    {
        const old = this.help
        this.help = value
        this.RaisePropertyChanged(EditableParameterRowViewModel.HelpProperty, old, value)
    }

    public get RemoveCommand(): RelayCommand
    {
        return this.removeCommand
    }

    public get HasName(): boolean
    {
        return this.name.trim().length > 0
    }

    // True when the parameter is an enum type with no allowed values listed — an enum parameter an instance could
    // never satisfy.
    public get IsEnumWithoutValues(): boolean
    {
        return this.selectedType.Value === EditableParameterRowViewModel.EnumKind && this.ParsedValues().length === 0
    }

    // The parameter this row publishes. Values are carried only for an enum type; a default only when given.
    public ToDto(): TemplateParameterDto
    {
        const kind = this.selectedType.Value
        const defaultValue = this.defaultValue.trim()
        const parsedValues = this.ParsedValues()
        const help = this.help.trim()
        return {
            name: this.name.trim(),
            type: kind,
            required: this.required,
            ...(defaultValue.length > 0 ? { default: defaultValue } : {}),
            ...(kind === EditableParameterRowViewModel.EnumKind && parsedValues.length > 0 ? { values: parsedValues } : {}),
            ...(help.length > 0 ? { help } : {}),
        }
    }

    private ParsedValues(): string[]
    {
        return this.values
            .split(EditableParameterRowViewModel.ValueSeparator)
            .map(value => value.trim())
            .filter(value => value.length > 0)
    }
}

// One platform capability the template can opt into, shown as a toggle in the editor.
export class CapabilityToggleViewModel extends Observable
{
    private static readonly IsOnProperty = 'IsOn'

    private isOn = false

    public constructor(public readonly Capability: TemplateCapability, public readonly Label: string, public readonly Hint: string)
    {
        super()
    }

    public get IsOn(): boolean
    {
        return this.isOn
    }

    public set IsOn(value: boolean)
    {
        const old = this.isOn
        this.isOn = value
        this.RaisePropertyChanged(CapabilityToggleViewModel.IsOnProperty, old, value)
    }
}

// The template editor: composes a template's payload components, its parameter schema, declared capabilities,
// placement needs and governance tier, then publishes it into the org catalog (platform-admin only). The one
// authoring surface for both a new template and an edit of an org-catalog one; a read-only global/configured
// template cannot be opened here. Save validates on submit (an empty field or an enum parameter with no values is
// reported inline) and returns to the library refreshed.
export class TemplateEditorPageViewModel extends PortalPageViewModel
{
    private static readonly IdProperty = 'Id'
    private static readonly VersionProperty = 'Version'
    private static readonly DisplayNameProperty = 'DisplayName'
    private static readonly DescriptionProperty = 'Description'
    private static readonly SlotsProperty = 'Slots'
    private static readonly CpuProperty = 'Cpu'
    private static readonly MemoryProperty = 'Memory'
    private static readonly SingletonProperty = 'Singleton'
    private static readonly SelectedTierProperty = 'SelectedTier'
    private static readonly NoText = ''
    private static readonly SupervisedTier: GovernanceTier = 'supervised'
    private static readonly AutonomousTier: GovernanceTier = 'autonomous'
    private static readonly SupervisedLabel = 'Supervised (approval gated)'
    private static readonly AutonomousLabel = 'Autonomous (no approval)'
    private static readonly DefaultSlots = '1'
    private static readonly NewHeader = 'New template'
    private static readonly EditHeaderPrefix = 'Edit '
    private static readonly HelmKind = 'helm' as const
    private static readonly IdRequiredMessage = 'Give the template an id.'
    private static readonly VersionRequiredMessage = 'Give the template a version.'
    private static readonly DisplayNameRequiredMessage = 'Give the template a display name.'
    private static readonly ComponentRequiredMessage = 'Add at least one payload component.'
    private static readonly ComponentIncompleteMessage = 'Every component needs a name and an image/chart reference.'
    private static readonly OrgCatalogSourceId = 'org-catalog'
    private static readonly DockerHubKind = 'docker-hub'
    private static readonly CustomSourceLabel = 'Custom (full reference)'
    private static readonly CustomPlaceholder = 'e.g. oci://ghcr.io/acme/charts/web or docker.io/library/nginx'
    private static readonly DockerHubPlaceholder = 'e.g. library/nginx:latest'
    private static readonly OciPlaceholder = 'e.g. charts/web'
    private static readonly ParameterNameMessage = 'Every parameter needs a name.'
    private static readonly EnumValuesMessage = 'An enum parameter needs at least one allowed value.'
    private static readonly SlotsMessage = 'Slots must be a whole number of 0 or more.'

    private readonly tiers = new ObservableCollection<OptionViewModel<GovernanceTier>>()
    private readonly components = new ObservableCollection<EditableComponentRowViewModel>()
    private readonly parameters = new ObservableCollection<EditableParameterRowViewModel>()
    private readonly capabilities = new ObservableCollection<CapabilityToggleViewModel>()
    private readonly addComponentCommand: RelayCommand
    private readonly addParameterCommand: RelayCommand
    private readonly saveCommand: RelayCommand
    private readonly cancelCommand: RelayCommand
    private readonly removeComponent: (row: EditableComponentRowViewModel) => void
    private readonly removeParameter: (row: EditableParameterRowViewModel) => void
    private readonly editId: string | undefined
    private componentSourceOptions: readonly ComponentSourceOption[]
    private id = TemplateEditorPageViewModel.NoText
    private version = TemplateEditorPageViewModel.NoText
    private displayName = TemplateEditorPageViewModel.NoText
    private description = TemplateEditorPageViewModel.NoText
    private slots = TemplateEditorPageViewModel.DefaultSlots
    private cpu = TemplateEditorPageViewModel.NoText
    private memory = TemplateEditorPageViewModel.NoText
    private singleton = false
    private selectedTier: OptionViewModel<GovernanceTier>

    public constructor(session: PortalSessionService, private readonly section: TemplatesSectionService, editId?: string)
    {
        super(session)
        this.editId = editId
        this.componentSourceOptions = [TemplateEditorPageViewModel.CustomOption()]
        this.removeComponent = (row): void => { this.components.Remove(row) }
        this.removeParameter = (row): void => { this.parameters.Remove(row) }
        const supervised = new OptionViewModel(TemplateEditorPageViewModel.SupervisedTier, TemplateEditorPageViewModel.SupervisedLabel)
        this.tiers.Add(supervised)
        this.tiers.Add(new OptionViewModel(TemplateEditorPageViewModel.AutonomousTier, TemplateEditorPageViewModel.AutonomousLabel))
        this.selectedTier = supervised
        this.BuildCapabilities()
        this.addComponentCommand = new RelayCommand(() => this.AddComponent())
        this.addParameterCommand = new RelayCommand(() => this.AddParameter())
        this.saveCommand = this.MutatingCommand(() => this.Save())
        this.cancelCommand = new RelayCommand(() => this.section.Back())
    }

    public get IsEdit(): boolean
    {
        return this.editId !== undefined
    }

    // The id is set at publish and fixed afterwards: editable only when authoring a new template.
    public get IsIdEditable(): boolean
    {
        return this.editId === undefined
    }

    public get Header(): string
    {
        return this.editId === undefined ? TemplateEditorPageViewModel.NewHeader : TemplateEditorPageViewModel.EditHeaderPrefix + this.editId
    }

    public get Id(): string
    {
        return this.id
    }

    public set Id(value: string)
    {
        if (this.editId !== undefined)
        {
            return
        }
        const old = this.id
        this.id = value
        this.RaisePropertyChanged(TemplateEditorPageViewModel.IdProperty, old, value)
    }

    public get Version(): string
    {
        return this.version
    }

    public set Version(value: string)
    {
        const old = this.version
        this.version = value
        this.RaisePropertyChanged(TemplateEditorPageViewModel.VersionProperty, old, value)
    }

    public get DisplayName(): string
    {
        return this.displayName
    }

    public set DisplayName(value: string)
    {
        const old = this.displayName
        this.displayName = value
        this.RaisePropertyChanged(TemplateEditorPageViewModel.DisplayNameProperty, old, value)
    }

    public get Description(): string
    {
        return this.description
    }

    public set Description(value: string)
    {
        const old = this.description
        this.description = value
        this.RaisePropertyChanged(TemplateEditorPageViewModel.DescriptionProperty, old, value)
    }

    public get Slots(): string
    {
        return this.slots
    }

    public set Slots(value: string)
    {
        const old = this.slots
        this.slots = value
        this.RaisePropertyChanged(TemplateEditorPageViewModel.SlotsProperty, old, value)
    }

    public get Cpu(): string
    {
        return this.cpu
    }

    public set Cpu(value: string)
    {
        const old = this.cpu
        this.cpu = value
        this.RaisePropertyChanged(TemplateEditorPageViewModel.CpuProperty, old, value)
    }

    public get Memory(): string
    {
        return this.memory
    }

    public set Memory(value: string)
    {
        const old = this.memory
        this.memory = value
        this.RaisePropertyChanged(TemplateEditorPageViewModel.MemoryProperty, old, value)
    }

    public get Singleton(): boolean
    {
        return this.singleton
    }

    public set Singleton(value: boolean)
    {
        const old = this.singleton
        this.singleton = value
        this.RaisePropertyChanged(TemplateEditorPageViewModel.SingletonProperty, old, value)
    }

    public get Tiers(): ObservableCollection<OptionViewModel<GovernanceTier>>
    {
        return this.tiers
    }

    public get SelectedTier(): OptionViewModel<GovernanceTier>
    {
        return this.selectedTier
    }

    public set SelectedTier(value: OptionViewModel<GovernanceTier>)
    {
        const old = this.selectedTier
        this.selectedTier = value
        this.RaisePropertyChanged(TemplateEditorPageViewModel.SelectedTierProperty, old, value)
    }

    public get Components(): ObservableCollection<EditableComponentRowViewModel>
    {
        return this.components
    }

    public get Parameters(): ObservableCollection<EditableParameterRowViewModel>
    {
        return this.parameters
    }

    public get Capabilities(): ObservableCollection<CapabilityToggleViewModel>
    {
        return this.capabilities
    }

    public get AddComponentCommand(): RelayCommand
    {
        return this.addComponentCommand
    }

    public get AddParameterCommand(): RelayCommand
    {
        return this.addParameterCommand
    }

    public get SaveCommand(): RelayCommand
    {
        return this.saveCommand
    }

    public get CancelCommand(): RelayCommand
    {
        return this.cancelCommand
    }

    protected override async LoadCore(): Promise<boolean>
    {
        const generation = this.LoadGeneration
        const sources = await this.Session.Client.ListTemplateSources()
        const template = this.editId !== undefined ? await this.Session.Client.GetTemplate(this.editId) : undefined
        if (generation !== this.LoadGeneration)
        {
            return false
        }
        this.componentSourceOptions = this.BuildComponentSourceOptions(sources)
        if (template === undefined)
        {
            // New template: start with one empty component (keeping any the operator already added on a reload).
            if (this.components.Count === 0)
            {
                this.AddComponent()
            }
            return true
        }
        this.id = template.id
        this.version = template.version
        this.displayName = template.displayName
        this.description = template.description ?? TemplateEditorPageViewModel.NoText
        this.slots = String(template.placement.slots)
        this.cpu = template.placement.cpu ?? TemplateEditorPageViewModel.NoText
        this.memory = template.placement.memory ?? TemplateEditorPageViewModel.NoText
        this.singleton = template.placement.singleton
        this.selectedTier = this.tiers.ToArray().find(option => option.Value === template.governance.defaultTier) ?? this.selectedTier
        this.components.Clear()
        for (const component of template.payload.components)
        {
            this.components.Add(new EditableComponentRowViewModel(this.removeComponent, this.componentSourceOptions, component))
        }
        if (this.components.Count === 0)
        {
            this.AddComponent()
        }
        this.parameters.Clear()
        for (const parameter of template.parameters)
        {
            this.parameters.Add(new EditableParameterRowViewModel(this.removeParameter, parameter))
        }
        const declared = new Set<TemplateCapability>(template.capabilities)
        for (const toggle of this.capabilities.ToArray())
        {
            toggle.IsOn = declared.has(toggle.Capability)
        }
        this.RaiseAll()
        return true
    }

    // The component Source combobox options: each enabled source (except the org catalog, which is the publish
    // destination, not a payload source), prefixing the reference with its endpoint, plus a Custom full-reference option.
    private BuildComponentSourceOptions(sources: readonly TemplateSourceDto[]): readonly ComponentSourceOption[]
    {
        const real = sources
            .filter(source => source.enabled && source.id !== TemplateEditorPageViewModel.OrgCatalogSourceId)
            .map(source => (
            {
                Id: source.id,
                Label: source.displayName,
                Endpoint: source.endpoint,
                IsCustom: false,
                Placeholder: source.kind === TemplateEditorPageViewModel.DockerHubKind ? TemplateEditorPageViewModel.DockerHubPlaceholder : TemplateEditorPageViewModel.OciPlaceholder,
            }))
        return [...real, TemplateEditorPageViewModel.CustomOption()]
    }

    private static CustomOption(): ComponentSourceOption
    {
        return { Id: '', Label: TemplateEditorPageViewModel.CustomSourceLabel, Endpoint: '', IsCustom: true, Placeholder: TemplateEditorPageViewModel.CustomPlaceholder }
    }

    private BuildCapabilities(): void
    {
        this.capabilities.Add(new CapabilityToggleViewModel('identity', 'Identity', 'A realm and sign-in for the instance.'))
        this.capabilities.Add(new CapabilityToggleViewModel('ingress', 'Ingress', 'A routed, TLS-terminated hostname.'))
        this.capabilities.Add(new CapabilityToggleViewModel('graph', 'Graph', 'A graph store the instance reads and writes.'))
        this.capabilities.Add(new CapabilityToggleViewModel('persistence', 'Persistence', 'Durable storage that survives a restart.'))
        this.capabilities.Add(new CapabilityToggleViewModel('egress', 'Egress', 'Outbound network access beyond the hive.'))
    }

    private AddComponent(): void
    {
        this.components.Add(new EditableComponentRowViewModel(this.removeComponent, this.componentSourceOptions))
    }

    private AddParameter(): void
    {
        this.parameters.Add(new EditableParameterRowViewModel(this.removeParameter))
    }

    private async Save(): Promise<void>
    {
        const input = this.BuildInput()
        await this.Session.Client.PublishTemplate(input)
        await this.section.BackAndRefresh()
    }

    // Validates every field and builds the publish body, throwing a reported message on the first problem.
    private BuildInput(): PublishTemplateInput
    {
        const id = this.id.trim()
        if (id.length === 0)
        {
            throw new Error(TemplateEditorPageViewModel.IdRequiredMessage)
        }
        const version = this.version.trim()
        if (version.length === 0)
        {
            throw new Error(TemplateEditorPageViewModel.VersionRequiredMessage)
        }
        const displayName = this.displayName.trim()
        if (displayName.length === 0)
        {
            throw new Error(TemplateEditorPageViewModel.DisplayNameRequiredMessage)
        }
        const componentRows = this.components.ToArray()
        if (componentRows.length === 0)
        {
            throw new Error(TemplateEditorPageViewModel.ComponentRequiredMessage)
        }
        if (componentRows.some(row => !row.IsComplete))
        {
            throw new Error(TemplateEditorPageViewModel.ComponentIncompleteMessage)
        }
        const parameterRows = this.parameters.ToArray()
        if (parameterRows.some(row => !row.HasName))
        {
            throw new Error(TemplateEditorPageViewModel.ParameterNameMessage)
        }
        if (parameterRows.some(row => row.IsEnumWithoutValues))
        {
            throw new Error(TemplateEditorPageViewModel.EnumValuesMessage)
        }
        const slots = Number(this.slots.trim())
        if (!Number.isInteger(slots) || slots < 0)
        {
            throw new Error(TemplateEditorPageViewModel.SlotsMessage)
        }
        const description = this.description.trim()
        const cpu = this.cpu.trim()
        const memory = this.memory.trim()
        return {
            id,
            version,
            displayName,
            ...(description.length > 0 ? { description } : {}),
            payload: { kind: TemplateEditorPageViewModel.HelmKind, components: componentRows.map(row => row.ToDto()) },
            parameters: parameterRows.map(row => row.ToDto()),
            placement:
            {
                slots,
                ...(cpu.length > 0 ? { cpu } : {}),
                ...(memory.length > 0 ? { memory } : {}),
                singleton: this.singleton,
            },
            capabilities: this.capabilities.ToArray().filter(toggle => toggle.IsOn).map(toggle => toggle.Capability),
            governance: { defaultTier: this.selectedTier.Value },
        }
    }

    private RaiseAll(): void
    {
        this.RaisePropertyChanged(TemplateEditorPageViewModel.IdProperty, undefined, this.id)
        this.RaisePropertyChanged(TemplateEditorPageViewModel.VersionProperty, undefined, this.version)
        this.RaisePropertyChanged(TemplateEditorPageViewModel.DisplayNameProperty, undefined, this.displayName)
        this.RaisePropertyChanged(TemplateEditorPageViewModel.DescriptionProperty, undefined, this.description)
        this.RaisePropertyChanged(TemplateEditorPageViewModel.SlotsProperty, undefined, this.slots)
        this.RaisePropertyChanged(TemplateEditorPageViewModel.CpuProperty, undefined, this.cpu)
        this.RaisePropertyChanged(TemplateEditorPageViewModel.MemoryProperty, undefined, this.memory)
        this.RaisePropertyChanged(TemplateEditorPageViewModel.SingletonProperty, undefined, this.singleton)
        this.RaisePropertyChanged(TemplateEditorPageViewModel.SelectedTierProperty, undefined, this.selectedTier)
    }
}
