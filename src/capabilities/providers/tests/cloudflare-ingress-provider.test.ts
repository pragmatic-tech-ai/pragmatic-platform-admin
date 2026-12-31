import { describe, it } from 'node:test'
import { strict as assert } from 'node:assert'
import { ObjectKind } from '@pragmatic-tech-ai/pragmatic-app-host'
import { CapabilityFailure, CapabilityKind, CapabilityState, type CapabilityDeclaration, type CapabilityTarget } from '../../capability.js'
import { CapabilityProviderRegistry } from '../../capability-provider-registry.js'
import { CloudflareIngressProvider } from '../cloudflare-ingress-provider.js'
import type { DnsRecord, DnsRecordFilter, IDnsApi } from '../../../dns/cloudflare-dns-client.js'

/** An in-memory stand-in for the console's zone-scoped DNS client: name/type-filtered list, create (mints an
 *  id), update-by-id, delete-by-id. The provider derives upsert and delete-by-name on top. */
class FakeDns implements IDnsApi
{
    private records: DnsRecord[] = []
    private nextId = 1
    public FailWrites = false

    public async List(filter: DnsRecordFilter): Promise<DnsRecord[]>
    {
        return this.records
            .filter(record => (filter.Type === undefined || record.Type === filter.Type)
                && (filter.Name === undefined || record.Name === filter.Name)
                && (filter.NameStartsWith === undefined || record.Name.startsWith(filter.NameStartsWith))
                && (filter.NameEndsWith === undefined || record.Name.endsWith(filter.NameEndsWith)))
            .map(record => ({ ...record }))
    }

    public async Create(record: DnsRecord): Promise<DnsRecord>
    {
        if (this.FailWrites)
        {
            throw new Error('cloudflare unavailable')
        }
        const stored: DnsRecord = { ...record, Id: String(this.nextId++) }
        this.records.push(stored)
        return { ...stored }
    }

    public async Update(id: string, record: DnsRecord): Promise<DnsRecord>
    {
        if (this.FailWrites)
        {
            throw new Error('cloudflare unavailable')
        }
        const stored: DnsRecord = { ...record, Id: id }
        this.records = this.records.map(existing => (existing.Id === id ? stored : existing))
        return { ...stored }
    }

    public async Delete(id: string): Promise<void>
    {
        this.records = this.records.filter(record => record.Id !== id)
    }

    public get All(): readonly DnsRecord[]
    {
        return this.records
    }
}

const Host = 'env-1.hives.pragmatic-tech.ai'
const Target: CapabilityTarget = { Kind: ObjectKind.Environment, Id: 'env-1', Location: Host }
const Unaddressable: CapabilityTarget = { Kind: ObjectKind.Environment, Id: 'env-1' }

function Declaration(settings: Record<string, string>): CapabilityDeclaration
{
    return { Kind: CapabilityKind.Ingress, Settings: settings }
}

describe('CloudflareIngressProvider', () =>
{
    it('procures a CNAME for the target host and reports Ready', async () =>
    {
        const dns = new FakeDns()
        const provider = new CloudflareIngressProvider(dns)
        const status = await provider.Procure(Declaration({ content: 'edge.pragmatic-tech.ai' }), Target)
        assert.equal(status.State, CapabilityState.Ready)
        assert.equal(dns.All.length, 1)
        assert.equal(dns.All[0].Name, Host)
        assert.equal(dns.All[0].Type, 'CNAME')
        assert.equal(dns.All[0].Content, 'edge.pragmatic-tech.ai')
        assert.equal(dns.All[0].Proxied, false)
    })

    it('is idempotent — a second procure updates the one record, never duplicates', async () =>
    {
        const dns = new FakeDns()
        const provider = new CloudflareIngressProvider(dns)
        await provider.Procure(Declaration({ content: 'edge-a.pragmatic-tech.ai' }), Target)
        await provider.Procure(Declaration({ content: 'edge-b.pragmatic-tech.ai', proxied: 'true' }), Target)
        assert.equal(dns.All.length, 1)
        assert.equal(dns.All[0].Content, 'edge-b.pragmatic-tech.ai')
        assert.equal(dns.All[0].Proxied, true)
    })

    it('honours an explicit record type', async () =>
    {
        const dns = new FakeDns()
        const provider = new CloudflareIngressProvider(dns)
        await provider.Procure(Declaration({ content: '203.0.113.7', type: 'A' }), Target)
        assert.equal(dns.All[0].Type, 'A')
    })

    it('reports Requested before procure and Ready after, over the target alone', async () =>
    {
        const dns = new FakeDns()
        const provider = new CloudflareIngressProvider(dns)
        assert.equal((await provider.Status(Target)).State, CapabilityState.Requested)
        await provider.Procure(Declaration({ content: 'edge.pragmatic-tech.ai' }), Target)
        assert.equal((await provider.Status(Target)).State, CapabilityState.Ready)
    })

    it('tears the record down idempotently', async () =>
    {
        const dns = new FakeDns()
        const provider = new CloudflareIngressProvider(dns)
        await provider.Procure(Declaration({ content: 'edge.pragmatic-tech.ai' }), Target)
        await provider.Teardown(Target)
        assert.equal(dns.All.length, 0)
        await provider.Teardown(Target)
        assert.equal(dns.All.length, 0)
    })

    it('fails closed with SettingsInvalid when content is missing or the type is unknown', async () =>
    {
        const dns = new FakeDns()
        const provider = new CloudflareIngressProvider(dns)
        const noContent = await provider.Procure(Declaration({}), Target)
        assert.equal(noContent.State, CapabilityState.Failed)
        assert.equal(noContent.Failure, CapabilityFailure.SettingsInvalid)
        const badType = await provider.Procure(Declaration({ content: 'edge.pragmatic-tech.ai', type: 'WEIRD' }), Target)
        assert.equal(badType.Failure, CapabilityFailure.SettingsInvalid)
        assert.equal(dns.All.length, 0)
    })

    it('reports TargetUnavailable when the target carries no host', async () =>
    {
        const dns = new FakeDns()
        const provider = new CloudflareIngressProvider(dns)
        assert.equal((await provider.Procure(Declaration({ content: 'edge.pragmatic-tech.ai' }), Unaddressable)).Failure, CapabilityFailure.TargetUnavailable)
        assert.equal((await provider.Status(Unaddressable)).Failure, CapabilityFailure.TargetUnavailable)
        await provider.Teardown(Unaddressable)
        assert.equal(dns.All.length, 0)
    })

    it('maps a DNS API failure to ProcureFailed, not an unhandled throw', async () =>
    {
        const dns = new FakeDns()
        dns.FailWrites = true
        const provider = new CloudflareIngressProvider(dns)
        const status = await provider.Procure(Declaration({ content: 'edge.pragmatic-tech.ai' }), Target)
        assert.equal(status.State, CapabilityState.Failed)
        assert.equal(status.Failure, CapabilityFailure.ProcureFailed)
    })

    it('resolves as the Ingress provider through the registry', () =>
    {
        const provider = new CloudflareIngressProvider(new FakeDns())
        const registry = new CapabilityProviderRegistry([provider])
        assert.equal(registry.ProviderFor(CapabilityKind.Ingress, Target), provider)
    })
})
