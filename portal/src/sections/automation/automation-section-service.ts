import { ServiceKey, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { PortalSectionService } from '../../shell/portal-section-service.js'
import type { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import { AutomationPageViewModel } from './automation-page-view-model.js'

// The Automation rail section (operator.full only): the kill switch, the action catalogue with settings <= ceiling and
// per-principal overrides, and the ticket / pending lifetimes. One page.
export class AutomationSectionService extends PortalSectionService
{
    public static readonly Key = new ServiceKey<AutomationSectionService>('AutomationSectionService')

    public constructor(provider: IServiceProvider)
    {
        super(provider)
    }

    public override get RequiresOperator(): boolean
    {
        return true
    }

    protected override CreateRoot(): PortalPageViewModel
    {
        return new AutomationPageViewModel(this.Session, this)
    }
}
