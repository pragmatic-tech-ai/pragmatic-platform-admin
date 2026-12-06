import { ServiceProvider, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { Capability } from '@pragmatic-tech-ai/mural/framework/shell/module.js'
import { NavigationDestination, NavigationService } from '@pragmatic-tech-ai/mural/framework/shell/services/navigation-service.js'

// The portal's rail. Sections present their pages full-width in the content
// region, so the left side pane stays hidden: the stock service reveals it on
// every selection and toggles it on re-click; this subclass forces it closed
// after both. Registered at the app root against NavigationService.Key, so
// EditorShell skips its default.
export class PortalNavigationService extends NavigationService
{
    public constructor(provider: IServiceProvider)
    {
        super(provider)
        this.PopulateFromModules()
        if (this.SelectedItem === undefined && this.Items.Count > 0)
        {
            this.SelectedItem = this.Items.Get(0)
        }
        this.SidePaneVisible = false
    }

    protected override syncActiveService(): void
    {
        super.syncActiveService()
        this.SidePaneVisible = false
    }

    protected override onDestinationActivated(dest: NavigationDestination): void
    {
        super.onDestinationActivated(dest)
        this.SidePaneVisible = false
    }

    // Applies the signed-in operator's role to the rail: an operator-only section (its service reports RequiresOperator)
    // is removed from the rail for a read-only operator. Called once the session is known (the boot), after the rail is
    // populated. Idempotent and a no-op for an operator.
    public ApplyRoleVisibility(canMutate: boolean): void
    {
        if (canMutate)
        {
            return
        }
        for (const item of this.Items.ToArray())
        {
            if (this.IsOperatorOnly(item))
            {
                this.Items.Remove(item)
            }
        }
    }

    private IsOperatorOnly(item: unknown): boolean
    {
        const capability = item instanceof NavigationDestination ? item.Capability : item
        if (!(capability instanceof Capability) || capability.ServiceKey === undefined)
        {
            return false
        }
        // Mirrors PortalSectionService.BringToFront: tokenFor passes a ServiceKey through and maps a class to its Key.
        const token = ServiceProvider.tokenFor(capability.ServiceKey as unknown as Function)
        const service = this.Provider.get(token) as { RequiresOperator?: unknown } | undefined
        return service?.RequiresOperator === true
    }
}
