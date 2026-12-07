import type { Application, IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { NavigationService } from '@pragmatic-tech-ai/mural/framework/shell/services/navigation-service.js'
import { AppShellBoot, BrowserPage, BrowserShellMount, type AppSession, type AppSessionClient, type DeepLink, type IPageReloader, type IShellApplications } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { ControlPlaneClient } from '../api-client.js'
import { ApprovalsSectionService } from '../sections/approvals/approvals-section-service.js'
import { PortalLiveUpdateBridge } from './portal-live-update-bridge.js'
import { OperatorSignInHost } from '../sign-in/operator-sign-in-host.js'
import { PortalNavigationService } from './portal-navigation-service.js'
import { PortalSessionService } from './portal-session-service.js'

// The console's two compiled applications for the shell's boot: sign-in.mu when there is no session (or the probe
// failed, with the reason on its page), app.mu (the shell) when there is one. Each is imported only when needed. The
// sign-in page asks the console whether staff sign-in is on and shows what the page's query says the last staff sign-in
// did (`search`: the console's callback lands a refused or failed one on `/?sign_in=forbidden|failed`).
export class PortalApplications implements IShellApplications<Application>
{
    private static readonly LiveUpdateFailed = 'PortalBoot: live update failed'
    private static readonly RootPath = '/'
    private static readonly NoSearch = ''

    public constructor(private readonly client: ControlPlaneClient, private readonly reloader: IPageReloader, private readonly search: string = PortalApplications.NoSearch, private readonly path: string = PortalApplications.RootPath)
    {
    }

    public async LoadSignIn(): Promise<Application>
    {
        const app = (await import('../sign-in.mu.js')).app
        await PortalApplications.PrepareSignIn(app.Services, this.search, this.path)
        return app
    }

    // The sign-in page before it mounts: the staff sign-in offer, the last staff sign-in's outcome from the query, and
    // the page's approval deep link (a staff sign-in returns to it; break-glass reloads this very page).
    public static async PrepareSignIn(services: IServiceProvider, search: string, path: string): Promise<void>
    {
        const page = services.getRequired(OperatorSignInHost.Key).Page
        page.ApplyMarker(search)
        page.KeepDeepLink(search, path)
        await page.Load()
    }

    public async LoadShell(): Promise<Application>
    {
        return (await import('../app.mu.js')).app
    }

    public ShowSignInError(app: Application, message: string): void
    {
        PortalApplications.ShowSignInError(app.Services, message)
    }

    /** Back from a staff sign-in that did not complete (`?sign_in=failed`): the sign-in page's own failed notice. */
    public ShowSignInFailed(app: Application, _message: string): void
    {
        app.Services.getRequired(OperatorSignInHost.Key).Page.ShowSignInFailed()
    }

    // The shell hands its own session client too; the portal's ControlPlaneClient (the same instance) is used.
    public StartShell(app: Application, session: AppSession, _client: AppSessionClient, deepLink?: DeepLink): Promise<void>
    {
        return PortalApplications.StartShell(app.Services, this.client, session, this.reloader, deepLink)
    }

    public Mount(app: Application): void
    {
        BrowserShellMount.Mount(app)
    }

    // The sign-in page's message when the session probe failed for a reason other than "not signed in".
    public static ShowSignInError(services: IServiceProvider, message: string): void
    {
        services.getRequired(OperatorSignInHost.Key).Page.ShowError(message)
    }

    // Wires the imported shell to the signed-in session. Importing app.mu.js composes the shell and activates the
    // first section before the session exists, so that section's first load fails. This initializes the session
    // (synchronously, before the first await), routes every control-plane change notification to the active section,
    // and resolves once the active section's page has reloaded with the session. A resolver (operator.full, who may
    // approve) gets the pending agent-approval badge and, when the page came from an approval link (`deepLink`, the
    // shell's validated `?approval=<id>`), that approval's detail in front; anyone else gets neither.
    public static async StartShell(services: IServiceProvider, client: ControlPlaneClient, session: AppSession, reloader: IPageReloader, deepLink?: DeepLink): Promise<void>
    {
        const sessionService = services.getRequired(PortalSessionService.Key)
        sessionService.Initialize(client, session, reloader)
        const navigation = services.getRequired(NavigationService.Key)
        // Hide the operator-only rail sections (Approvals, Automation) from a read-only operator, now the role is known.
        if (navigation instanceof PortalNavigationService)
        {
            navigation.ApplyRoleVisibility(sessionService.CanMutate)
        }
        const approvals = services.get(ApprovalsSectionService.Key)
        const resolver = approvals !== undefined && sessionService.CanMutate
        if (resolver)
        {
            approvals.StartBadge()
        }
        const bridge = new PortalLiveUpdateBridge(navigation)
        client.OnChanged(() =>
        {
            bridge.OnEvent().catch((e: unknown) => console.error(PortalApplications.LiveUpdateFailed, e))
        })
        // An approval link opens (and loads) that detail in front, so the active page is already fresh; otherwise (no
        // link, or Approvals could not be brought forward) the active section's page reloads with the session.
        if (resolver && deepLink !== undefined && approvals.BringToFront())
        {
            await approvals.OpenApprovalById(deepLink.ApprovalId)
            return
        }
        await bridge.OnEvent()
    }
}

// Boots the portal into a plain browser tab through the shell's boot: probes the session cookie, then mounts the
// sign-in page or the shell. Signing in, signing out and expiry reload the page, so each boot starts clean.
export class PortalBoot
{
    public static async Run(): Promise<void>
    {
        const client = new ControlPlaneClient()
        const page = new BrowserPage()
        const search = window.location.search
        const path = window.location.pathname
        await new AppShellBoot(client, new PortalApplications(client, page, search, path), page, search, path).Run()
    }
}
