import { ServiceKey, type IServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { PollScheduling, TimerPollScheduler, type IPollScheduler } from '../../shell/poll-scheduler.js'
import { PortalSectionService } from '../../shell/portal-section-service.js'
import type { PortalPageViewModel } from '../../shell/portal-page-view-model.js'
import { AgentTokenRevealPageViewModel } from './agent-token-reveal-page-view-model.js'
import { HiveDetailPageViewModel } from './hive-detail-page-view-model.js'
import { HivesPageViewModel } from './hives-page-view-model.js'
import { ProvisionWizardPageViewModel } from './provision-wizard-page-view-model.js'

// The Hives rail section: the hives list, a hive's detail (with its agent
// install bundle and token reissue), the Stand up a hive wizard (which ends on
// its one-time Bootstrap reveal) and a reissued agent token's reveal.
export class HivesSectionService extends PortalSectionService
{
    public static readonly Key = new ServiceKey<HivesSectionService>('HivesSectionService')

    private readonly timers = new TimerPollScheduler()

    public constructor(provider: IServiceProvider)
    {
        super(provider)
    }

    // Drives the automatic install's status polling: the registered scheduler
    // (tests), else the browser's timers.
    public get PollScheduler(): IPollScheduler
    {
        return this.Provider.get(PollScheduling.Key) ?? this.timers
    }

    public OpenHive(id: string): void
    {
        this.Present(new HiveDetailPageViewModel(this.Session, this, id))
    }

    // A reissued agent token's one-time reveal, over the hive's detail.
    public ShowAgentTokenReveal(hiveId: string, token: string): void
    {
        this.Present(new AgentTokenRevealPageViewModel(this.Session, this, hiveId, token))
    }

    // After a hive delete: back to the list (reloaded), which shows what the delete kept or may have left behind.
    public async BackAfterDelete(notice: string): Promise<void>
    {
        this.Back()
        const list = this.Current
        if (list instanceof HivesPageViewModel)
        {
            list.SetNotice(notice)
        }
        await this.RefreshCurrent()
    }

    // Opens the Stand up a hive wizard over the current page.
    public StandUp(): void
    {
        this.Present(new ProvisionWizardPageViewModel(this.Session, this))
    }

    // After the wizard's one-time values are confirmed: the wizard gives way
    // to the new hive's detail over a refreshed list, so Back skips the
    // cleared wizard and lists the new hive.
    public ShowHiveAfterProvision(id: string): void
    {
        this.Back()
        void this.RefreshCurrent()
        this.OpenHive(id)
    }

    // Opened from another section (Fleet, a tenant's hive binding): shows the
    // hive's detail directly over the hives list and brings Hives to the front.
    public ShowHive(id: string): void
    {
        void this.PresentOverRoot(new HiveDetailPageViewModel(this.Session, this, id))
        this.BringToFront()
    }

    protected override CreateRoot(): PortalPageViewModel
    {
        return new HivesPageViewModel(this.Session, this)
    }
}
