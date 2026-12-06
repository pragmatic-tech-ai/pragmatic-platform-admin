import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { AutomationActionDto } from '../../../portal-types.js'
import { ApiError, AutomationPolicyRejected } from '../../../api-client.js'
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
    public static readonly DayMs = 24 * 60 * 60 * 1000
    public static readonly Refresh = 'platform.releases.refresh'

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

    // Turns the kill switch off through its confirmation.
    public async TurnOff(page: AutomationPageViewModel): Promise<void>
    {
        page.ToggleEnabledCommand.Execute()
        await Tick.Settle()
        assert.ok(this.Dialogs.Last instanceof KillSwitchConfirmDialogViewModel)
        ;(this.Dialogs.Last as KillSwitchConfirmDialogViewModel).ConfirmCommand.Execute()
        await Tick.Settle()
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
        fx.Api.PolicyDoc = { schema: 1, enabled: true, settings: [{ action: 'platform.releases.refresh', principal: 'coordinator', level: 'none' }], ticketLifetimeMs: 86400000, pendingLifetimeMs: 604800000, updatedBy: null, updatedAt: null }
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

    it('Save sends every field of the policy schema: the audit fields travel as null (the console stamps them)', async () =>
    {
        const fx = new Fixture()
        const page = await fx.Load()
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Api.SavedPolicy, { schema: 1, enabled: true, settings: [], ticketLifetimeMs: Fixture.DayMs, pendingLifetimeMs: 7 * Fixture.DayMs, updatedBy: null, updatedAt: null })
        assert.equal(page.HasProblems, false)
    })

    it('the kill switch sends the whole document too, never echoing the loaded audit fields', async () =>
    {
        const fx = new Fixture()
        fx.Api.PolicyDoc = { ...fx.Api.PolicyDoc, updatedBy: 'operator-2', updatedAt: '2026-12-05T08:00:00.000Z' }
        const page = await fx.Load()
        await fx.TurnOff(page)
        assert.deepEqual(fx.Api.SavedPolicy, { schema: 1, enabled: false, settings: [], ticketLifetimeMs: Fixture.DayMs, pendingLifetimeMs: 7 * Fixture.DayMs, updatedBy: null, updatedAt: null })
    })

    it('a never-changed policy (audit fields null) shows no footer; a changed one names who and when', async () =>
    {
        const fx = new Fixture()
        const page = await fx.Load()
        assert.equal(page.FooterLabel, '')
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.equal(page.FooterLabel, 'Last changed by op@example.test at 2026-12-06 10:00', 'the signed-in operator is named by email')
        fx.Api.PolicyDoc = { ...fx.Api.PolicyDoc, updatedBy: 'operator-2' }
        await page.Refresh()
        assert.equal(page.FooterLabel, 'Last changed by operator-2 at 2026-12-06 10:00', 'another operator by their subject')
    })

    it('a reload shows the saved lifetimes in the inputs the view is bound to', async () =>
    {
        const fx = new Fixture()
        const page = await fx.Load()
        const ticket = page.TicketLifetime
        const pending = page.PendingLifetime
        assert.deepEqual([ticket.Value, ticket.Unit], [1, LifetimeInputViewModel.Days])
        fx.Api.PolicyDoc = { ...fx.Api.PolicyDoc, ticketLifetimeMs: 2 * 60 * 60 * 1000, pendingLifetimeMs: 3 * Fixture.DayMs }
        await page.Refresh()
        assert.equal(page.TicketLifetime, ticket, 'the same input (the view never hears of a replaced one)')
        assert.equal(page.PendingLifetime, pending)
        assert.deepEqual([ticket.Value, ticket.Unit, pending.Value, pending.Unit], [2, LifetimeInputViewModel.Hours, 3, LifetimeInputViewModel.Days])
    })

    it('Save re-evaluates as a lifetime is edited', async () =>
    {
        const page = await new Fixture().Load()
        let told = 0
        page.SaveCommand.AddCanExecuteChangedListener(() => { told++ })
        page.TicketLifetime.Value = 8
        assert.equal(page.SaveCommand.CanExecute(), false)
        assert.ok(told > 0, 'the Save button heard the value change')
        const before = told
        page.PendingLifetime.Unit = LifetimeInputViewModel.Minutes
        assert.ok(told > before, 'the Save button heard the unit change')
    })

    it('toggling the kill switch keeps unsaved edits on the page (it re-reads only the policy)', async () =>
    {
        const fx = new Fixture()
        const page = await fx.Load()
        const row = page.Row(Fixture.Refresh)!
        row.SelectedSetting = row.SettingOptions.ToArray().find(o => o.Value === 'none')
        page.TicketLifetime.Value = 2
        await fx.TurnOff(page)
        assert.equal(page.Enabled, false)
        assert.equal(fx.Api.SavedPolicy?.settings.length, 0, 'the unsaved setting is not sent with the kill switch')
        assert.equal(page.Row(Fixture.Refresh), row, 'the same row')
        assert.equal(row.StarLevel, 'none', 'the unsaved setting is still there')
        assert.equal(page.TicketLifetime.Value, 2, 'the unsaved lifetime is still there')
        assert.equal(page.FooterLabel, 'Last changed by op@example.test at 2026-12-06 10:00', 'the footer follows the saved policy')
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.deepEqual([fx.Api.SavedPolicy?.enabled, fx.Api.SavedPolicy?.settings, fx.Api.SavedPolicy?.ticketLifetimeMs], [false, [{ action: Fixture.Refresh, principal: '*', level: 'none' }], 2 * Fixture.DayMs])
    })

    it('a refused kill-switch save leaves the switch as it was and lists why', async () =>
    {
        const fx = new Fixture()
        fx.Api.SavePolicyFailure = new AutomationPolicyRejected('rejected', ['Invalid automation policy document'])
        const page = await fx.Load()
        await fx.TurnOff(page)
        assert.deepEqual([page.Enabled, page.EnabledLabel, page.ToggleLabel], [true, 'On', 'Turn off'])
        assert.deepEqual(page.Problems.ToArray(), ['Invalid automation policy document'])
    })

    it('a failed kill-switch save leaves the switch as it was and says why', async () =>
    {
        const fx = new Fixture()
        fx.Api.SavePolicyFailure = new ApiError(503, 'The control plane is unavailable.')
        const page = await fx.Load()
        await fx.TurnOff(page)
        assert.equal(page.Enabled, true)
        assert.equal(page.CommandErrorText, 'The control plane is unavailable.')
    })

    it('a saved kill switch shows its new state even when the re-read after it fails', async () =>
    {
        const fx = new Fixture()
        const page = await fx.Load()
        fx.Api.PolicyReadFailure = new ApiError(503, 'The control plane is unavailable.')
        await fx.TurnOff(page)
        assert.equal(fx.Api.SavedPolicy?.enabled, false)
        assert.equal(page.Enabled, false)
        assert.equal(page.CommandErrorText, 'The control plane is unavailable.')
    })

    it('is an operator-only section', () =>
    {
        const host = new PortalTestHost(new FakeControlPlane().AsClient(), OperatorContext.ReadOnlyWireRole)
        assert.equal(new AutomationSectionService(host.Provider).RequiresOperator, true)
    })
})
