import {
    AgentExchangeRefusal, DnsChallengeClear, DnsChallengeReady, DnsChallengeRequest, MessageKind, ParticipantRole,
    type IBodyDecoder, type VerifiedMessage,
} from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { AgentAnswer, AgentExchangeRefusedError, type IAgentMessageHandler } from '../hive-channel/platform-agent-exchange.js'
import { HiveNames, type INamedHives } from '../hive-names/hive-names.js'
import { PlatformHiveRecords } from '../platform-records.js'
import { CloudflareDnsError, type DnsRecord, type IDnsApi } from './cloudflare-dns-client.js'

/**
 * The ACME DNS-01 answers the platform publishes for the hives (C5.2): `_acme-challenge.<name>` TXT records in the hive
 * zone, only for a name that is one of the asking hive's own (its console and sign-in names; a foreign name is refused
 * `mismatch`, so a hive cannot obtain a certificate for another hive's name). A request is answered `ready` once the
 * record is visible at Cloudflare's API. A hive has at most 4 open challenges (more is `unavailable`, retry later). A
 * challenge ends when the hive clears it or, at the latest, 10 minutes after it was published: the sweeper removes any
 * of this service's challenge records older than that, so a hive that died mid-order leaves nothing behind. Only
 * records carrying the service's own comment are ever read back, counted or deleted.
 */
export class DnsChallenges
{
    public static readonly MaxOpenPerHive = 4
    public static readonly MaxAgeMs = 10 * 60_000
    public static readonly SweepMs = 60_000
    public static readonly OwnComment = 'pragmatic-hive-acme'
    private static readonly Ttl = 60
    private static readonly TxtRecord = 'TXT'
    private static readonly VisibleTries = 4
    private static readonly VisiblePauseMs = 250
    private static readonly Quote = /^"|"$/g
    private static readonly LogPrefix = '[dns-challenge] '
    private static readonly SweepFailedLine = 'sweep failed: '

    private timer: NodeJS.Timeout | undefined

    public constructor(
        private readonly dns: IDnsApi,
        private readonly hives: INamedHives,
        private readonly now: () => number = () => Date.now(),
        private readonly pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
        private readonly log: (line: string) => void = line => console.error(line))
    {
    }

    /** Publishes the challenge for one of the hive's own names and waits until the record is visible. */
    public async Publish(hiveId: string, name: string, value: string): Promise<void>
    {
        const C = DnsChallenges
        const own = this.OwnNames(hiveId)
        if (!own.includes(name))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
        }
        try
        {
            const open = (await Promise.all(own.map(n => this.OpenOn(n)))).flat()
            const recordName = HiveNames.ChallengePrefix + name
            if (!open.some(record => record.Name === recordName && C.ValueOf(record) === value))
            {
                if (open.length >= C.MaxOpenPerHive)
                {
                    throw new AgentExchangeRefusedError(AgentExchangeRefusal.Unavailable)
                }
                await this.dns.Create({ Type: C.TxtRecord, Name: recordName, Content: value, Ttl: C.Ttl, Proxied: false, Comment: C.OwnComment })
            }
            await this.WaitVisible(recordName, value)
        }
        catch (error)
        {
            if (error instanceof AgentExchangeRefusedError)
            {
                throw error
            }
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Unavailable)
        }
    }

    /** Removes the challenge records of one of the hive's own names (done, or abandoned). */
    public async Clear(hiveId: string, name: string): Promise<void>
    {
        if (!this.OwnNames(hiveId).includes(name))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
        }
        try
        {
            for (const record of await this.OpenOn(name))
            {
                await this.dns.Delete(record.Id as string)
            }
        }
        catch (error)
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Unavailable)
        }
    }

    /** Removes every challenge record this service published more than 10 minutes ago; returns how many. */
    public async Sweep(): Promise<number>
    {
        const C = DnsChallenges
        const records = await this.dns.List({ Type: C.TxtRecord, NameStartsWith: HiveNames.ChallengePrefix })
        const stale = records.filter(record => record.Comment === C.OwnComment && C.Age(record, this.now()) > C.MaxAgeMs)
        for (const record of stale)
        {
            await this.dns.Delete(record.Id as string)
        }
        return stale.length
    }

    public Start(): void
    {
        if (this.timer === undefined)
        {
            this.timer = setInterval(() =>
            {
                this.Sweep().catch((error: unknown) => this.log(DnsChallenges.LogPrefix + DnsChallenges.SweepFailedLine + (error instanceof CloudflareDnsError ? error.message : String(typeof error))))
            }, DnsChallenges.SweepMs)
            this.timer.unref()
        }
    }

    public Stop(): void
    {
        clearInterval(this.timer)
        this.timer = undefined
    }

    private OwnNames(hiveId: string): readonly string[]
    {
        const hive = this.hives.GetHive(hiveId)
        if (hive === undefined || PlatformHiveRecords.HasLeft(hive))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.HiveGone)
        }
        return HiveNames.Of(hive)
    }

    /** This service's challenge records on one of the hive's names. */
    private async OpenOn(name: string): Promise<DnsRecord[]>
    {
        const C = DnsChallenges
        return (await this.dns.List({ Type: C.TxtRecord, Name: HiveNames.ChallengePrefix + name })).filter(record => record.Comment === C.OwnComment)
    }

    private async WaitVisible(recordName: string, value: string): Promise<void>
    {
        const C = DnsChallenges
        for (let attempt = 0; attempt < C.VisibleTries; attempt++)
        {
            const records = await this.dns.List({ Type: C.TxtRecord, Name: recordName })
            if (records.some(record => C.ValueOf(record) === value))
            {
                return
            }
            await this.pause(C.VisiblePauseMs)
        }
        throw new AgentExchangeRefusedError(AgentExchangeRefusal.Unavailable)
    }

    /** A TXT record's value without the quotes Cloudflare may add. */
    private static ValueOf(record: DnsRecord): string
    {
        return record.Content.replace(DnsChallenges.Quote, '')
    }

    private static Age(record: DnsRecord, now: number): number
    {
        const created = record.CreatedOn === undefined ? Number.NaN : Date.parse(record.CreatedOn)
        return Number.isNaN(created) ? Number.POSITIVE_INFINITY : now - created
    }
}

/** A hive's `DnsChallengeRequest`: publish the TXT record, answer `DnsChallengeReady`. */
export class DnsChallengeHandler implements IAgentMessageHandler<DnsChallengeRequest>
{
    public readonly Kind = MessageKind.DnsChallengeRequest
    public readonly Issuer = ParticipantRole.Hive
    public readonly Decoder: IBodyDecoder<DnsChallengeRequest> = DnsChallengeRequest

    public constructor(private readonly challenges: DnsChallenges)
    {
    }

    public async Handle(message: VerifiedMessage<DnsChallengeRequest>): Promise<AgentAnswer>
    {
        await this.challenges.Publish(message.Issuer.Id, message.Body.Name, message.Body.Value)
        return new AgentAnswer(MessageKind.DnsChallengeReady, DnsChallengeReady.Create(message.Body.Name))
    }
}

/** A hive's `DnsChallengeClear`: remove the TXT record; acknowledged without a body. */
export class DnsChallengeClearHandler implements IAgentMessageHandler<DnsChallengeClear>
{
    public readonly Kind = MessageKind.DnsChallengeClear
    public readonly Issuer = ParticipantRole.Hive
    public readonly Decoder: IBodyDecoder<DnsChallengeClear> = DnsChallengeClear

    public constructor(private readonly challenges: DnsChallenges)
    {
    }

    public async Handle(message: VerifiedMessage<DnsChallengeClear>): Promise<null>
    {
        await this.challenges.Clear(message.Issuer.Id, message.Body.Name)
        return null
    }
}
