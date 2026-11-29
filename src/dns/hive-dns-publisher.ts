import { ConsoleAddressOption, ProtocolNames } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import type { PlatformHiveRecord } from '../platform-records.js'
import { HiveNames, HiveNameBook, type INamedHives, type INamedPlacements } from '../hive-names/hive-names.js'
import { CloudflareDnsError, type DnsRecord, type IDnsApi } from './cloudflare-dns-client.js'

/** What one reconciliation did. */
export class DnsReconciliation
{
    public constructor(public readonly Created: number, public readonly Updated: number, public readonly Deleted: number, public readonly Failed: number)
    {
    }
}

/** The type and content a name should have. */
class WantedRecord
{
    public constructor(public readonly Type: string, public readonly Content: string)
    {
    }
}

/**
 * Keeps the hive zone's records equal to what the platform's records say (C5.2): for every hive that serves a subdomain
 * and every hosted placement that holds a label, both of its names get a DNS-only record (never Cloudflare-proxied,
 * passthrough) with TTL 300: a relayed name (relayed hives, hosted placements) points at the relay address (frontdoor),
 * a direct name at the ingress address the hive reported (a host name there becomes a CNAME). A record whose name no
 * hive or placement holds any more (the hive left, the placement was removed) is deleted. Only records carrying this
 * publisher's own comment are ever changed or deleted: no other record in the zone is touched, and a name someone else
 * holds is left alone. A reconciliation runs when something changes (`Changed`) and every few minutes, one at a time; a
 * failing record is retried at the next one and never fails the caller.
 */
export class HiveDnsPublisher
{
    public static readonly OwnComment = 'pragmatic-hive-names'
    public static readonly Ttl = 300
    public static readonly IntervalMs = 5 * 60_000
    public static readonly SoonMs = 2000
    private static readonly ARecord = 'A'
    private static readonly AaaaRecord = 'AAAA'
    private static readonly CnameRecord = 'CNAME'
    private static readonly OurTypes: ReadonlySet<string> = new Set(['A', 'AAAA', 'CNAME'])
    private static readonly LogPrefix = '[hive-dns] '
    private static readonly FailedLine = 'record failed: '
    private static readonly ReconcileFailedLine = 'reconciliation failed: '

    private readonly names: HiveNameBook
    private running: Promise<DnsReconciliation> | undefined
    private pendingAgain = false
    private interval: NodeJS.Timeout | undefined
    private soon: NodeJS.Timeout | undefined

    public constructor(
        private readonly dns: IDnsApi,
        private readonly relayAddress: string,
        private readonly hives: INamedHives,
        private readonly placements: INamedPlacements,
        private readonly log: (line: string) => void = line => console.error(line))
    {
        this.names = new HiveNameBook(hives, placements)
    }

    /** The record every held name should have. */
    public Wanted(): ReadonlyMap<string, DnsRecord>
    {
        const wanted = new Map<string, DnsRecord>()
        for (const placement of this.placements.List())
        {
            for (const name of this.names.NamesOfPlacement(placement))
            {
                wanted.set(name, this.Record(name, this.RelayRecord()))
            }
        }
        for (const hive of this.hives.ListHives())
        {
            const want = this.WantedFor(hive)
            for (const name of HiveNames.Of(hive))
            {
                wanted.set(name, this.Record(name, want))
            }
        }
        return wanted
    }

    /** Brings the zone to `Wanted`. Never rejects; what failed is retried by the next one. */
    public Reconcile(): Promise<DnsReconciliation>
    {
        if (this.running !== undefined)
        {
            this.pendingAgain = true
            return this.running
        }
        const run = this.Run().finally(() =>
        {
            this.running = undefined
            if (this.pendingAgain)
            {
                this.pendingAgain = false
                void this.Reconcile()
            }
        })
        this.running = run
        return run
    }

    /** Something changed (an enrolment, a placement): reconcile soon. */
    public Changed(): void
    {
        if (this.soon === undefined)
        {
            this.soon = setTimeout(() =>
            {
                this.soon = undefined
                void this.Reconcile()
            }, HiveDnsPublisher.SoonMs)
            this.soon.unref()
        }
    }

    public Start(): void
    {
        if (this.interval === undefined)
        {
            this.interval = setInterval(() => void this.Reconcile(), HiveDnsPublisher.IntervalMs)
            this.interval.unref()
            void this.Reconcile()
        }
    }

    public Stop(): void
    {
        clearInterval(this.interval)
        clearTimeout(this.soon)
        this.interval = undefined
        this.soon = undefined
    }

    private async Run(): Promise<DnsReconciliation>
    {
        const H = HiveDnsPublisher
        let created = 0
        let updated = 0
        let deleted = 0
        let failed = 0
        let existing: DnsRecord[]
        try
        {
            existing = await this.dns.List({ NameEndsWith: HiveNames.ZoneSuffix })
        }
        catch (error)
        {
            this.log(H.LogPrefix + H.ReconcileFailedLine + H.Describe(error))
            return new DnsReconciliation(0, 0, 0, 1)
        }
        const wanted = this.Wanted()
        const byName = new Map<string, DnsRecord[]>()
        for (const record of existing)
        {
            byName.set(record.Name, [...(byName.get(record.Name) ?? []), record])
        }
        for (const [name, want] of wanted)
        {
            const here = byName.get(name) ?? []
            const ours = here.filter(record => H.IsOurs(record))
            if (here.length > ours.length)
            {
                continue
            }
            try
            {
                const current = ours[0]
                if (current === undefined)
                {
                    await this.dns.Create(want)
                    created += 1
                }
                else if (current.Type !== want.Type || current.Content !== want.Content || current.Proxied || current.Ttl !== want.Ttl)
                {
                    await this.dns.Update(current.Id as string, want)
                    updated += 1
                }
                for (const extra of ours.slice(1))
                {
                    await this.dns.Delete(extra.Id as string)
                    deleted += 1
                }
            }
            catch (error)
            {
                failed += 1
                this.log(H.LogPrefix + H.FailedLine + name + ' ' + H.Describe(error))
            }
        }
        for (const [name, here] of byName)
        {
            if (wanted.has(name))
            {
                continue
            }
            for (const record of here.filter(candidate => H.IsOurs(candidate)))
            {
                try
                {
                    await this.dns.Delete(record.Id as string)
                    deleted += 1
                }
                catch (error)
                {
                    failed += 1
                    this.log(H.LogPrefix + H.FailedLine + name + ' ' + H.Describe(error))
                }
            }
        }
        return new DnsReconciliation(created, updated, deleted, failed)
    }

    private static IsOurs(record: DnsRecord): boolean
    {
        return record.Comment === HiveDnsPublisher.OwnComment && HiveDnsPublisher.OurTypes.has(record.Type)
    }

    private WantedFor(hive: PlatformHiveRecord): WantedRecord
    {
        const address = hive.consoleAddress
        if (address === undefined || address.Option === ConsoleAddressOption.RelayedHiveSubdomain || address.IngressAddress === null)
        {
            return this.RelayRecord()
        }
        return HiveDnsPublisher.RecordOf(address.IngressAddress)
    }

    private RelayRecord(): WantedRecord
    {
        return HiveDnsPublisher.RecordOf(this.relayAddress)
    }

    private static RecordOf(address: string): WantedRecord
    {
        const H = HiveDnsPublisher
        if (ProtocolNames.Ipv4.test(address))
        {
            return new WantedRecord(H.ARecord, address)
        }
        return new WantedRecord(ProtocolNames.Ipv6.test(address) ? H.AaaaRecord : H.CnameRecord, address)
    }

    private Record(name: string, want: WantedRecord): DnsRecord
    {
        return { Type: want.Type, Name: name, Content: want.Content, Ttl: HiveDnsPublisher.Ttl, Proxied: false, Comment: HiveDnsPublisher.OwnComment }
    }

    /** An error as a log text: the DNS error's own (operation and status), else only the error's name. */
    private static Describe(error: unknown): string
    {
        return error instanceof CloudflareDnsError ? error.message : (error instanceof Error ? error.name : typeof error)
    }
}
