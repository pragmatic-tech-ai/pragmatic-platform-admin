import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { AutomationActionDto } from '../../../portal-types.js'
import { AutomationPolicyRejected } from '../../../api-client.js'
import { FakeControlPlane, FakeDialogService, PortalTestHost, Tick } from '../../../shell/tests/portal-test-fixtures.js'
import { OperatorContext } from '../../../operator-context.js'
import { AutomationPageViewModel } from '../automation-page-view-model.js'
import { AutomationSectionService } from '../automation-section-service.js'
import { KillSwitchConfirmDialogViewModel } from '../kill-switch-confirm-dialog-view-model.js'
import { LifetimeInputViewModel } from '../lifetime-input-view-model.js'

const Actions: AutomationActionDto[] = [
    { action: 'platform.releases.refresh', method: 'POST', pattern: '/api/releases/refresh', ceiling: 'supervised', level: 'supervised' },
    { action: 'platform.operators.password-reset', method: 'POST', pattern: '/api/operators/password-reset', ceiling: 'none', level: 'none' },
    { action: 'platform.session.ws-ticket', method: 'POST', pattern: '/api/ws-ticket', ceiling: 'autonomous', level: 'autonomous' },
]

class Fixture
{
    public readonly Api = new FakeControlPlane()
    public readonly Host: PortalTestHost
    public readonly Dialogs: FakeDialogService
    public readonly Section: AutomationSectionService

    public constructor()
    {
        this.Api.ActionsList = Actions.map(a => ({ ...a }))
        this.Host = new PortalTestHost(this.Api.AsClient())
        this.Dialogs = this.Host.UseDialogs()
        this.Section = new AutomationSectionService(this.Host.Provider)
    }

    public get Page(): AutomationPageViewModel
    {
        return this.Host.Host.Content as AutomationPageViewModel
    }

    public async Load(): Promise<AutomationPageViewModel>
    {
        this.Section.OnActivated()
        await Tick.Settle()
        assert.ok(this.Page instanceof AutomationPageViewModel)
        return this.Page
    }
}

describe('Automation section', () =>
{
    it('offers each action a setting selector of only the levels at or below its ceiling, plus Default', async () =>
    {
        const page = await new Fixture().Load()
        assert.deepEqual(page.Row('platform.releases.refresh')?.SettingOptions.ToArray().map(o => o.Value), ['', 'supervised', 'none'])
        assert.deepEqual(page.Row('platform.operators.password-reset')?.SettingOptions.ToArray().map(o => o.Value), [''])
        assert.deepEqual(page.Row('platform.session.ws-ticket')?.SettingOptions.ToArray().map(o => o.Value), ['', 'autonomous', 'supervised', 'none'])
    })

    it('Default leaves the action out of the saved document; a chosen level is saved as the * setting', async () =>
    {
        const fx = new Fixture()
        const page = await fx.Load()
        const row = page.Row('platform.releases.refresh')!
        row.SelectedSetting = row.SettingOptions.ToArray().find(o => o.Value === 'none')
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Api.SavedPolicy?.settings, [{ action: 'platform.releases.refresh', principal: '*', level: 'none' }])

        const fx2 = new Fixture()
        const page2 = await fx2.Load()
        page2.SaveCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx2.Api.SavedPolicy?.settings, [])
    })

    it('round-trips a per-principal override: a stored one shows, an added one is saved', async () =>
    {
        const fx = new Fixture()
        fx.Api.PolicyDoc = { schema: 1, enabled: true, settings: [{ action: 'platform.releases.refresh', principal: 'coordinator', level: 'none' }], ticketLifetimeMs: 86400000, pendingLifetimeMs: 604800000 }
        const page = await fx.Load()
        const row = page.Row('platform.releases.refresh')!
        assert.equal(row.Overrides.Count, 1)
        assert.equal(row.Overrides.Get(0)?.Principal, 'coordinator')
        assert.equal(row.Overrides.Get(0)?.Level, 'none')

        const added = row.AddOverride('agent-two', 'supervised')
        added.Principal = 'agent-two'
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Api.SavedPolicy?.settings.some(s => s.principal === 'agent-two' && s.level === 'supervised' && s.action === 'platform.releases.refresh'))
    })

    it('blocks save while a lifetime is out of range', async () =>
    {
        const page = await new Fixture().Load()
        assert.equal(page.SaveCommand.CanExecute(), true)
        page.TicketLifetime.Unit = LifetimeInputViewModel.Days
        page.TicketLifetime.Value = 8
        assert.equal(page.SaveCommand.CanExecute(), false)
    })

    it('turning the kill switch off asks for confirmation, then persists the policy with enabled false', async () =>
    {
        const fx = new Fixture()
        const page = await fx.Load()
        assert.equal(page.Enabled, true)
        page.ToggleEnabledCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Dialogs.Last instanceof KillSwitchConfirmDialogViewModel)
        ;(fx.Dialogs.Last as KillSwitchConfirmDialogViewModel).ConfirmCommand.Execute()
        await Tick.Settle()
        assert.equal(fx.Api.SavedPolicy?.enabled, false)
        assert.equal(page.Enabled, false)
    })

    it('cancelling the kill-switch confirmation leaves automation enabled and saves nothing', async () =>
    {
        const fx = new Fixture()
        const page = await fx.Load()
        page.ToggleEnabledCommand.Execute()
        await Tick.Settle()
        ;(fx.Dialogs.Last as KillSwitchConfirmDialogViewModel).CancelCommand.Execute()
        await Tick.Settle()
        assert.equal(page.Enabled, true)
        assert.equal(fx.Api.SavedPolicy, undefined)
    })

    it('the kill switch persists immediately, even when a lifetime field is out of range (emergency control)', async () =>
    {
        const fx = new Fixture()
        const page = await fx.Load()
        // An out-of-range ticket lifetime blocks the settings Save...
        page.TicketLifetime.Unit = LifetimeInputViewModel.Days
        page.TicketLifetime.Value = 8
        assert.equal(page.SaveCommand.CanExecute(), false)
        // ...but turning automation off must still go through.
        page.ToggleEnabledCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Dialogs.Last instanceof KillSwitchConfirmDialogViewModel)
        ;(fx.Dialogs.Last as KillSwitchConfirmDialogViewModel).ConfirmCommand.Execute()
        await Tick.Settle()
        assert.equal(fx.Api.SavedPolicy?.enabled, false, 'automation was disabled')
        assert.equal(fx.Api.SavedPolicy?.ticketLifetimeMs, 86400000, 'the kill switch used the loaded valid lifetime, not the invalid form value')
    })

    it('shows every problem of a rejected save', async () =>
    {
        const fx = new Fixture()
        fx.Api.SavePolicyFailure = new AutomationPolicyRejected('rejected', ['level above ceiling: x', 'unknown action: y'])
        const page = await fx.Load()
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(page.Problems.ToArray(), ['level above ceiling: x', 'unknown action: y'])
    })

    it('is an operator-only section', () =>
    {
        const host = new PortalTestHost(new FakeControlPlane().AsClient(), OperatorContext.ReadOnlyWireRole)
        assert.equal(new AutomationSectionService(host.Provider).RequiresOperator, true)
    })
})
