import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AgentExchangeRefusal, ConsoleAddress, DnsChallengeClear, DnsChallengeReady, DnsChallengeRequest, HiveLevel, MessageKind } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { HiveChannelWorld, WorldRefusalError } from '../../hive-channel/tests/hive-channel-world.js'
import { DnsChallengeClearHandler, DnsChallengeHandler, DnsChallenges } from '../dns-challenge-handler.js'
import { FakeDnsApi } from './fake-dns-api.js'

class ChallengeCases
{
    public static readonly Value = 'A'.repeat(43)
    public static readonly Other = 'B'.repeat(43)
    public static readonly Name = 'acme-prod.hives.pragmatic-tech.ai'
    public static readonly Idp = 'acme-prod-idp.hives.pragmatic-tech.ai'
    public static readonly Txt = '_acme-challenge.acme-prod.hives.pragmatic-tech.ai'
    public static Now = Date.parse('2026-11-29T12:00:00Z')

    public static Refused(code: AgentExchangeRefusal): (error: unknown) => boolean
    {
        return (error: unknown) => error instanceof WorldRefusalError && error.Code === code
    }

    /** A world whose exchange also takes the challenge kinds, over a fake zone. */
    public static async World(): Promise<{ World: HiveChannelWorld, Dns: FakeDnsApi, Challenges: DnsChallenges, Hive: FakeHiveAgent }>
    {
        const world = await HiveChannelWorld.Create()
        const dns = new FakeDnsApi()
        dns.Now = () => ChallengeCases.Now
        const challenges = new DnsChallenges(dns, world.Directory, () => ChallengeCases.Now, () => Promise.resolve())
        world.AddHandlers([new DnsChallengeHandler(challenges), new DnsChallengeClearHandler(challenges)])
        const hive = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await hive.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.RelayedHiveSubdomain('acme-prod'))
        return { World: world, Dns: dns, Challenges: challenges, Hive: hive }
    }

    public static async Clear(hive: FakeHiveAgent, name: string): Promise<void>
    {
        await hive.Send(MessageKind.DnsChallengeClear, DnsChallengeClear.Create(name))
    }

    public static async Ask(hive: FakeHiveAgent, name: string, value: string): Promise<DnsChallengeReady>
    {
        const reply = await hive.Send(MessageKind.DnsChallengeRequest, DnsChallengeRequest.Create(name, value))
        assert.ok(reply !== null)
        return (await hive.Verifier().Verify(reply, MessageKind.DnsChallengeReady, DnsChallengeReady)).Body
    }
}

describe('DnsChallengeHandler', () =>
{
    it('answers ready after the TXT is created', async () =>
    {
        const { Dns, Hive } = await ChallengeCases.World()
        const ready = await ChallengeCases.Ask(Hive, ChallengeCases.Name, ChallengeCases.Value)
        assert.equal(ready.Name, ChallengeCases.Name)
        assert.equal(Dns.Records.length, 1)
        assert.deepEqual([Dns.Records[0]?.Type, Dns.Records[0]?.Name, Dns.Records[0]?.Content, Dns.Records[0]?.Proxied], ['TXT', ChallengeCases.Txt, ChallengeCases.Value, false])
        const again = await ChallengeCases.Ask(Hive, ChallengeCases.Name, ChallengeCases.Value)
        assert.equal(again.Name, ChallengeCases.Name)
        assert.equal(Dns.Records.length, 1, 'the same challenge asked again adds no second record')
        await ChallengeCases.Ask(Hive, ChallengeCases.Idp, ChallengeCases.Other)
        assert.equal(Dns.Records.length, 2)
    })

    it('a foreign name is refused, whether another hive\'s, unknown, or not the hive\'s own TXT name', async () =>
    {
        const { World, Dns, Hive } = await ChallengeCases.World()
        const other = new FakeHiveAgent(World.Channel, World.Clock, World.TrustRoot.PublicKey)
        await other.Enrol(await World.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.RelayedHiveSubdomain('acme-other'))
        await assert.rejects(ChallengeCases.Ask(other, ChallengeCases.Name, ChallengeCases.Value), ChallengeCases.Refused(AgentExchangeRefusal.Mismatch))
        await assert.rejects(ChallengeCases.Ask(Hive, 'nobody.hives.pragmatic-tech.ai', ChallengeCases.Value), ChallengeCases.Refused(AgentExchangeRefusal.Mismatch))
        await assert.rejects(ChallengeCases.Clear(Hive, 'acme-other.hives.pragmatic-tech.ai'), ChallengeCases.Refused(AgentExchangeRefusal.Mismatch))
        assert.equal(Dns.Records.length, 0)
        const own = new FakeHiveAgent(World.Channel, World.Clock, World.TrustRoot.PublicKey)
        await own.Enrol(await World.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.OwnDomain('console.acme.example'))
        await assert.rejects(ChallengeCases.Ask(own, ChallengeCases.Name, ChallengeCases.Value), ChallengeCases.Refused(AgentExchangeRefusal.Mismatch))
    })

    it('clear removes the record, and the 10-minute sweep removes a challenge the hive never cleared', async () =>
    {
        const { Challenges, Dns, Hive } = await ChallengeCases.World()
        await ChallengeCases.Ask(Hive, ChallengeCases.Name, ChallengeCases.Value)
        await ChallengeCases.Clear(Hive, ChallengeCases.Name)
        assert.equal(Dns.Records.length, 0)
        await ChallengeCases.Ask(Hive, ChallengeCases.Name, ChallengeCases.Value)
        Dns.Seed({ Type: 'TXT', Name: '_acme-challenge.else.hives.pragmatic-tech.ai', Content: 'x', Ttl: 60, Proxied: false })
        ChallengeCases.Now += 9 * 60_000
        assert.equal(await Challenges.Sweep(), 0, 'nine minutes old: still open')
        ChallengeCases.Now += 2 * 60_000
        assert.equal(await Challenges.Sweep(), 1)
        assert.deepEqual(Dns.Names(), ['_acme-challenge.else.hives.pragmatic-tech.ai'], 'a record this service did not write is never swept')
    })

    it('at most 4 open challenges per hive', async () =>
    {
        const { Dns, Hive } = await ChallengeCases.World()
        for (const letter of ['A', 'B', 'C', 'D'])
        {
            await ChallengeCases.Ask(Hive, ChallengeCases.Name, letter.repeat(43))
        }
        await assert.rejects(ChallengeCases.Ask(Hive, ChallengeCases.Idp, 'E'.repeat(43)), ChallengeCases.Refused(AgentExchangeRefusal.Unavailable))
        assert.equal(Dns.Records.length, 4)
        await ChallengeCases.Clear(Hive, ChallengeCases.Name)
        await ChallengeCases.Ask(Hive, ChallengeCases.Idp, 'E'.repeat(43))
    })

    it('a DNS API that fails, or never shows the record, answers unavailable and publishes nothing ready', async () =>
    {
        const { Challenges, Dns, Hive } = await ChallengeCases.World()
        Dns.FailWith = new Error('down')
        await assert.rejects(ChallengeCases.Ask(Hive, ChallengeCases.Name, ChallengeCases.Value), ChallengeCases.Refused(AgentExchangeRefusal.Unavailable))
        Dns.FailWith = undefined
        const create = Dns.Create.bind(Dns)
        Dns.Create = async record =>
        {
            const stored = await create(record)
            Dns.Records.splice(0, Dns.Records.length)
            return stored
        }
        await assert.rejects(ChallengeCases.Ask(Hive, ChallengeCases.Name, ChallengeCases.Value), ChallengeCases.Refused(AgentExchangeRefusal.Unavailable))
        assert.ok(Challenges !== undefined)
    })
})
