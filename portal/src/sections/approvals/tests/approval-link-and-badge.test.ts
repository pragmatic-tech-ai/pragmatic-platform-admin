import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '@pragmatic-tech-ai/pragmatic-app-shell'
import type { ApprovalDto } from '../../../portal-types.js'
import { OperatorContext } from '../../../operator-context.js'
import { PageState } from '../../../shell/portal-page-view-model.js'
import { FakeControlPlane, FakeDialogService, FakePollScheduler, PortalTestHost, Tick } from '../../../shell/tests/portal-test-fixtures.js'
import { PageVisibility, type IPageVisibility } from '../../../shell/page-visibility.js'
import { ApprovalsPageViewModel } from '../approvals-page-view-model.js'
import { ApprovalDetailPageViewModel } from '../approval-detail-page-view-model.js'
import { ApprovalsSectionService } from '../approvals-section-service.js'
import { ApproveApprovalDialogViewModel } from '../approve-approval-dialog-view-model.js'
import { RefuseApprovalDialogViewModel } from '../refuse-approval-dialog-view-model.js'
import { PendingApprovalsBadgeViewModel } from '../pending-approvals-badge-view-model.js'

/** A page whose visibility the test flips (the browser's document visibility). */
class FakeVisibility implements IPageVisibility
{
    public Hidden = false
    private readonly handlers: (() => void)[] = []

    public OnChange(handler: () => void): { dispose(): void }
    {
        this.handlers.push(handler)
        return { dispose: () => { this.handlers.splice(this.handlers.indexOf(handler), 1) } }
    }

    public Set(hidden: boolean): void
    {
        this.Hidden = hidden
        for (const handler of [...this.handlers])
        {
            handler()
        }
    }

    public get Listeners(): number
    {
        return this.handlers.length
    }
}

class LinkFixture
{
    public static Approval(id: string, status: string, extra: Partial<ApprovalDto> = {}): ApprovalDto
    {
        return { id, status, action: 'platform.releases.refresh', method: 'POST', path: '/api/releases/refresh', preview: '{"registry":"[sensitive]"}', submittedAt: '2026-12-01T09:00:00.000Z', expiresAt: '2026-12-08T09:00:00.000Z', ...extra }
    }

    public readonly Api = new FakeControlPlane()
    public readonly Host: PortalTestHost
    public readonly Dialogs: FakeDialogService
    public readonly Polls: FakePollScheduler
    public readonly Visibility = new FakeVisibility()
    public readonly Section: ApprovalsSectionService

    public constructor(wireRole: string = OperatorContext.FullWireRole)
    {
        this.Host = new PortalTestHost(this.Api.AsClient(), wireRole)
        this.Dialogs = this.Host.UseDialogs()
        this.Polls = this.Host.UsePolls()
        this.Host.Provider.registerInstance(PageVisibility.Key, this.Visibility)
        this.Section = new ApprovalsSectionService(this.Host.Provider)
    }

    public get Content(): unknown
    {
        return this.Host.Host.Content
    }

    public get Badge(): PendingApprovalsBadgeViewModel
    {
        return this.Section.Badge
    }

    /** How many times the pending list was asked for. */
    public get PendingCalls(): number
    {
        return this.Api.ApprovalsStatuses.filter(s => s === 'pending').length
    }

    public SetStatus(id: string, status: string): void
    {
        this.Api.ApprovalsList = this.Api.ApprovalsList.map(a => a.id === id ? { ...a, status } : a)
    }
}

describe('Approvals: opening an approval from its link', () =>
{
    const A = LinkFixture.Approval

    it('opens that approval\'s detail by id over the approvals list, with the redacted preview', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending'), A('a2', 'pending', { preview: '{"x":"[sensitive]"}' })]
        fx.Section.OpenApprovalById('a2')
        await Tick.Settle()
        assert.ok(fx.Content instanceof ApprovalDetailPageViewModel)
        const detail = fx.Content as ApprovalDetailPageViewModel
        assert.equal(detail.State, PageState.Populated)
        assert.equal(detail.Preview, '{"x":"[sensitive]"}')
        assert.equal(detail.ActionLabel, 'platform.releases.refresh')
        assert.equal(detail.IsPending, true)
        fx.Section.BackCommand.Execute(undefined)
        await Tick.Settle()
        assert.ok(fx.Content instanceof ApprovalsPageViewModel, 'Back lands on the approvals list')
    })

    it('an id that does not exist lands on the approvals list with a not-found notice, not a blank page', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.OpenApprovalById('nope')
        await Tick.Settle()
        assert.ok(fx.Content instanceof ApprovalsPageViewModel)
        const list = fx.Content as ApprovalsPageViewModel
        assert.equal(list.CommandErrorText, ApprovalsPageViewModel.NotFoundText)
        assert.equal(list.State, PageState.Populated)
        assert.equal(fx.Section.BackCommand.CanExecute(undefined), false, 'the not-found detail is gone from the stack')
    })

    it('the not-found notice survives the list\'s poll', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.OpenApprovalById('nope')
        await Tick.Settle()
        const list = fx.Content as ApprovalsPageViewModel
        await list.Refresh()
        assert.equal(list.CommandErrorText, ApprovalsPageViewModel.NotFoundText)
    })

    it('the not-found notice clears once the list leaves the screen (it is about that one link)', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.OpenApprovalById('nope')
        await Tick.Settle()
        const list = fx.Content as ApprovalsPageViewModel
        list.OpenCommand.Execute(list.Rows.Get(0))
        await Tick.Settle()
        fx.Section.BackCommand.Execute(undefined)
        await Tick.Settle()
        assert.equal(fx.Content, list)
        assert.equal(list.CommandErrorText, '')
    })

    it('a detail opened from a list row whose approval is gone on a reload shows its error, not the link notice', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.OnActivated()
        await Tick.Settle()
        const list = fx.Content as ApprovalsPageViewModel
        list.OpenCommand.Execute(list.Rows.Get(0))
        await Tick.Settle()
        const detail = fx.Content as ApprovalDetailPageViewModel
        fx.Api.ApprovalsList = []
        await detail.Refresh()
        assert.equal(fx.Content, detail, 'stays on the detail')
        assert.equal(detail.State, PageState.Error)
        assert.equal(list.CommandErrorText, '')
    })

    it('another failure of the open-by-id fetch shows on the detail page, not a blank one', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.Approval = async () => { throw new ApiError(500, 'boom') }
        fx.Section.OpenApprovalById('a1')
        await Tick.Settle()
        assert.ok(fx.Content instanceof ApprovalDetailPageViewModel)
        assert.equal((fx.Content as ApprovalDetailPageViewModel).State, PageState.Error)
    })

    it('approve from the detail: confirms, calls the approve route, shows it resolved, and recounts the badge', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a2', 'pending')]
        fx.Section.StartBadge()
        await Tick.Settle()
        assert.equal(fx.Badge.Count, 1)
        fx.Section.OpenApprovalById('a2')
        await Tick.Settle()
        const detail = fx.Content as ApprovalDetailPageViewModel
        assert.equal(detail.ApproveCommand.CanExecute(undefined), true)
        fx.Api.ApproveApproval = async (id: string) => { fx.Api.Approved.push(id); fx.SetStatus(id, 'approved') }
        detail.ApproveCommand.Execute(undefined)
        await Tick.Settle()
        assert.ok(fx.Dialogs.Last instanceof ApproveApprovalDialogViewModel)
        ;(fx.Dialogs.Last as ApproveApprovalDialogViewModel).ConfirmCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Api.Approved, ['a2'])
        assert.equal(detail.StatusLabel, 'approved')
        assert.equal(detail.IsPending, false)
        assert.equal(detail.ApproveCommand.CanExecute(undefined), false, 'a resolved approval offers no approve')
        assert.equal(fx.Badge.Count, 0, 'the badge recounted at once')
    })

    it('refuse from the detail sends the trimmed reason', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a2', 'pending')]
        fx.Section.OpenApprovalById('a2')
        await Tick.Settle()
        const detail = fx.Content as ApprovalDetailPageViewModel
        detail.RefuseCommand.Execute(undefined)
        await Tick.Settle()
        const dialog = fx.Dialogs.Last as RefuseApprovalDialogViewModel
        dialog.Reason = '  not now  '
        dialog.ConfirmCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Api.Refused, [['a2', 'not now']])
    })

    it('a 409 on approve from the detail says it was already resolved', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a2', 'pending')]
        fx.Api.ApproveFailure = new ApiError(ApiError.ConflictStatus, 'approval_not_pending', 'approval_not_pending')
        fx.Section.OpenApprovalById('a2')
        await Tick.Settle()
        const detail = fx.Content as ApprovalDetailPageViewModel
        detail.ApproveCommand.Execute(undefined)
        await Tick.Settle()
        ;(fx.Dialogs.Last as ApproveApprovalDialogViewModel).ConfirmCommand.Execute()
        await Tick.Settle()
        assert.match(detail.CommandErrorText, /already resolved or expired/i)
    })

    it('a read-only operator\'s detail offers neither approve nor refuse', async () =>
    {
        const fx = new LinkFixture(OperatorContext.ReadOnlyWireRole)
        fx.Api.ApprovalsList = [A('a2', 'pending')]
        const detail = ApprovalDetailPageViewModel.ForId(fx.Host.Session, fx.Section, 'a2')
        await detail.Refresh()
        assert.equal(detail.ApproveCommand.CanExecute(undefined), false)
        assert.equal(detail.RefuseCommand.CanExecute(undefined), false)
    })
})

describe('Approvals: the pending agent-approval badge', () =>
{
    const A = LinkFixture.Approval

    it('counts only pending approvals (asks the console for status=pending) and names them', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending'), A('a2', 'approved'), A('a3', 'pending'), A('a4', 'expired'), A('a5', 'refused'), A('a6', 'used')]
        fx.Section.StartBadge()
        await Tick.Settle()
        assert.deepEqual(fx.Api.ApprovalsStatuses, ['pending'])
        assert.equal(fx.Badge.Count, 2)
        assert.equal(fx.Badge.IsVisible, true)
        assert.equal(fx.Badge.Text, '2 agent approvals')
        fx.SetStatus('a3', 'approved')
        fx.Polls.RunPending()
        await Tick.Settle()
        assert.equal(fx.Badge.Text, '1 agent approval')
    })

    it("at the console's list cap (200) it says 200+, below it the exact count", async () =>
    {
        const many = (n: number): ApprovalDto[] => Array.from({ length: n }, (_, i) => A('p' + i, 'pending'))
        const capped = new LinkFixture()
        capped.Api.ApprovalsList = many(PendingApprovalsBadgeViewModel.ListCap)
        capped.Section.StartBadge()
        await Tick.Settle()
        assert.equal(capped.Badge.Text, '200+ agent approvals')
        const below = new LinkFixture()
        below.Api.ApprovalsList = many(PendingApprovalsBadgeViewModel.ListCap - 1)
        below.Section.StartBadge()
        await Tick.Settle()
        assert.equal(below.Badge.Text, '199 agent approvals')
    })

    it('hidden at none', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'approved')]
        fx.Section.StartBadge()
        await Tick.Settle()
        assert.equal(fx.Badge.Count, 0)
        assert.equal(fx.Badge.IsVisible, false)
        assert.equal(fx.Badge.Text, '')
    })

    it('polls every 30 s and updates within one poll after an approve, a refuse or an expiry elsewhere', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending'), A('a2', 'pending'), A('a3', 'pending')]
        fx.Section.StartBadge()
        await Tick.Settle()
        assert.equal(fx.Badge.Count, 3)
        assert.deepEqual(fx.Polls.Delays, [PendingApprovalsBadgeViewModel.PollIntervalMs])
        assert.equal(PendingApprovalsBadgeViewModel.PollIntervalMs, 30000)
        for (const [id, status, left] of [['a1', 'approved', 2], ['a2', 'refused', 1], ['a3', 'expired', 0]] as const)
        {
            fx.SetStatus(id, status)
            fx.Polls.RunPending()
            await Tick.Settle()
            assert.equal(fx.Badge.Count, left, status)
        }
        assert.equal(fx.Polls.Pending, 1, 'still polling')
    })

    it('never shows, polls or asks for a read-only operator', async () =>
    {
        const fx = new LinkFixture(OperatorContext.ReadOnlyWireRole)
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.StartBadge()
        await Tick.Settle()
        assert.equal(fx.Badge.IsVisible, false)
        assert.equal(fx.Api.ApprovalsCalls, 0)
        assert.equal(fx.Polls.Pending, 0)
    })

    it('stops polling while the page is hidden, and recounts and resumes when it shows again', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.StartBadge()
        await Tick.Settle()
        const asked = fx.PendingCalls
        fx.Visibility.Set(true)
        assert.equal(fx.Polls.Pending, 0, 'the pending poll is cancelled when the page hides')
        fx.Polls.RunPending()
        await Tick.Settle()
        assert.equal(fx.PendingCalls, asked, 'no request while hidden')
        fx.SetStatus('a1', 'approved')
        fx.Visibility.Set(false)
        await Tick.Settle()
        assert.equal(fx.PendingCalls, asked + 1, 'recounted on showing again')
        assert.equal(fx.Badge.Count, 0)
        assert.equal(fx.Polls.Pending, 1, 'polling resumed')
    })

    it('a page hidden when the badge starts does not poll until it shows', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Visibility.Hidden = true
        fx.Section.StartBadge()
        await Tick.Settle()
        assert.equal(fx.PendingCalls, 0)
        assert.equal(fx.Polls.Pending, 0)
        fx.Visibility.Set(false)
        await Tick.Settle()
        assert.equal(fx.Badge.Count, 1)
    })

    it('stops for good when discarded: no pending poll, no visibility listener, no further request', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.StartBadge()
        await Tick.Settle()
        const asked = fx.PendingCalls
        fx.Section.dispose()
        assert.equal(fx.Polls.Pending, 0)
        assert.equal(fx.Visibility.Listeners, 0)
        fx.Visibility.Set(false)
        fx.Polls.RunPending()
        await Tick.Settle()
        assert.equal(fx.PendingCalls, asked)
    })

    it('starting twice polls once', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.StartBadge()
        fx.Section.StartBadge()
        await Tick.Settle()
        assert.equal(fx.PendingCalls, 1)
        assert.equal(fx.Polls.Pending, 1)
    })

    it('a decision on the approvals list recounts at once', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.StartBadge()
        fx.Section.OnActivated()
        await Tick.Settle()
        const list = fx.Content as ApprovalsPageViewModel
        fx.Api.ApproveApproval = async (id: string) => { fx.SetStatus(id, 'approved') }
        list.ApproveCommand.Execute(list.Rows.Get(0))
        await Tick.Settle()
        ;(fx.Dialogs.Last as ApproveApprovalDialogViewModel).ConfirmCommand.Execute()
        await Tick.Settle()
        assert.equal(fx.Badge.Count, 0)
    })

    it('a 401 while counting expires the session', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.Approvals = async () => { throw new ApiError(ApiError.UnauthorizedStatus, 'unauthorized') }
        fx.Section.StartBadge()
        await Tick.Settle()
        assert.equal(fx.Host.Reloader.Count, 1)
    })

    it('another failure while counting keeps the last count and keeps polling', async () =>
    {
        const fx = new LinkFixture()
        fx.Api.ApprovalsList = [A('a1', 'pending')]
        fx.Section.StartBadge()
        await Tick.Settle()
        fx.Api.Approvals = async () => { throw new ApiError(503, 'down') }
        fx.Polls.RunPending()
        await Tick.Settle()
        assert.equal(fx.Badge.Count, 1)
        assert.equal(fx.Polls.Pending, 1)
    })

    it('the badge\'s click runs its open action', () =>
    {
        let opened = 0
        const badge = new PendingApprovalsBadgeViewModel(async () => 0, new FakePollScheduler(), new FakeVisibility(), () => { opened++ })
        badge.OpenCommand.Execute(undefined)
        assert.equal(opened, 1)
    })
})
