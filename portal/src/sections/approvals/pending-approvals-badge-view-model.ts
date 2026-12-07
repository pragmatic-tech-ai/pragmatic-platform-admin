import { RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { Observable, type IDisposable } from '@pragmatic-tech-ai/todl-runtime'
import type { IPollScheduler } from '../../shell/poll-scheduler.js'
import type { IPageVisibility } from '../../shell/page-visibility.js'

// The header's pending agent-approval badge (resolvers only): how many Supervised requests an agent queued still wait
// for a decision, hidden at none; its click brings the Approvals section forward. Once started it counts at once and
// again every 30 s on the poll scheduler, and at once on Recount (after a decision). Polling stops while the page is
// hidden (it recounts and resumes when the page shows again) and for good once disposed. A count that fails keeps the
// last count (the next poll tries again); the counter itself decides what a 401 means. The console lists at most
// ListCap approvals, so a count at the cap reads as at least that many ("200+ agent approvals").
export class PendingApprovalsBadgeViewModel extends Observable
{
    public static readonly PollIntervalMs = 30000
    /** The most approvals one console list returns (pragmatic-app-host's AutomationEndpoint list limit). */
    public static readonly ListCap = 200
    private static readonly AtLeastMark = '+'
    private static readonly CountProperty = 'Count'
    private static readonly IsVisibleProperty = 'IsVisible'
    private static readonly TextProperty = 'Text'
    private static readonly OneText = '1 agent approval'
    private static readonly ManyTemplate = '{count} agent approvals'
    private static readonly CountToken = '{count}'
    private static readonly NoText = ''

    private readonly openCommand: RelayCommand
    private count = 0
    private started = false
    private disposed = false
    private generation = 0
    private pending: IDisposable | undefined
    private visibilityWatch: IDisposable | undefined

    public constructor(
        private readonly counter: () => Promise<number>,
        private readonly scheduler: IPollScheduler,
        private readonly visibility: IPageVisibility,
        open: () => void)
    {
        super()
        this.openCommand = new RelayCommand(() => open())
    }

    public get Count(): number
    {
        return this.count
    }

    public get IsVisible(): boolean
    {
        return this.count > 0
    }

    // '1 agent approval', 'N agent approvals'; '' at none.
    public get Text(): string
    {
        return PendingApprovalsBadgeViewModel.TextOf(this.count)
    }

    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }

    // Starts counting and polling (idempotent; a no-op once disposed).
    public Start(): void
    {
        if (this.started || this.disposed)
        {
            return
        }
        this.started = true
        this.visibilityWatch = this.visibility.OnChange(() => this.OnVisibilityChanged())
        if (!this.visibility.Hidden)
        {
            void this.Poll()
        }
    }

    // Counts now (after a decision), when started and not disposed.
    public async Recount(): Promise<void>
    {
        if (!this.started || this.disposed)
        {
            return
        }
        await this.CountNow()
    }

    public dispose(): void
    {
        this.disposed = true
        this.Cancel()
        this.visibilityWatch?.dispose()
        this.visibilityWatch = undefined
    }

    private OnVisibilityChanged(): void
    {
        if (this.disposed)
        {
            return
        }
        if (this.visibility.Hidden)
        {
            this.Cancel()
            return
        }
        void this.Poll()
    }

    // Counts, then schedules the next poll, unless the page hid or the badge was disposed meanwhile.
    private async Poll(): Promise<void>
    {
        this.Cancel()
        await this.CountNow()
        if (!this.disposed && !this.visibility.Hidden)
        {
            this.Cancel()
            this.pending = this.scheduler.Schedule(PendingApprovalsBadgeViewModel.PollIntervalMs, () => { void this.Poll() })
        }
    }

    // One count; a newer count started meanwhile wins (an older answer is dropped).
    private async CountNow(): Promise<void>
    {
        const generation = ++this.generation
        let next: number
        try
        {
            next = await this.counter()
        }
        catch
        {
            return
        }
        if (generation === this.generation && !this.disposed)
        {
            this.SetCount(next)
        }
    }

    private Cancel(): void
    {
        this.pending?.dispose()
        this.pending = undefined
    }

    private SetCount(next: number): void
    {
        const B = PendingApprovalsBadgeViewModel
        const old = this.count
        if (old === next)
        {
            return
        }
        this.count = next
        this.RaisePropertyChanged(B.CountProperty, old, next)
        this.RaisePropertyChanged(B.IsVisibleProperty, old > 0, next > 0)
        this.RaisePropertyChanged(B.TextProperty, B.TextOf(old), B.TextOf(next))
    }

    private static TextOf(count: number): string
    {
        const B = PendingApprovalsBadgeViewModel
        const shown = count >= B.ListCap ? String(B.ListCap) + B.AtLeastMark : String(count)
        return count === 0 ? B.NoText : count === 1 ? B.OneText : B.ManyTemplate.replace(B.CountToken, shown)
    }
}
