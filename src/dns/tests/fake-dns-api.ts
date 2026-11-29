import type { DnsRecord, DnsRecordFilter, IDnsApi } from '../cloudflare-dns-client.js'

/** The zone in memory: records with ids and creation times, listing by the same filters Cloudflare offers. */
export class FakeDnsApi implements IDnsApi
{
    public readonly Records: DnsRecord[] = []
    public readonly Calls: string[] = []
    public FailWith: Error | undefined
    public FailCreateOf: string | undefined
    public Now: () => number = () => Date.now()
    private sequence = 0

    public Seed(record: Omit<DnsRecord, 'Id'>): DnsRecord
    {
        const stored = { ...record, Id: 'r' + String(++this.sequence), CreatedOn: record.CreatedOn ?? new Date(this.Now()).toISOString() }
        this.Records.push(stored)
        return stored
    }

    public List(filter: DnsRecordFilter): Promise<DnsRecord[]>
    {
        this.Calls.push('list')
        if (this.FailWith !== undefined)
        {
            return Promise.reject(this.FailWith)
        }
        return Promise.resolve(this.Records.filter(record =>
            (filter.Type === undefined || record.Type === filter.Type)
            && (filter.Name === undefined || record.Name === filter.Name)
            && (filter.NameStartsWith === undefined || record.Name.startsWith(filter.NameStartsWith))
            && (filter.NameEndsWith === undefined || record.Name.endsWith(filter.NameEndsWith))).map(record => ({ ...record })))
    }

    public Create(record: DnsRecord): Promise<DnsRecord>
    {
        this.Calls.push('create ' + record.Name)
        if (this.FailWith !== undefined || this.FailCreateOf === record.Name)
        {
            return Promise.reject(this.FailWith ?? new Error('create failed'))
        }
        return Promise.resolve({ ...this.Seed(record) })
    }

    public Update(id: string, record: DnsRecord): Promise<DnsRecord>
    {
        this.Calls.push('update ' + record.Name)
        const at = this.Records.findIndex(candidate => candidate.Id === id)
        const keep = this.Records[at] as DnsRecord
        this.Records[at] = { ...record, Id: id, CreatedOn: keep.CreatedOn as string }
        return Promise.resolve({ ...(this.Records[at] as DnsRecord) })
    }

    public Delete(id: string): Promise<void>
    {
        this.Calls.push('delete ' + id)
        const at = this.Records.findIndex(candidate => candidate.Id === id)
        if (at >= 0)
        {
            this.Records.splice(at, 1)
        }
        return Promise.resolve()
    }

    public Names(): string[]
    {
        return this.Records.map(record => record.Name).sort()
    }
}
