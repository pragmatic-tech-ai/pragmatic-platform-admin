import type { GovernanceTier, TemplateCapability, TemplateDto, TemplateSourceKind, TemplateSourceScope } from '../../portal-types.js'

// Shared presentation of a template's manifest values: the human labels the library's rows and the detail page both
// show. Static-only; no instance state.
export class TemplateLabels
{
    private static readonly GlobalSourceLabel = 'Global · pragmatic'
    private static readonly OrgCatalogSourceLabel = 'Org catalog'
    private static readonly ConfiguredSourceLabel = 'Configured source'
    private static readonly PredefinedSourceLabel = 'Predefined'
    private static readonly OciKindLabel = 'OCI registry'
    private static readonly DockerHubKindLabel = 'Docker Hub (images)'
    private static readonly AutonomousTierLabel = 'Autonomous'
    private static readonly SupervisedTierLabel = 'Supervised'
    private static readonly SingleComponentLabel = 'Single'
    private static readonly MultiComponentLabel = 'Multi-component'
    private static readonly NoneLabel = '—'
    private static readonly CapabilitySeparator = ', '

    // The source a template or source row belongs to, as a label. A configured source shows its own display name when
    // one is given; otherwise the generic label.
    public static ScopeLabel(scope: TemplateSourceScope, configuredName?: string): string
    {
        switch (scope)
        {
            case 'global':
                return TemplateLabels.GlobalSourceLabel
            case 'org-catalog':
                return TemplateLabels.OrgCatalogSourceLabel
            case 'predefined':
                return configuredName !== undefined && configuredName.length > 0 ? configuredName : TemplateLabels.PredefinedSourceLabel
            default:
                return configuredName !== undefined && configuredName.length > 0 ? configuredName : TemplateLabels.ConfiguredSourceLabel
        }
    }

    // The kind of a source: an OCI template registry, or the Docker Hub image catalog.
    public static SourceKindLabel(kind: TemplateSourceKind): string
    {
        return kind === 'docker-hub' ? TemplateLabels.DockerHubKindLabel : TemplateLabels.OciKindLabel
    }

    public static TierLabel(tier: GovernanceTier): string
    {
        return tier === 'autonomous' ? TemplateLabels.AutonomousTierLabel : TemplateLabels.SupervisedTierLabel
    }

    // Single vs multi-component, from the payload's component count.
    public static KindLabel(template: TemplateDto): string
    {
        return template.payload.components.length > 1 ? TemplateLabels.MultiComponentLabel : TemplateLabels.SingleComponentLabel
    }

    // The declared capabilities, comma-joined; an em dash when a template declares none.
    public static CapabilitiesLabel(capabilities: readonly TemplateCapability[]): string
    {
        return capabilities.length > 0 ? capabilities.join(TemplateLabels.CapabilitySeparator) : TemplateLabels.NoneLabel
    }
}
