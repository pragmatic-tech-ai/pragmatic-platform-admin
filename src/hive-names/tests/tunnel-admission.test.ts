import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
    AgentExchangeRefusal, ConsoleAddress, EnvelopeSigner, EnvelopeVerifier, HiveLevel, MessageKind, Participant, SigningKeyPair, TunnelHello,
    type SignedEnvelope,
} from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { HiveLevel as CustomerHiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { AgentExchangeRefusedError } from '../../hive-channel/platform-agent-exchange.js'
import { HiveChannelWorld } from '../../hive-channel/tests/hive-channel-world.js'
import { PlatformKeyDirectory } from '../../hive-channel/platform-key-directory.js'
import { HiveNameBook } from '../hive-names.js'
import { TunnelAdmission } from '../tunnel-admission.js'

class AdmissionCases
{
    public static readonly HostId = 'hsaaaaaaaaaa'

    public static Refused(code: AgentExchangeRefusal): (error: unknown) => boolean
    {
        return (error: unknown) => AgentExchangeRefusedError.CodeOf(error) === code
    }

    public static Hello(world: HiveChannelWorld, key: SigningKeyPair, issuer: Participant, names: readonly string[]): SignedEnvelope
    {
        return new EnvelopeSigner(key, issuer, world.Clock).Sign(MessageKind.TunnelHello, Participant.Platform, TunnelHello.Create(names, '0.1.0'))
    }

    public static async Hive(world: HiveChannelWorld, address: ConsoleAddress, level: HiveLevel = HiveLevel.Enrolled): Promise<FakeHiveAgent>
    {
        const agent = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await agent.Enrol(await world.IssueCode(HiveChannelWorld.TenantA, level as unknown as CustomerHiveLevel), HiveChannelWorld.TenantA, level, address)
        return agent
    }

    /** An admission whose verifier also knows one host key (the world's own directory only resolves hives). */
    public static WithHost(world: HiveChannelWorld, hostKey: SigningKeyPair): TunnelAdmission
    {
        const hosts = { Get: (id: string) => (id === AdmissionCases.HostId ? { publicKey: hostKey.PublicKey.ToJson() } : undefined) }
        const verifier = new EnvelopeVerifier({ Self: Participant.Platform, Keys: new PlatformKeyDirectory(world.Directory, hosts), Nonces: world.Nonces, Clock: world.Clock })
        return new TunnelAdmission(verifier, new HiveNameBook(world.Directory, world.Placements))
    }
}

describe('TunnelAdmission', () =>
{
    it('a hive is admitted for its own two names only', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const admission = new TunnelAdmission(world.Exchange, world.Names)
        const hive = await AdmissionCases.Hive(world, ConsoleAddress.RelayedHiveSubdomain('acme-prod'))
        const both = ['acme-prod.hives.pragmatic-tech.ai', 'acme-prod-idp.hives.pragmatic-tech.ai']
        assert.deepEqual(await admission.Admit(AdmissionCases.Hello(world, hive.Key, hive.Self, both)), both)
        assert.deepEqual(await admission.Admit(AdmissionCases.Hello(world, hive.Key, hive.Self, [both[0] as string])), [both[0]])
    })

    it('a hello for a foreign name is refused whole', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const admission = new TunnelAdmission(world.Exchange, world.Names)
        const victim = await AdmissionCases.Hive(world, ConsoleAddress.RelayedHiveSubdomain('acme-victim'))
        const thief = await AdmissionCases.Hive(world, ConsoleAddress.RelayedHiveSubdomain('acme-thief'))
        assert.ok(victim.Self.Id !== thief.Self.Id)
        await assert.rejects(admission.Admit(AdmissionCases.Hello(world, thief.Key, thief.Self, ['acme-victim.hives.pragmatic-tech.ai'])), AdmissionCases.Refused(AgentExchangeRefusal.Mismatch))
        await assert.rejects(admission.Admit(AdmissionCases.Hello(world, thief.Key, thief.Self, ['acme-thief.hives.pragmatic-tech.ai', 'acme-victim-idp.hives.pragmatic-tech.ai'])), AdmissionCases.Refused(AgentExchangeRefusal.Mismatch))
        await assert.rejects(admission.Admit(AdmissionCases.Hello(world, thief.Key, thief.Self, ['unknown.hives.pragmatic-tech.ai'])), AdmissionCases.Refused(AgentExchangeRefusal.Mismatch))
    })

    it('a hive that is not relayed, is Hosted, has left, or whose key is not the registered one gets nothing', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const admission = new TunnelAdmission(world.Exchange, world.Names)
        const direct = await AdmissionCases.Hive(world, ConsoleAddress.HiveSubdomain('acme-direct', '203.0.113.9'))
        await assert.rejects(admission.Admit(AdmissionCases.Hello(world, direct.Key, direct.Self, ['acme-direct.hives.pragmatic-tech.ai'])), AdmissionCases.Refused(AgentExchangeRefusal.Mismatch))
        const hosted = await AdmissionCases.Hive(world, ConsoleAddress.RelayedHiveSubdomain('acme-hosted'), HiveLevel.Hosted)
        await assert.rejects(admission.Admit(AdmissionCases.Hello(world, hosted.Key, hosted.Self, ['acme-hosted.hives.pragmatic-tech.ai'])), AdmissionCases.Refused(AgentExchangeRefusal.Mismatch))
        const relayed = await AdmissionCases.Hive(world, ConsoleAddress.RelayedHiveSubdomain('acme-relayed'))
        await assert.rejects(admission.Admit(AdmissionCases.Hello(world, SigningKeyPair.Generate(), relayed.Self, ['acme-relayed.hives.pragmatic-tech.ai'])), AdmissionCases.Refused(AgentExchangeRefusal.NotVerified))
        await world.Directory.MarkHiveLeft(relayed.Self.Id)
        await assert.rejects(admission.Admit(AdmissionCases.Hello(world, relayed.Key, relayed.Self, ['acme-relayed.hives.pragmatic-tech.ai'])), AdmissionCases.Refused(AgentExchangeRefusal.Mismatch))
    })

    it('a replayed hello is refused', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const admission = new TunnelAdmission(world.Exchange, world.Names)
        const hive = await AdmissionCases.Hive(world, ConsoleAddress.RelayedHiveSubdomain('acme-prod'))
        const hello = AdmissionCases.Hello(world, hive.Key, hive.Self, ['acme-prod.hives.pragmatic-tech.ai'])
        await admission.Admit(hello)
        await assert.rejects(admission.Admit(hello), AdmissionCases.Refused(AgentExchangeRefusal.Replayed))
    })

    it('a host is admitted for the names of the hives placed on it, and no others', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const hostKey = SigningKeyPair.Generate()
        const host = Participant.Host(AdmissionCases.HostId)
        const admission = AdmissionCases.WithHost(world, hostKey)
        const placement = await world.Placements.Request(HiveChannelWorld.ClientId, HiveChannelWorld.TenantA, HiveChannelWorld.IssuedBy)
        await world.Placements.Schedule(placement.id, { HostId: AdmissionCases.HostId, Label: 'acme-x7k2', HiveHostName: 'acme-x7k2.hives.pragmatic-tech.ai', EngineVersion: '0.1.0', ChartDigest: 'sha256:' + 'a'.repeat(64) })
        const other = await world.Placements.Request(HiveChannelWorld.ClientId, HiveChannelWorld.TenantA, HiveChannelWorld.IssuedBy)
        await world.Placements.Schedule(other.id, { HostId: 'hsbbbbbbbbbb', Label: 'acme-zzzz', HiveHostName: 'acme-zzzz.hives.pragmatic-tech.ai', EngineVersion: '0.1.0', ChartDigest: 'sha256:' + 'a'.repeat(64) })
        const mine = ['acme-x7k2.hives.pragmatic-tech.ai', 'acme-x7k2-idp.hives.pragmatic-tech.ai']
        assert.deepEqual(await admission.Admit(AdmissionCases.Hello(world, hostKey, host, mine)), mine)
        await assert.rejects(admission.Admit(AdmissionCases.Hello(world, hostKey, host, ['acme-zzzz.hives.pragmatic-tech.ai'])), AdmissionCases.Refused(AgentExchangeRefusal.Mismatch))
        const hive = await AdmissionCases.Hive(world, ConsoleAddress.RelayedHiveSubdomain('acme-prod'))
        await assert.rejects(admission.Admit(AdmissionCases.Hello(world, hostKey, host, ['acme-prod.hives.pragmatic-tech.ai'])), AdmissionCases.Refused(AgentExchangeRefusal.Mismatch))
        assert.ok(hive.Self.Id.length > 0)
    })
})
