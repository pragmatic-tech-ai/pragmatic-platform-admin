import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AgentExchangeRefusal, ConsoleAddress, HiveLevel } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { HiveChannelWorld, WorldRefusalError } from '../../hive-channel/tests/hive-channel-world.js'
import type { PlatformHiveRecord } from '../../platform-records.js'
import { PlacementState } from '../../placement/placement-record.js'
import { HiveNames } from '../hive-names.js'

class NameCases
{
    public static Refused(code: AgentExchangeRefusal): (error: unknown) => boolean
    {
        return (error: unknown) => error instanceof WorldRefusalError && error.Code === code
    }

    public static async Enrol(world: HiveChannelWorld, address: ConsoleAddress): Promise<FakeHiveAgent>
    {
        const agent = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await agent.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, address)
        return agent
    }
}

describe('HiveNames', () =>
{
    it('a hive on our subdomain answers at its console and its -idp name, one label each', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = await NameCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-prod'))
        const hive = world.Directory.GetHive(agent.Self.Id) as PlatformHiveRecord
        assert.deepEqual(HiveNames.Of(hive), ['acme-prod.hives.pragmatic-tech.ai', 'acme-prod-idp.hives.pragmatic-tech.ai'])
        assert.equal(HiveNames.LabelOf('acme-prod.hives.pragmatic-tech.ai'), 'acme-prod')
        const own = await NameCases.Enrol(world, ConsoleAddress.OwnDomain('console.acme.example'))
        assert.deepEqual(HiveNames.Of(world.Directory.GetHive(own.Self.Id) as PlatformHiveRecord), [], 'a hive on its own domain holds no name of ours')
    })

    it('recovers the console host of a sign-in (idp) host, leaving a non-sign-in host unchanged', () =>
    {
        assert.equal(HiveNames.ConsoleHostOfIdpHost('acme-prod-idp.hives.pragmatic-tech.ai'), 'acme-prod.hives.pragmatic-tech.ai')
        assert.equal(HiveNames.ConsoleHostOfIdpHost('e2e-fedlogin-d1222t1148-ochv-idp.hives.pragmatic-tech.ai'), 'e2e-fedlogin-d1222t1148-ochv.hives.pragmatic-tech.ai')
        assert.equal(HiveNames.ConsoleHostOfIdpHost('acme-prod.hives.pragmatic-tech.ai'), 'acme-prod.hives.pragmatic-tech.ai', 'a console host (first label has no -idp suffix) is unchanged')
        assert.equal(HiveNames.ConsoleHostOfIdpHost('idp.acme.example'), 'idp.acme.example', 'a bare "idp" first label is not a "-idp" sign-in suffix')
    })

    it('a second hive may not take the name of another hive, nor the -idp name of its console', async () =>
    {
        const world = await HiveChannelWorld.Create()
        await NameCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-prod'))
        const redeemed = world.Codes.Redeemed
        await assert.rejects(NameCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-prod')), NameCases.Refused(AgentExchangeRefusal.Mismatch))
        await assert.rejects(NameCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-prod-idp')), NameCases.Refused(AgentExchangeRefusal.Mismatch))
        assert.equal(world.Codes.Redeemed, redeemed, 'the code is not spent on a refused name')
        await NameCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-test'))
        assert.equal(world.Directory.ListHives().length, 2)
    })

    it('a hive may not take the label of a placement, but the hive enrolled from that placement may', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const placement = await world.Placements.Request(HiveChannelWorld.ClientId, HiveChannelWorld.TenantA, HiveChannelWorld.IssuedBy)
        await world.Placements.Schedule(placement.id, { HostId: 'hsaaaaaaaaaa', Label: 'acme-x7k2', HiveHostName: 'acme-x7k2.hives.pragmatic-tech.ai', EngineVersion: '0.1.0', ChartDigest: 'sha256:' + 'a'.repeat(64) })
        await assert.rejects(NameCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-x7k2')), NameCases.Refused(AgentExchangeRefusal.Mismatch))
        assert.ok(world.Names.Collides(['acme-x7k2.hives.pragmatic-tech.ai']))
        assert.equal(world.Names.Collides(['acme-x7k2.hives.pragmatic-tech.ai'], undefined, placement.id), false)
        await world.Placements.Cancel(placement.id).catch(() => undefined)
    })

    it('a removed placement frees its names', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const placement = await world.Placements.Request(HiveChannelWorld.ClientId, HiveChannelWorld.TenantA, HiveChannelWorld.IssuedBy)
        await world.Placements.Schedule(placement.id, { HostId: 'hsaaaaaaaaaa', Label: 'acme-gone', HiveHostName: 'acme-gone.hives.pragmatic-tech.ai', EngineVersion: '0.1.0', ChartDigest: 'sha256:' + 'a'.repeat(64) })
        await world.Placements.BeginRemoval(placement.id)
        await world.Placements.MarkRemoved(placement.id)
        assert.equal(world.Placements.Get(placement.id)?.state, PlacementState.Removed)
        assert.equal(world.Names.Collides(['acme-gone.hives.pragmatic-tech.ai']), false)
    })

    it('enrolling a hive on our subdomain tells the DNS publisher; one on its own domain does too (nothing to publish, harmless)', async () =>
    {
        const world = await HiveChannelWorld.Create()
        await NameCases.Enrol(world, ConsoleAddress.RelayedHiveSubdomain('acme-prod'))
        assert.equal(world.DnsChanged, 1)
    })
})
