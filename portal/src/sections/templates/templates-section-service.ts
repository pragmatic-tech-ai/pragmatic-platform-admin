import { ServiceKey, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { PortalSectionService } from '../../shell/portal-section-service.js'
import type { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import { TemplatesPageViewModel } from './templates-page-view-model.js'
import { TemplateDetailPageViewModel } from './template-detail-page-view-model.js'
import { TemplateEditorPageViewModel } from './template-editor-page-view-model.js'
import { TemplateSourcesPageViewModel } from './template-sources-page-view-model.js'

// The Hive Templates rail section: the template library across the org's enabled sources, then a template's detail,
// and the sources surface where an admin manages which sources the library reads. Reading the catalog is open to any
// operator; publishing, deleting and source changes are platform-admin (Operator) only, gated by the page commands.
export class TemplatesSectionService extends PortalSectionService
{
    public static readonly Key = new ServiceKey<TemplatesSectionService>('TemplatesSectionService')

    public constructor(provider: IServiceProvider)
    {
        super(provider)
    }

    // Shows one template's read-only detail (manifest, parameters, payload components), with Delete for an
    // org-catalog template.
    public OpenTemplate(id: string): void
    {
        this.Present(new TemplateDetailPageViewModel(this.Session, this, id))
    }

    // Opens the editor to author a new template, published into the org catalog (platform-admin only).
    public OpenNewTemplate(): void
    {
        this.Present(new TemplateEditorPageViewModel(this.Session, this))
    }

    // Opens the editor on an existing org-catalog template, prefilled; saving republishes it under the same id.
    public OpenEditTemplate(id: string): void
    {
        this.Present(new TemplateEditorPageViewModel(this.Session, this, id))
    }

    // Shows the template sources: the built-in global and org-catalog sources, then any the admin configured.
    public OpenSources(): void
    {
        this.Present(new TemplateSourcesPageViewModel(this.Session, this))
    }

    protected override CreateRoot(): PortalPageViewModel
    {
        return new TemplatesPageViewModel(this.Session, this)
    }
}
