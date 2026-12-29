import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Style, type Visual } from '@pragmatic-tech-ai/mural/runtime'
import { NavigationItem } from '@pragmatic-tech-ai/mural/framework/navigation/navigation-item.js'
import { ToolTipService } from '@pragmatic-tech-ai/mural/framework/tooltips/tooltip-service.js'
import { Geometry } from '@pragmatic-tech-ai/mural/visual-engine'
import { EditorShell } from '@pragmatic-tech-ai/mural/framework/shell/editor-shell.js'
import { NavigationDestination, NavigationService } from '@pragmatic-tech-ai/mural/framework/shell/services/navigation-service.js'
import { ClipboardService } from '@pragmatic-tech-ai/mural/framework/shell/services/clipboard-service.js'
import { ContentHostService } from '@pragmatic-tech-ai/mural/framework/shell/services/content-host-service.js'
import { ContentControl } from '@pragmatic-tech-ai/mural/framework/base/content-control.js'
import { Border } from '@pragmatic-tech-ai/mural/basic'
import { ChangePasswordDialogViewModel, SignInPageViewModel } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { app } from '../app.mu.js'
import { app as signIn } from '../sign-in.mu.js'
import { OperatorSignInHost } from '../sign-in/operator-sign-in-host.js'
import { OperatorSignInViewModel } from '../sign-in/operator-sign-in-view-model.js'
import { PortalNavigationService } from '../shell/portal-navigation-service.js'
import { PortalSessionService } from '../shell/portal-session-service.js'
import { FleetSectionService } from '../sections/fleet/fleet-section-service.js'
import { FleetPageViewModel } from '../sections/fleet/fleet-page-view-model.js'

// The compiled app.mu: a bare EditorShell over the portal's own services,
// with the sections in rail order and Fleet as the first (selected) one.
describe('app.mu composition', () =>
{
    const shell = app.Resources.Root as Visual

    it('roots a bare EditorShell', () =>
    {
        assert.ok(shell instanceof EditorShell)
    })

    it('registers the session at the app root', () =>
    {
        assert.ok(app.Services.get(PortalSessionService.Key) instanceof PortalSessionService)
    })

    it('uses the portal navigation with the side pane hidden and Fleet active', () =>
    {
        const nav = (shell as EditorShell).Services.get(NavigationService.Key)
        assert.ok(nav instanceof PortalNavigationService)
        assert.deepEqual(nav.Items.ToArray().map(i => (i as NavigationDestination).Label),
            ['Fleet', 'Clients', 'Tenants', 'Hives', 'Templates', 'Hosts', 'Registry & Releases', 'Release Policy', 'Activity', 'Approvals', 'Automation', 'Settings'])
        assert.equal(nav.SidePaneVisible, false)
        assert.ok(nav.ActiveService instanceof FleetSectionService)
    })

    it('gives every rail entry an icon from the portal icon dictionary', () =>
    {
        const nav = (shell as EditorShell).Services.get(NavigationService.Key)
        assert.ok(nav !== undefined)
        for (const item of nav.Items.ToArray())
        {
            const destination = item as NavigationDestination
            assert.ok(destination.Icon instanceof Geometry, destination.Label + ' has no icon')
        }
    })

    it('overrides the rail item style so each rail entry has its section name as a tooltip', () =>
    {
        const style = app.Resources.Get('ActivityBarItem')
        assert.ok(style instanceof Style)
        assert.equal(style.TargetType, NavigationItem)
        const tooltip = style.Setters.find(s => s.owner === ToolTipService && s.property === 'ToolTip')
        assert.ok(tooltip !== undefined, 'no ToolTip setter')
    })

    it('registers the clipboard at the app root', () =>
    {
        assert.ok(app.Services.get(ClipboardService.Key) instanceof ClipboardService)
    })

    it('presents the Fleet page in the shared content host', () =>
    {
        const host = (shell as EditorShell).Services.get(ContentHostService.Key)
        assert.equal(host, app.Services.get(ContentHostService.Key))
        assert.ok(host?.Content instanceof FleetPageViewModel)
    })

    it("merges the shared shell's views (the change-password dialog renders through them)", () =>
    {
        assert.ok(app.Resources.Get(ChangePasswordDialogViewModel) !== undefined)
        assert.ok(app.Resources.Get(PortalSessionService) !== undefined, 'the console keeps its own header')
    })
})

// The compiled sign-in.mu: the operator sign-in page (staff first, break-glass behind it) over the console's host.
describe('sign-in.mu composition', () =>
{
    it('registers the sign-in host and presents its page and the break-glass form through their views', () =>
    {
        const host = signIn.Services.getRequired(OperatorSignInHost.Key)
        assert.ok(host.Page instanceof OperatorSignInViewModel)
        assert.ok(host.Page.BreakGlass instanceof SignInPageViewModel)
        assert.equal(host.Page.BreakGlass.OffersPassword, true)
        assert.equal(host.Page.BreakGlass.OffersOidc, false)
        assert.ok(signIn.Resources.Get(OperatorSignInViewModel) !== undefined)
        assert.ok(signIn.Resources.Get(SignInPageViewModel) !== undefined)
        assert.ok(signIn.Resources.Root instanceof Border)
        assert.ok((signIn.Resources.Root as Border).ContentChild instanceof ContentControl, 'a root ContentControl would render empty')
    })
})
