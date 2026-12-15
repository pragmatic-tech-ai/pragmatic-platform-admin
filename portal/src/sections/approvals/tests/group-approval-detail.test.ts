import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { GroupApprovalDto } from '../../../portal-types.js'
import { FakeControlPlane, FakeDialogService, PortalTestHost, Tick } from '../../../shell/tests/portal-test-fixtures.js'
import { ApprovalsPageViewModel } from '../approvals-page-view-model.js'
import { ApprovalsSectionService } from '../approvals-section-service.js'
import { ApproveApprovalDialogViewModel } from '../approve-approval-dialog-view-model.js'
import { GroupApprovalDetailPageViewModel } from '../group-approval-detail-page-view-model.js'
import { RefuseApprovalDialogViewModel } from '../refuse-approval-dialog-view-model.js'

function group(id: string, status: string): GroupApprovalDto
{
    return {
        id, status, count: 2,
        items: [
            { console: 'platform', action: 'platform.releases.refresh', method: 'POST', path: '/api/releases/refresh', preview: '{}' },
            { console: 'platform', action: 'platform.hives.hold', method: 'PUT', path: '/api/hives/h1/hold', preview: '{\n  "reason":   "freeze"\n}' },
        ],
        submittedAt: '2026-12-01T09:00:00.000Z', expiresAt: '2026-12-08T09:00:00.000Z',
    }
}

class Fixture
{
    public readonly Api = new FakeControlPlane()
    public readonly Host: PortalTestHost
    public readonly Dialogs: FakeDialogService
    public readonly Section: ApprovalsSectionService

    public constructor()
    {
        this.Host = new PortalTestHost(this.Api.AsClient())
        this.Dialogs = this.Host.UseDialogs()
        this.Host.UsePolls()
        this.Section = new ApprovalsSectionService(this.Host.Provider)
    }

    public async OpenDetail(): Promise<GroupApprovalDetailPageViewModel>
    {
        this.Section.OnActivated()
        await Tick.Settle()
        const list = this.Host.Host.Content as ApprovalsPageViewModel
        list.GroupRows.Get(0)!.OpenCommand.Execute()
        await Tick.Settle()
        const detail = this.Host.Host.Content
        assert.ok(detail instanceof GroupApprovalDetailPageViewModel)
        return detail
    }
}

describe('Group approval detail', () =>
{
    it('lists pending groups on the approvals page and opens one', async () =>
    {
        const fx = new Fixture()
        fx.Api.GroupsList = [group('g1', 'pending'), group('g2', 'approved')]
        const detail = await fx.OpenDetail()
        assert.equal(detail.GroupId, 'g1')
        assert.equal(detail.StatusLabel, 'pending')
        assert.equal(detail.ItemCountLabel, '2 actions')
    })

    it('projects the items as ordered rows with console, action, method, path and a one-line summary', async () =>
    {
        const fx = new Fixture()
        fx.Api.GroupsList = [group('g1', 'pending')]
        const detail = await fx.OpenDetail()
        const rows = detail.Items.ToArray()
        assert.deepEqual(rows.map(r => r.PositionLabel), ['1', '2'])
        assert.deepEqual(rows.map(r => r.ActionLabel), ['platform.releases.refresh', 'platform.hives.hold'])
        assert.equal(rows[0]!.ConsoleLabel, 'platform')
        assert.equal(rows[1]!.MethodPathLabel, 'PUT /api/hives/h1/hold')
        assert.equal(rows[1]!.SummaryLabel, '{ "reason": "freeze" }')
    })

    it('approve confirms, approves the whole group and reloads it', async () =>
    {
        const fx = new Fixture()
        fx.Api.GroupsList = [group('g1', 'pending')]
        const detail = await fx.OpenDetail()
        assert.equal(detail.ShowsDecision, true)
        detail.ApproveCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Dialogs.Last instanceof ApproveApprovalDialogViewModel)
        ;(fx.Dialogs.Last as ApproveApprovalDialogViewModel).ConfirmCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Api.GroupApproved, ['g1'])
    })

    it('refuse sends the trimmed reason for the group', async () =>
    {
        const fx = new Fixture()
        fx.Api.GroupsList = [group('g1', 'pending')]
        const detail = await fx.OpenDetail()
        detail.RefuseCommand.Execute()
        await Tick.Settle()
        const dialog = fx.Dialogs.Last as RefuseApprovalDialogViewModel
        dialog.Reason = '  not now  '
        dialog.ConfirmCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Api.GroupRefused, [['g1', 'not now']])
    })

    it('a resolved group offers no decision', async () =>
    {
        const fx = new Fixture()
        fx.Api.GroupsList = [group('g1', 'pending')]
        const detail = await fx.OpenDetail()
        fx.Api.GroupsList = [{ ...group('g1', 'approved'), resolvedBy: 'operator-2', resolvedAt: '2026-12-02T09:00:00.000Z' }]
        await detail.Refresh()
        assert.equal(detail.IsPending, false)
        assert.equal(detail.ShowsDecision, false)
        assert.equal(detail.ResolvedByLabel, 'operator-2')
    })
})
