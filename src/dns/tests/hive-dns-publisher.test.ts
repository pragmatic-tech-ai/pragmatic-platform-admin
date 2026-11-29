import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ConsoleAddress, HiveLevel } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import type { PlatformHiveRecord } from '../../platform-records.js'
import { HiveChannelWorld } from '../../hive-channel/tests/hive-channel-world.js'
import { CloudflareDnsError } from '../cloudflare-dns-client.js'
import { HiveDnsPublisher } from '../hive-dns-publisher.js'
import { FakeDnsApi } from './fake-dns-api.js'

class PublisherCases
{
    public static readonly Relay = '198.51.100.7'
    public static readonly Zone = '.hives.pragmatic-tech.ai'

    public static async Enrol(world: HiveChannelWorld, address: ConsoleAddress): Promise<FakeHiveAgent>
    {
        const agent = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await agent.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, address)
        return agent
    }

    public static Publisher(world: HiveChannelWorld, dns: FakeDnsApi, log: string[] = []): HiveDnsPublisher
    {
        return new HiveDnsPublisher(dns, PublisherCases.Relay, world.Directory, world.Placements, line => log.push(line))
    }
}

describe('HiveDnsPublisher', () =>
{
    it('relayed names get an A record to frontdoor, direct names to the reported ingress', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const dns = new FakeDnsApi()
        await PublisherCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-relayed'))
        await PublisherCases.Enrol(world, ConsoleAddress.HiveSubdomain('acme-direct', '203.0.113.9'))
        await PublisherCases.Enrol(world, ConsoleAddress.OwnDomain('console.acme.example'))
        const result = await PublisherCases.Publisher(world, dns).Reconcile()
        assert.equal(result.Created, 4)
        const byName = new Map(dns.Records.map(record => [record.Name, record]))
        assert.equal(byName.get('acme-relayed' + PublisherCases.Zone)?.Content, PublisherCases.Relay)
        assert.equal(byName.get('acme-relayed-idp' + PublisherCases.Zone)?.Content, PublisherCases.Relay)
        assert.equal(byName.get('acme-direct' + PublisherCases.Zone)?.Content, '203.0.113.9')
        assert.equal(byName.get('acme-direct-idp' + PublisherCases.Zone)?.Content, '203.0.113.9')
        assert.ok(dns.Records.every(record => record.Type === 'A' && record.Ttl === 300 && record.Proxied === false && record.Comment === HiveDnsPublisher.OwnComment))
        assert.equal(dns.Records.length, 4, 'a hive on its own domain gets no record')
    })

    it('a hosted placement is published at the relay before its hive has enrolled; an IPv6 or host-name ingress is AAAA or CNAME', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const dns = new FakeDnsApi()
        const placement = await world.Placements.Request(HiveChannelWorld.ClientId, HiveChannelWorld.TenantA, HiveChannelWorld.IssuedBy)
        await world.Placements.Schedule(placement.id, { HostId: 'hsaaaaaaaaaa', Label: 'acme-x7k2', HiveHostName: 'acme-x7k2.hives.pragmatic-tech.ai', EngineVersion: '0.1.0', ChartDigest: 'sha256:' + 'a'.repeat(64) })
        await PublisherCases.Enrol(world, ConsoleAddress.HiveSubdomain('acme-six', '2001:db8::7'))
        await PublisherCases.Enrol(world, ConsoleAddress.HiveSubdomain('acme-cname', 'lb.acme.example'))
        await PublisherCases.Publisher(world, dns).Reconcile()
        const byName = new Map(dns.Records.map(record => [record.Name, record]))
        assert.equal(byName.get('acme-x7k2' + PublisherCases.Zone)?.Content, PublisherCases.Relay)
        assert.equal(byName.get('acme-six' + PublisherCases.Zone)?.Type, 'AAAA')
        assert.equal(byName.get('acme-cname' + PublisherCases.Zone)?.Type, 'CNAME')
    })

    it('a second run changes nothing; a changed ingress address is updated', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const dns = new FakeDnsApi()
        const publisher = PublisherCases.Publisher(world, dns)
        const hive = await PublisherCases.Enrol(world, ConsoleAddress.HiveSubdomain('acme-direct', '203.0.113.9'))
        await publisher.Reconcile()
        const again = await publisher.Reconcile()
        assert.deepEqual([again.Created, again.Updated, again.Deleted, again.Failed], [0, 0, 0, 0])
        const record = world.Directory.GetHive(hive.Self.Id) as PlatformHiveRecord | undefined
        assert.ok(record !== undefined)
        await world.Directory.ReEnrolHive(hive.Self.Id, {
            id: hive.Self.Id, tenantId: HiveChannelWorld.TenantA, level: 'enrolled' as never, publicKey: record.publicKey as string, keyId: record.keyId as string, engineVersion: '0.1.0',
            consoleAddress: { Option: ConsoleAddress.HiveSubdomain('acme-direct', '203.0.113.10').Option, Host: 'acme-direct' + PublisherCases.Zone, IngressAddress: '203.0.113.10' }, enrolledBy: HiveChannelWorld.IssuedBy,
        })
        const moved = await publisher.Reconcile()
        assert.equal(moved.Updated, 2)
        assert.ok(dns.Records.every(record2 => record2.Content === '203.0.113.10'))
    })

    it('leaving deletes both records, and a removed placement deletes its names', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const dns = new FakeDnsApi()
        const publisher = PublisherCases.Publisher(world, dns)
        const hive = await PublisherCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-relayed'))
        const placement = await world.Placements.Request(HiveChannelWorld.ClientId, HiveChannelWorld.TenantA, HiveChannelWorld.IssuedBy)
        await world.Placements.Schedule(placement.id, { HostId: 'hsaaaaaaaaaa', Label: 'acme-x7k2', HiveHostName: 'acme-x7k2.hives.pragmatic-tech.ai', EngineVersion: '0.1.0', ChartDigest: 'sha256:' + 'a'.repeat(64) })
        await publisher.Reconcile()
        assert.equal(dns.Records.length, 4)
        await world.Directory.MarkHiveLeft(hive.Self.Id)
        const left = await publisher.Reconcile()
        assert.equal(left.Deleted, 2)
        assert.deepEqual(dns.Names(), ['acme-x7k2-idp' + PublisherCases.Zone, 'acme-x7k2' + PublisherCases.Zone].sort())
        await world.Placements.BeginRemoval(placement.id)
        await world.Placements.MarkRemoved(placement.id)
        await publisher.Reconcile()
        assert.equal(dns.Records.length, 0)
    })

    it('never touches a record it did not write, nor takes a name someone else holds', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const dns = new FakeDnsApi()
        dns.Seed({ Type: 'A', Name: 'www' + PublisherCases.Zone, Content: '192.0.2.1', Ttl: 300, Proxied: true })
        dns.Seed({ Type: 'A', Name: 'acme-relayed' + PublisherCases.Zone, Content: '192.0.2.2', Ttl: 300, Proxied: false })
        await PublisherCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-relayed'))
        const result = await PublisherCases.Publisher(world, dns).Reconcile()
        assert.equal(result.Created, 1, 'only the sign-in name, whose name is free')
        assert.equal(dns.Records.find(record => record.Name === 'www' + PublisherCases.Zone)?.Content, '192.0.2.1')
        assert.equal(dns.Records.find(record => record.Name === 'acme-relayed' + PublisherCases.Zone)?.Content, '192.0.2.2')
    })

    it('a failing DNS API never throws; the failing record is retried by the next run', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const dns = new FakeDnsApi()
        const log: string[] = []
        const publisher = PublisherCases.Publisher(world, dns, log)
        await PublisherCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-relayed'))
        dns.FailCreateOf = 'acme-relayed' + PublisherCases.Zone
        const first = await publisher.Reconcile()
        assert.deepEqual([first.Created, first.Failed], [1, 1])
        dns.FailCreateOf = undefined
        assert.equal((await publisher.Reconcile()).Created, 1)
        dns.FailWith = new CloudflareDnsError('list', 503)
        assert.equal((await publisher.Reconcile()).Failed, 1)
        assert.ok(log.length >= 2 && log.every(line => !line.includes('token')))
    })
})
