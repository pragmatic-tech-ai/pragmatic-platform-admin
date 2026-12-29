import { ObservableCollection } from '@pragmatic-tech-ai/mural/runtime'
import type { DialogService } from '@pragmatic-tech-ai/mural/framework/shell/services/dialog-service.js'
import { OptionViewModel } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { PortalDialogViewModel } from '../../shell/portal-dialog-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import type { GovernanceTier, PublishTemplateInput } from '../../portal-types.js'

// New template: publishes a single-component template into the org catalog. The id, a version, a display name, the
// chart the payload installs (optionally pinned by digest), and the default governance tier. A multi-component
// template (several charts, parameters, declared capabilities) is authored in the template editor (phase 4), not
// here. Returns the published template's id.
export class NewTemplateDialogViewModel extends PortalDialogViewModel<string>
{
    private static readonly IdProperty = 'Id'
    private static readonly VersionProperty = 'Version'
    private static readonly DisplayNameProperty = 'DisplayName'
    private static readonly DescriptionProperty = 'Description'
    private static readonly ChartProperty = 'Chart'
    private static readonly DigestProperty = 'Digest'
    private static readonly SelectedTierProperty = 'SelectedTier'
    private static readonly NoText = ''
    private static readonly SupervisedTier: GovernanceTier = 'supervised'
    private static readonly AutonomousTier: GovernanceTier = 'autonomous'
    private static readonly SupervisedLabel = 'Supervised (approval gated)'
    private static readonly AutonomousLabel = 'Autonomous (no approval)'
    private static readonly DefaultSlots = 1

    private readonly tiers = new ObservableCollection<OptionViewModel<GovernanceTier>>()
    private id = NewTemplateDialogViewModel.NoText
    private version = NewTemplateDialogViewModel.NoText
    private displayName = NewTemplateDialogViewModel.NoText
    private description = NewTemplateDialogViewModel.NoText
    private chart = NewTemplateDialogViewModel.NoText
    private digest = NewTemplateDialogViewModel.NoText
    private selectedTier: OptionViewModel<GovernanceTier> | undefined

    public constructor(session: PortalSessionService, dialogs: DialogService)
    {
        super(session, dialogs)
        const supervised = new OptionViewModel(NewTemplateDialogViewModel.SupervisedTier, NewTemplateDialogViewModel.SupervisedLabel)
        this.tiers.Add(supervised)
        this.tiers.Add(new OptionViewModel(NewTemplateDialogViewModel.AutonomousTier, NewTemplateDialogViewModel.AutonomousLabel))
        this.selectedTier = supervised
    }

    public get Id(): string
    {
        return this.id
    }

    public set Id(value: string)
    {
        this.SetField(NewTemplateDialogViewModel.IdProperty, this.id, value, v => { this.id = v })
    }

    public get Version(): string
    {
        return this.version
    }

    public set Version(value: string)
    {
        this.SetField(NewTemplateDialogViewModel.VersionProperty, this.version, value, v => { this.version = v })
    }

    public get DisplayName(): string
    {
        return this.displayName
    }

    public set DisplayName(value: string)
    {
        this.SetField(NewTemplateDialogViewModel.DisplayNameProperty, this.displayName, value, v => { this.displayName = v })
    }

    public get Description(): string
    {
        return this.description
    }

    public set Description(value: string)
    {
        this.SetField(NewTemplateDialogViewModel.DescriptionProperty, this.description, value, v => { this.description = v })
    }

    public get Chart(): string
    {
        return this.chart
    }

    public set Chart(value: string)
    {
        this.SetField(NewTemplateDialogViewModel.ChartProperty, this.chart, value, v => { this.chart = v })
    }

    public get Digest(): string
    {
        return this.digest
    }

    public set Digest(value: string)
    {
        this.SetField(NewTemplateDialogViewModel.DigestProperty, this.digest, value, v => { this.digest = v })
    }

    public get Tiers(): ObservableCollection<OptionViewModel<GovernanceTier>>
    {
        return this.tiers
    }

    public get SelectedTier(): OptionViewModel<GovernanceTier> | undefined
    {
        return this.selectedTier
    }

    public set SelectedTier(value: OptionViewModel<GovernanceTier> | undefined)
    {
        this.SetField(NewTemplateDialogViewModel.SelectedTierProperty, this.selectedTier, value, v => { this.selectedTier = v })
    }

    protected override get CanConfirm(): boolean
    {
        return this.id.trim().length > 0 && this.version.trim().length > 0 && this.displayName.trim().length > 0 && this.chart.trim().length > 0 && this.selectedTier !== undefined
    }

    protected override async SubmitCore(): Promise<string>
    {
        const id = this.id.trim()
        const digest = this.digest.trim()
        const description = this.description.trim()
        const tier = this.selectedTier?.Value ?? NewTemplateDialogViewModel.SupervisedTier
        const input: PublishTemplateInput =
        {
            id,
            version: this.version.trim(),
            displayName: this.displayName.trim(),
            ...(description.length > 0 ? { description } : {}),
            payload:
            {
                kind: 'helm',
                components: [{ name: id, chart: this.chart.trim(), ...(digest.length > 0 ? { digest } : {}) }],
            },
            parameters: [],
            placement: { slots: NewTemplateDialogViewModel.DefaultSlots, singleton: false },
            capabilities: [],
            governance: { defaultTier: tier },
        }
        await this.Session.Client.PublishTemplate(input)
        return id
    }
}
