import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ServiceProvider, type Application, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { ContentHostService } from '@pragmatic-tech-ai/mural/framework/shell/services/content-host-service.js'
import { ApiError, type ControlPlaneClient } from '../../api-client.js'
import { OperatorContext } from '../../operator-context.js'
import { OperatorSignInHost } from '../../sign-in/operator-sign-in-host.js'
import { OperatorSignInViewModel } from '../../sign-in/operator-sign-in-view-model.js'
import { PortalApplications } from '../portal-boot.js'
import { PageState, PortalPageViewModel } from '../portal-page-view-model.js'
import { PortalSectionService } from '../portal-section-service.js'
import { PortalSessionService } from '../portal-session-service.js'
import { FakeControlPlane, FakePollScheduler, FakeReloader, PortalTestHost, TestRail, Tick } from './portal-test-fixtures.js'
import { DeepLink } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { ApprovalsSectionService } from '../../sections/approvals/approvals-section-service.js'
import { ApprovalDetailPageViewModel } from '../../sections/approvals/approval-detail-page-view-model.js'
import { ApprovalsPageViewModel } from '../../sections/approvals/approvals-page-view-model.js'
import { PollScheduling } from '../poll-scheduler.js'
import { PageVisibility } from '../page-visibility.js'
import type { ApprovalDto } from '../../portal-types.js'

// A client with one list call plus the change-notification registration.
class FakeShellClient
{
    public readonly Handlers: (() => void)[] = []
    public Lists = 0

    public async ListFleet(): Promise<unknown[]>
    {
        this.Lists++
        return [{}]
    }

    public OnChanged(handler: () => void): void
    {
        this.Handlers.push(handler)
    }

    public AsClient(): ControlPlaneClient
    {
        return PortalTestHost.Equip(this as unknown as ControlPlaneClient)
    }
}

// A page that loads through the session's client, as every real page does:
// before the session is initialized its load fails.
class ClientPage extends PortalPageViewModel
{
    protected override async LoadCore(): Promise<boolean>
    {
        const rows = await this.Session.Client.ListFleet()
        return rows.length > 0
    }
}

class HomeSection extends PortalSectionService
{
    public Root: ClientPage | undefined

    public constructor(provider: IServiceProvider)
    {
        super(provider)
    }

    protected override CreateRoot(): PortalPageViewModel
    {
        this.Root = new ClientPage(this.Session)
        return this.Root
    }
}

// The services app.mu composes, with the home section already activated by
// the rail before the session is initialized (as importing app.mu.js does).
class ShellFixture
{
    public static readonly Operator = PortalTestHost.SessionFor(OperatorContext.ReadOnlyWireRole)

    public readonly Provider = new ServiceProvider()
    public readonly Client = new FakeShellClient()
    public readonly Reloader = new FakeReloader()
    public readonly Rail: TestRail

    public constructor()
    {
        this.Provider.register(PortalSessionService.Key, (p) => new PortalSessionService(p))
        this.Provider.register(ContentHostService.Key, (p) => new ContentHostService(p))
        this.Provider.register(HomeSection, (p) => new HomeSection(p))
        this.Rail = new TestRail(this.Provider)
        this.Rail.Select(HomeSection)
    }

    public get Home(): HomeSection
    {
        return this.Provider.getRequired(HomeSection)
    }

    public get Session(): PortalSessionService
    {
        return this.Provider.getRequired(PortalSessionService.Key)
    }
}

describe('PortalApplications.StartShell', () =>
{
    it('initializes the session and reloads the active section page with it', async () =>
    {
        const f = new ShellFixture()
        await Tick.Next()
        assert.equal(f.Home.Root?.State, PageState.Error)
        assert.equal(f.Client.Lists, 0)

        await PortalApplications.StartShell(f.Provider, f.Client.AsClient(), ShellFixture.Operator, f.Reloader)

        assert.equal(f.Session.Email, PortalTestHost.Email)
        assert.equal(f.Session.CanMutate, false)
        assert.equal(f.Client.Lists, 1)
        assert.equal(f.Home.Root?.State, PageState.Populated)
    })

    it('subscribes change notifications to refresh the active section', async () =>
    {
        const f = new ShellFixture()
        await PortalApplications.StartShell(f.Provider, f.Client.AsClient(), ShellFixture.Operator, f.Reloader)
        assert.equal(f.Client.Handlers.length, 1)
        f.Client.Handlers[0]()
        await Tick.Next()
        assert.equal(f.Client.Lists, 2)
    })

    it('a 401 on the post-initialize reload expires the session once', async () =>
    {
        const f = new ShellFixture()
        f.Client.ListFleet = () => Promise.reject(new ApiError(ApiError.UnauthorizedStatus, 'unauthorized'))
        await PortalApplications.StartShell(f.Provider, f.Client.AsClient(), ShellFixture.Operator, f.Reloader)
        f.Client.Handlers[0]()
        await Tick.Next()
        assert.equal(f.Reloader.Count, 1)
    })
})

// The shell as app.mu composes it, with the Approvals section on the rail (Home active), over an in-memory control plane.
class DeepLinkShellFixture
{
    public static readonly Pending: ApprovalDto = { id: 'ap-7', status: 'pending', action: 'platform.releases.refresh', method: 'POST', path: '/api/releases/refresh', preview: '{}', submittedAt: '2026-12-01T09:00:00.000Z', expiresAt: '2026-12-08T09:00:00.000Z' }

    public readonly Provider = new ServiceProvider()
    public readonly Api = new FakeControlPlane()
    public readonly Reloader = new FakeReloader()
    public readonly Polls = new FakePollScheduler()
    public readonly Rail: TestRail

    public constructor(approvalsOnRail: boolean = true)
    {
        this.Api.ApprovalsList = [DeepLinkShellFixture.Pending]
        this.Provider.register(PortalSessionService.Key, (p) => new PortalSessionService(p))
        this.Provider.register(ContentHostService.Key, (p) => new ContentHostService(p))
        this.Provider.register(HomeSection, (p) => new HomeSection(p))
        this.Provider.register(ApprovalsSectionService.Key, (p) => new ApprovalsSectionService(p))
        this.Provider.registerInstance(PollScheduling.Key, this.Polls)
        this.Provider.registerInstance(PageVisibility.Key, { Hidden: false, OnChange: () => ({ dispose: () => undefined }) })
        this.Rail = new TestRail(this.Provider)
        this.Rail.Add(HomeSection)
        if (approvalsOnRail)
        {
            this.Rail.Add(ApprovalsSectionService.Key)
        }
        this.Rail.Select(HomeSection)
    }

    public get Approvals(): ApprovalsSectionService
    {
        return this.Provider.getRequired(ApprovalsSectionService.Key)
    }

    public get Content(): unknown
    {
        return this.Provider.getRequired(ContentHostService.Key).Content
    }

    // Reads of one approval by id (GET /api/automation/approvals/:id).
    public ApprovalReads = 0

    public async Start(wireRole: string, search: string): Promise<void>
    {
        const client = this.Api.AsClient()
        ;(client as unknown as { ListFleet: () => Promise<unknown[]>, OnChanged: () => void }).ListFleet = async () => [{}]
        ;(client as unknown as { OnChanged: () => void }).OnChanged = () => undefined
        const read = this.Api.Approval.bind(this.Api)
        this.Api.Approval = async (id: string) =>
        {
            this.ApprovalReads++
            return await read(id)
        }
        await PortalApplications.StartShell(this.Provider, PortalTestHost.Equip(client), PortalTestHost.SessionFor(wireRole), this.Reloader, DeepLink.Of(search))
        await Tick.Settle()
    }
}

describe('PortalApplications.StartShell with an approval link and the badge', () =>
{
    it("a resolver opening /?approval=<id> lands on that approval's detail, Approvals in front", async () =>
    {
        const f = new DeepLinkShellFixture()
        await f.Start(OperatorContext.FullWireRole, '?approval=ap-7')
        assert.ok(f.Content instanceof ApprovalDetailPageViewModel)
        const detail = f.Content as ApprovalDetailPageViewModel
        assert.equal(detail.ApprovalId, 'ap-7')
        assert.equal(detail.State, PageState.Populated)
        assert.equal(f.Approvals.IsActive, true)
        assert.equal(f.ApprovalReads, 1, 'the approval is read once, not again by the boot refresh')
        f.Approvals.BackCommand.Execute(undefined)
        await Tick.Settle()
        assert.ok(f.Content instanceof ApprovalsPageViewModel, 'Back lands on the approvals list')
    })

    it('a link the rail cannot bring forward opens nothing, and the active section still reloads with the session', async () =>
    {
        const f = new DeepLinkShellFixture(false)
        await f.Start(OperatorContext.FullWireRole, '?approval=ap-7')
        assert.ok(!(f.Content instanceof ApprovalDetailPageViewModel))
        assert.equal(f.ApprovalReads, 0)
        assert.equal(f.Provider.getRequired(HomeSection).Root?.State, PageState.Populated)
    })

    it("the badge's click brings Approvals to the front", async () =>
    {
        const f = new DeepLinkShellFixture()
        await f.Start(OperatorContext.FullWireRole, '')
        assert.equal(f.Approvals.IsActive, false)
        f.Approvals.Badge.OpenCommand.Execute(undefined)
        await Tick.Settle()
        assert.equal(f.Approvals.IsActive, true)
        assert.ok(f.Content instanceof ApprovalsPageViewModel)
    })

    it("a resolver's shell starts the pending badge", async () =>
    {
        const f = new DeepLinkShellFixture()
        await f.Start(OperatorContext.FullWireRole, '')
        assert.equal(f.Approvals.Badge.Count, 1)
        assert.equal(f.Approvals.Badge.IsVisible, true)
        assert.equal(f.Polls.Pending, 1)
    })

    it("a read-only operator's link opens no detail, asks nothing about approvals, and shows no badge", async () =>
    {
        const f = new DeepLinkShellFixture()
        await f.Start(OperatorContext.ReadOnlyWireRole, '?approval=ap-7')
        assert.ok(!(f.Content instanceof ApprovalDetailPageViewModel))
        assert.equal(f.Api.ApprovalsCalls, 0)
        assert.equal(f.Approvals.Badge.IsVisible, false)
        assert.equal(f.Polls.Pending, 0)
    })

    it('no link: the shell opens on its first section as before', async () =>
    {
        const f = new DeepLinkShellFixture()
        await f.Start(OperatorContext.FullWireRole, '')
        assert.ok(!(f.Content instanceof ApprovalDetailPageViewModel))
    })
})

describe('PortalApplications.ShowSignInError', () =>
{
    it("shows the boot's reason on the sign-in page", () =>
    {
        const provider = new ServiceProvider()
        provider.register(OperatorSignInHost.Key, (p) => new OperatorSignInHost(p))
        PortalApplications.ShowSignInError(provider, "Can't reach Platform Admin: boom")
        assert.equal(provider.getRequired(OperatorSignInHost.Key).Page.NoticeText, "Can't reach Platform Admin: boom")
    })

    it('back from a staff sign-in that did not complete, the page shows its own failed notice', () =>
    {
        const provider = new ServiceProvider()
        provider.register(OperatorSignInHost.Key, (p) => new OperatorSignInHost(p))
        const app = { Services: provider } as unknown as Application
        new PortalApplications({} as ControlPlaneClient, new FakeReloader()).ShowSignInFailed(app, 'the shell text')
        assert.equal(provider.getRequired(OperatorSignInHost.Key).Page.NoticeText, OperatorSignInViewModel.FailedText)
    })

    it('the sign-in page keeps the page deep link, so staff sign-in returns to the approval', async () =>
    {
        const provider = new ServiceProvider()
        provider.register(OperatorSignInHost.Key, (p) => new OperatorSignInHost(p))
        const page = provider.getRequired(OperatorSignInHost.Key).Page
        page.Load = async () => { }
        await PortalApplications.PrepareSignIn(provider, '?approval=ap-9', '/')
        assert.equal(page.ReturnTo, '/?approval=ap-9')
    })

    it('the break-glass form inside the sign-in page offers password sign-in only', () =>
    {
        const host = new OperatorSignInHost(new ServiceProvider())
        assert.equal(host.Page.BreakGlass.OffersPassword, true)
        assert.equal(host.Page.BreakGlass.OffersOidc, false)
        assert.equal(host.Page.ProductName, 'Platform Admin')
    })
})
