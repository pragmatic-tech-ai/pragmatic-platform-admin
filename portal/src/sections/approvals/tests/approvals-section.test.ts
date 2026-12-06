import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '@pragmatic-tech-ai/pragmatic-app-shell'
import type { ApprovalDto } from '../../../portal-types.js'
import { PageState } from '../../../shell/portal-page-view-model.js'
import { FakeControlPlane, FakeDialogService, PortalTestHost, Tick } from '../../../shell/tests/portal-test-fixtures.js'
import { ApprovalsPageViewModel } from '../approvals-page-view-model.js'
import { ApprovalDetailPageViewModel } from '../approval-detail-page-view-model.js'
import { ApprovalsSectionService } from '../approvals-section-service.js'
import { ApproveApprovalDialogViewModel } from '../approve-approval-dialog-view-model.js'
import { RefuseApprovalDialogViewModel } from '../refuse-approval-dialog-view-model.js'

function approval(id: string, status: string, extra: Partial<ApprovalDto> = {}): ApprovalDto
{
    return { id, status, action: 'platform.releases.refresh', method: 'POST', path: '/api/releases/refresh', preview: '{}', submittedAt: '2026-12-01T09:00:00.000Z', expiresAt: '2026-12-08T09:00:00.000Z', ...extra }
}

class Fixture
{
    public readonly Api = new FakeControlPlane()
    public readonly Host: PortalTestHost
    public readonly Dialogs: FakeDialogService
    public readonly Section: ApprovalsSectionService

    public constructor(wireRole?: string)
    {
        this.Host = new PortalTestHost(this.Api.AsClient(), wireRole)
        this.Dialogs = this.Host.UseDialogs()
        this.Host.UsePolls()
        this.Section = new ApprovalsSectionService(this.Host.Provider)
    }

    public get Content(): unknown
    {
        return this.Host.Host.Content
    }

    public async List(): Promise<ApprovalsPageViewModel>
    {
        this.Section.OnActivated()
        await Tick.Settle()
        assert.ok(this.Content instanceof ApprovalsPageViewModel)
        return this.Content
    }
}

describe('Approvals section', () =>
{
    it('lists pending first, then the rest in the order returned', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = [approval('a1', 'approved'), approval('a2', 'pending'), approval('a3', 'pending')]
        const list = await fx.List()
        assert.equal(list.State, PageState.Populated)
        assert.deepEqual(list.Rows.ToArray().map(r => r.Approval.id), ['a2', 'a3', 'a1'])
    })

    it('the status filter asks the control plane for that status', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = [approval('a1', 'approved'), approval('a2', 'pending')]
        const list = await fx.List()
        list.SelectedStatus = 'approved'
        await Tick.Settle()
        assert.ok(fx.Api.ApprovalsStatuses.includes('approved'))
        assert.deepEqual(list.Rows.ToArray().map(r => r.Approval.id), ['a1'])
    })

    it('opens an approval detail that shows the redacted preview and timestamps', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = [approval('a2', 'pending', { preview: '{"registry":"[sensitive]"}' })]
        const list = await fx.List()
        list.OpenCommand.Execute(list.Rows.Get(0))
        await Tick.Settle()
        assert.ok(fx.Content instanceof ApprovalDetailPageViewModel)
        assert.equal((fx.Content as ApprovalDetailPageViewModel).Preview, '{"registry":"[sensitive]"}')
    })

    it('approve confirms, calls the control plane and refreshes the list', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = [approval('a2', 'pending')]
        const list = await fx.List()
        const before = fx.Api.ApprovalsCalls
        list.ApproveCommand.Execute(list.Rows.Get(0))
        await Tick.Settle()
        assert.ok(fx.Dialogs.Last instanceof ApproveApprovalDialogViewModel)
        ;(fx.Dialogs.Last as ApproveApprovalDialogViewModel).ConfirmCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Api.Approved, ['a2'])
        assert.ok(fx.Api.ApprovalsCalls > before, 'the list refreshed')
    })

    it('refuse sends the trimmed reason and refreshes', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = [approval('a2', 'pending')]
        const list = await fx.List()
        list.RefuseCommand.Execute(list.Rows.Get(0))
        await Tick.Settle()
        assert.ok(fx.Dialogs.Last instanceof RefuseApprovalDialogViewModel)
        const dialog = fx.Dialogs.Last as RefuseApprovalDialogViewModel
        dialog.Reason = '  not now  '
        dialog.ConfirmCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Api.Refused, [['a2', 'not now']])
    })

    it('a 409 on approve shows "already resolved or expired" and refreshes the list', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = [approval('a2', 'pending')]
        fx.Api.ApproveFailure = new ApiError(ApiError.ConflictStatus, 'approval_not_pending', 'approval_not_pending')
        const list = await fx.List()
        const before = fx.Api.ApprovalsCalls
        list.ApproveCommand.Execute(list.Rows.Get(0))
        await Tick.Settle()
        ;(fx.Dialogs.Last as ApproveApprovalDialogViewModel).ConfirmCommand.Execute()
        await Tick.Settle()
        assert.match(list.CommandErrorText, /already resolved or expired/i)
        assert.ok(fx.Api.ApprovalsCalls > before, 'the list refreshed after the conflict')
    })

    it('while one row resolves, every row Approve and Refuse are disabled and the buttons are told so', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = [approval('a1', 'pending'), approval('a2', 'pending')]
        const list = await fx.List()
        const other = list.Rows.Get(1)!
        let told = 0
        other.ApproveCommand.AddCanExecuteChangedListener(() => { told++ })
        other.RefuseCommand.AddCanExecuteChangedListener(() => { told++ })
        assert.equal(other.ApproveCommand.CanExecute(), true)
        list.Rows.Get(0)!.ApproveCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Dialogs.Last instanceof ApproveApprovalDialogViewModel)
        assert.equal(other.ApproveCommand.CanExecute(), false)
        assert.equal(other.RefuseCommand.CanExecute(), false)
        assert.ok(told >= 2, 'both row buttons re-evaluate')
        ;(fx.Dialogs.Last as ApproveApprovalDialogViewModel).CancelCommand.Execute()
        await Tick.Settle()
        assert.equal(other.ApproveCommand.CanExecute(), true)
    })

    it('a reload releases the replaced rows from the page commands', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = [approval('a1', 'pending')]
        const list = await fx.List()
        const old = list.Rows.Get(0)!
        let told = 0
        old.ApproveCommand.AddCanExecuteChangedListener(() => { told++ })
        await list.Refresh()
        assert.notEqual(list.Rows.Get(0), old)
        list.Rows.Get(0)!.ApproveCommand.Execute()
        await Tick.Settle()
        assert.equal(told, 0, 'a replaced row no longer follows the page lock')
        ;(fx.Dialogs.Last as ApproveApprovalDialogViewModel).CancelCommand.Execute()
        await Tick.Settle()
    })

    it('the detail names the signed-in resolver by email, anyone else by their subject', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = [approval('a1', 'approved', { resolvedBy: PortalTestHost.Subject, resolvedAt: '2026-12-06T10:00:00.000Z' }), approval('a2', 'refused', { resolvedBy: 'operator-2', resolvedAt: '2026-12-06T10:00:00.000Z', reason: 'not now' })]
        const list = await fx.List()
        list.OpenCommand.Execute(list.Rows.Get(0))
        await Tick.Settle()
        assert.equal((fx.Content as ApprovalDetailPageViewModel).ResolvedByLabel, PortalTestHost.Email)
        const other = new Fixture()
        other.Api.ApprovalsList = fx.Api.ApprovalsList
        const otherList = await other.List()
        otherList.OpenCommand.Execute(otherList.Rows.Get(1))
        await Tick.Settle()
        assert.equal((other.Content as ApprovalDetailPageViewModel).ResolvedByLabel, 'operator-2')
    })

    it('no pending approvals -> Empty', async () =>
    {
        const fx = new Fixture()
        fx.Api.ApprovalsList = []
        const list = await fx.List()
        assert.equal(list.State, PageState.Empty)
    })
})
