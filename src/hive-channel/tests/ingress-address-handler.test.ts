import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AgentExchangeRefusal, ConsoleAddress, HiveIngressAddress, HiveLevel, MessageKind } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import type { PlatformHiveRecord } from '../../platform-records.js'
import { IngressAddressHandler } from '../ingress-address-handler.js'
import { HiveChannelWorld, WorldRefusalError } from './hive-channel-world.js'

class IngressCases
{
    public static readonly Before = '198.51.100.9'
    public static readonly After = '203.0.113.7'

    public static Dns(): { Changed(): void, Calls: number }
    {
        const dns = { Calls: 0, Changed(): void { dns.Calls += 1 } }
        return dns
    }

    /** A world whose channel takes ingress-address reports, and a hive enrolled at `address`. */
    public static async Enrolled(address: ConsoleAddress, dns: { Changed(): void }): Promise<{ World: HiveChannelWorld, Agent: FakeHiveAgent }>
    {
        const world = await HiveChannelWorld.Create()
        world.AddHandlers([new IngressAddressHandler(world.Directory, dns)])
        const agent = new FakeHiveAgent(world.Channel, world.Clock)
        await agent.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, address)
        return { World: world, Agent: agent }
    }

    public static async Report(agent: FakeHiveAgent, address: string): Promise<void>
    {
        await agent.Send(MessageKind.HiveIngressAddress, HiveIngressAddress.Create(address))
    }
}

describe('IngressAddressHandler', () =>
{
    it('updates the address and nudges DNS for a hive-subdomain hive', async () =>
    {
        const dns = IngressCases.Dns()
        const { World, Agent } = await IngressCases.Enrolled(ConsoleAddress.HiveSubdomain('acme-direct', IngressCases.Before), dns)
        await IngressCases.Report(Agent, IngressCases.After)
        const hive = World.Directory.GetHive(Agent.Self.Id) as PlatformHiveRecord
        assert.equal(hive.consoleAddress?.IngressAddress, IngressCases.After)
        assert.equal(dns.Calls, 1)
    })

    it('does not nudge DNS for a repeat of the address it already holds', async () =>
    {
        const dns = IngressCases.Dns()
        const { World, Agent } = await IngressCases.Enrolled(ConsoleAddress.HiveSubdomain('acme-direct', IngressCases.Before), dns)
        await IngressCases.Report(Agent, IngressCases.Before)
        assert.equal(dns.Calls, 0)
        await IngressCases.Report(Agent, IngressCases.After)
        await IngressCases.Report(Agent, IngressCases.After)
        assert.equal((World.Directory.GetHive(Agent.Self.Id) as PlatformHiveRecord).consoleAddress?.IngressAddress, IngressCases.After)
        assert.equal(dns.Calls, 1)
    })

    it('ignores a report from a non-hive-subdomain hive', async () =>
    {
        const dns = IngressCases.Dns()
        const relayed = await IngressCases.Enrolled(ConsoleAddress.RelayedHiveSubdomain('acme-relayed'), dns)
        await IngressCases.Report(relayed.Agent, IngressCases.After)
        assert.equal((relayed.World.Directory.GetHive(relayed.Agent.Self.Id) as PlatformHiveRecord).consoleAddress?.IngressAddress, null)
        const own = await IngressCases.Enrolled(ConsoleAddress.OwnDomain('console.acme.example'), dns)
        await IngressCases.Report(own.Agent, IngressCases.After)
        assert.equal((own.World.Directory.GetHive(own.Agent.Self.Id) as PlatformHiveRecord).consoleAddress?.IngressAddress, null)
        assert.equal(dns.Calls, 0)
    })

    it('refuses a report from a left hive', async () =>
    {
        const dns = IngressCases.Dns()
        const { World, Agent } = await IngressCases.Enrolled(ConsoleAddress.HiveSubdomain('acme-direct', IngressCases.Before), dns)
        await World.Directory.MarkHiveLeft(Agent.Self.Id)
        await assert.rejects(IngressCases.Report(Agent, IngressCases.After), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.HiveGone)
        assert.equal(dns.Calls, 0)
    })
})
