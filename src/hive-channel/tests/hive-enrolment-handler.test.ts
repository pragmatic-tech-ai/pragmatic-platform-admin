import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { HiveLevel as CustomerHiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import {
    AgentExchangeRefusal, ConsoleAddress, EnrolmentHandshake, EnvelopeSigner, HiveEnrolmentRequest, HiveLevel, InMemoryNonceLedger, MessageKind,
    HiveReport, Participant, ParticipantRole, SignedEnvelope, SigningKeyPair,
} from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeAgentChannel, FakeHiveAgent, FakePlatform } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { IngressTlsSource } from '../../tenant-plane/index.js'
import { HiveConsoleSpecs } from '../../hive-console-spec.js'
import { EnrolmentAgentKind } from '../../enrolment/enrolment-code-record.js'
import type { PlatformHiveRecord } from '../../platform-records.js'
import { HostWorld } from '../../hosts/tests/host-world.js'
import { HiveIdAllocator } from '../hive-id-allocator.js'
import { HiveChannelWorld, WorldRefusalError } from './hive-channel-world.js'

class EnrolmentCases
{
    public static readonly Version = '0.1.7'
    public static readonly ConsoleHost = 'console.acme.example'
    public static readonly OtherAddress = ConsoleAddress.RelayedHiveSubdomain('acme-other')
    public static readonly RelayedLabel = 'relay-abc'
    public static readonly OtherAdmin = 'https://login.example.test/realms/central\nsub-2'

    public static async CodeOf(work: Promise<unknown>): Promise<AgentExchangeRefusal>
    {
        try
        {
            await work
        }
        catch (error)
        {
            if (error instanceof WorldRefusalError)
            {
                return error.Code
            }
            throw error
        }
        throw new Error('expected a refusal')
    }

    /** A self-signed enrolment request from `key`, as a hive agent sends it. */
    public static Request(world: HiveChannelWorld, key: SigningKeyPair, code: string, tenant: string, level: string): string
    {
        const signer = EnvelopeSigner.SelfSigned(key, ParticipantRole.Hive, world.Clock)
        const json = HiveEnrolmentRequest.Create({ EnrolmentCode: code, Tenant: tenant, Level: HiveLevel.Enrolled, PublicKey: key.PublicKey, EngineVersion: EnrolmentCases.Version, ConsoleAddress: ConsoleAddress.OwnDomain(EnrolmentCases.ConsoleHost) }).ToJson()
        return signer.Sign(MessageKind.HiveEnrolmentRequest, Participant.Platform, { ToJson: () => ({ ...json, Level: level }) }).Encode()
    }
}

describe('HiveEnrolmentHandler', () =>
{
    it('enrolling a placed relayed Hosted hive sets hive.console with host = the relayed subdomain', async () =>
    {
        const world = await HostWorld.Create()
        const agent = await world.ReportingHost()
        const placement = await world.Request()
        await world.Scheduler.Tick()
        const code = (await agent.PullPlacements())[0]?.Body.EnrolmentCode as string
        const address = ConsoleAddress.RelayedHiveSubdomain(world.Placement(placement.id).label as string)
        const response = await new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey).Enrol(code, HostWorld.TenantA, HiveLevel.Hosted, address)
        const hive = world.Directory.GetHive(response.HiveId) as PlatformHiveRecord
        assert.ok(hive.console !== undefined)
        assert.equal(HiveConsoleSpecs.HostOf(hive.console, HostWorld.TenantA), address.HostName)
        assert.equal(hive.console.tls.source, IngressTlsSource.Development)
    })

    it('enrolling a relayed hive without a placement (the connected path) leaves hive.console undefined', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const response = await new FakeHiveAgent(world.Channel, world.Clock).Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.RelayedHiveSubdomain(EnrolmentCases.RelayedLabel))
        assert.equal((world.Directory.GetHive(response.HiveId) as PlatformHiveRecord).console, undefined)
    })

    it('a code that carries a label enrols only a relayed hive at exactly that host, refused before the code is spent', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const code = await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Enrolled, EnrolmentAgentKind.Hive, 'acme-prod')
        const agent = new FakeHiveAgent(world.Channel, world.Clock)
        for (const wrong of [ConsoleAddress.RelayedHiveSubdomain('acme-other'), ConsoleAddress.OwnDomain(EnrolmentCases.ConsoleHost), ConsoleAddress.RelayedHiveSubdomain('acme-prod-x')])
        {
            assert.equal(await EnrolmentCases.CodeOf(agent.Enrol(code, HiveChannelWorld.TenantA, HiveLevel.Enrolled, wrong)), AgentExchangeRefusal.Mismatch)
        }
        assert.equal(world.Codes.Redeemed, 0, 'the code was never redeemed')
        assert.equal((await world.Codes.Peek(code))?.redeemedAt, undefined, 'and is not spent')
        const response = await new FakeHiveAgent(world.Channel, world.Clock).Enrol(code, HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.RelayedHiveSubdomain('acme-prod'))
        assert.ok(world.Directory.GetHive(response.HiveId) !== undefined)
    })

    it('an expired or spent labelled code is refused as the invalid code it is, not a mismatch, wherever the hive says it is', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const other = ConsoleAddress.RelayedHiveSubdomain('acme-other')
        const expired = await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Enrolled, EnrolmentAgentKind.Hive, 'acme-prod')
        const spent = await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Enrolled, EnrolmentAgentKind.Hive, 'acme-used')
        await new FakeHiveAgent(world.Channel, world.Clock).Enrol(spent, HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.RelayedHiveSubdomain('acme-used'))
        world.Clock.Advance(31 * 60_000)
        const unknown = 'pe1-' + 'A'.repeat(26)
        for (const code of [expired, spent, unknown])
        {
            assert.equal(await EnrolmentCases.CodeOf(new FakeHiveAgent(world.Channel, world.Clock).Enrol(code, HiveChannelWorld.TenantA, HiveLevel.Enrolled, other)), AgentExchangeRefusal.InvalidCode)
        }
        assert.equal(await EnrolmentCases.CodeOf(new FakeHiveAgent(world.Channel, world.Clock).Enrol(unknown, HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.RelayedHiveSubdomain('login-hive'))), AgentExchangeRefusal.InvalidCode)
        // A live code at the wrong host is still a mismatch, before anything is spent.
        const live = await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Enrolled, EnrolmentAgentKind.Hive, 'acme-live')
        assert.equal(await EnrolmentCases.CodeOf(new FakeHiveAgent(world.Channel, world.Clock).Enrol(live, HiveChannelWorld.TenantA, HiveLevel.Enrolled, other)), AgentExchangeRefusal.Mismatch)
    })

    it('a Hosted placement whose label starts with a reserved word still enrols', async () =>
    {
        const world = await HostWorld.Create()
        const agent = await world.ReportingHost()
        await world.Directory.CreateTenant({ id: 'support-co', clientId: HostWorld.ClientId, displayName: 'Support Co' })
        const placement = await world.Request('support-co')
        await world.Scheduler.Tick()
        const label = world.Placement(placement.id).label as string
        assert.match(label, /^support-co-/)
        const code = (await agent.PullPlacements())[0]?.Body.EnrolmentCode as string
        const response = await new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey).Enrol(code, 'support-co', HiveLevel.Hosted, ConsoleAddress.RelayedHiveSubdomain(label))
        assert.ok(world.Directory.GetHive(response.HiveId) !== undefined)
    })

    it('a relayed hive whose label starts with a reserved word is refused, unless a placement owns the label', async () =>
    {
        const world = await HiveChannelWorld.Create()
        assert.equal(await EnrolmentCases.CodeOf(new FakeHiveAgent(world.Channel, world.Clock).Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.RelayedHiveSubdomain('login-hive'))), AgentExchangeRefusal.Mismatch)
        assert.equal(world.Codes.Redeemed, 0)
        const ok = await new FakeHiveAgent(world.Channel, world.Clock).Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.RelayedHiveSubdomain('loginhive'))
        assert.ok(ok.HiveId.length > 0)
    })

    it('enrolling a non-relayed (own-domain) hive leaves hive.console undefined', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const response = await new FakeHiveAgent(world.Channel, world.Clock).Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.OwnDomain(EnrolmentCases.ConsoleHost))
        assert.equal((world.Directory.GetHive(response.HiveId) as PlatformHiveRecord).console, undefined)
    })

    it('a valid request creates one hive record with the public half only and answers a response the FakeHiveAgent accepts', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        const response = await agent.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.OwnDomain(EnrolmentCases.ConsoleHost))
        assert.match(response.HiveId, HiveIdAllocator.Pattern)
        assert.equal(response.Tenant, HiveChannelWorld.TenantA)
        assert.equal(agent.Self.Id, response.HiveId)
        const hives = world.Directory.ListHives() as readonly PlatformHiveRecord[]
        assert.equal(hives.length, 1)
        const hive = hives[0] as PlatformHiveRecord
        assert.equal(hive.id, response.HiveId)
        assert.equal(hive.level, CustomerHiveLevel.Enrolled)
        assert.equal(hive.publicKey, agent.Key.PublicKey.ToJson())
        assert.equal(hive.keyId, agent.Key.KeyId)
        assert.equal(hive.engineVersion, FakeHiveAgent.DefaultVersion)
        assert.deepEqual(hive.consoleAddress, { Option: 'own-domain', Host: EnrolmentCases.ConsoleHost, IngressAddress: null })
        assert.equal(hive.enrolledBy, HiveChannelWorld.IssuedBy)
        assert.equal(hive.agentTokenRef, undefined)
        const stored = JSON.stringify(hive)
        assert.ok(!stored.includes('PRIVATE'), 'no private key material in the record')
    })

    it('Delegated enrols at Delegated', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = new FakeHiveAgent(world.Channel, world.Clock)
        const response = await agent.Enrol(await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Delegated), HiveChannelWorld.TenantA, HiveLevel.Delegated)
        assert.equal(response.Level, HiveLevel.Delegated)
        assert.equal((world.Directory.GetHive(response.HiveId) as PlatformHiveRecord).level, CustomerHiveLevel.Delegated)
    })

    it('a code for another tenant, level or agent kind is refused mismatch', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = new FakeHiveAgent(world.Channel, world.Clock)
        const otherTenant = await world.IssueCode(HiveChannelWorld.TenantB)
        assert.equal(await EnrolmentCases.CodeOf(agent.Enrol(otherTenant, HiveChannelWorld.TenantA, HiveLevel.Enrolled)), AgentExchangeRefusal.Mismatch)
        const otherLevel = await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Delegated)
        assert.equal(await EnrolmentCases.CodeOf(agent.Enrol(otherLevel, HiveChannelWorld.TenantA, HiveLevel.Enrolled)), AgentExchangeRefusal.Mismatch)
        const hostCode = await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Enrolled, EnrolmentAgentKind.Host)
        assert.equal(await EnrolmentCases.CodeOf(agent.Enrol(hostCode, HiveChannelWorld.TenantA, HiveLevel.Enrolled)), AgentExchangeRefusal.Mismatch)
        assert.equal(world.Directory.ListHives().length, 0)
    })

    it('a used or expired code is refused', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const code = await world.IssueCode()
        await new FakeHiveAgent(world.Channel, world.Clock).Enrol(code, HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        assert.equal(await EnrolmentCases.CodeOf(new FakeHiveAgent(world.Channel, world.Clock).Enrol(code, HiveChannelWorld.TenantA, HiveLevel.Enrolled, EnrolmentCases.OtherAddress)), AgentExchangeRefusal.InvalidCode)
        const expiring = await world.IssueCode()
        world.Clock.Advance(31 * 60 * 1000)
        assert.equal(await EnrolmentCases.CodeOf(new FakeHiveAgent(world.Channel, world.Clock).Enrol(expiring, HiveChannelWorld.TenantA, HiveLevel.Enrolled, EnrolmentCases.OtherAddress)), AgentExchangeRefusal.InvalidCode)
        assert.equal(await EnrolmentCases.CodeOf(new FakeHiveAgent(world.Channel, world.Clock).Enrol('pe1-AAAAAAAAAAAAAAAAAAAAAAAAAA', HiveChannelWorld.TenantA, HiveLevel.Enrolled, EnrolmentCases.OtherAddress)), AgentExchangeRefusal.InvalidCode)
        assert.equal(world.Directory.ListHives().length, 1)
    })

    it('a second enrolment with an already-registered key is refused key-registered', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = new FakeHiveAgent(world.Channel, world.Clock)
        const first = await agent.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        await world.Observations.RecordReport(first.HiveId, HiveReport.Create({ EngineVersion: EnrolmentCases.Version, Components: [], Environments: [], Intents: [] }))
        const again = await world.IssueCode()
        const redeemedBefore = world.Codes.Redeemed
        assert.equal(await EnrolmentCases.CodeOf(world.Channel.SendText(EnrolmentCases.Request(world, agent.Key, again, HiveChannelWorld.TenantA, HiveLevel.Enrolled))), AgentExchangeRefusal.KeyRegistered)
        assert.equal(world.Codes.Redeemed, redeemedBefore, 'the code is not touched')
        const otherTenant = await world.IssueCode(HiveChannelWorld.TenantB)
        assert.equal(await EnrolmentCases.CodeOf(world.Channel.SendText(EnrolmentCases.Request(world, agent.Key, otherTenant, HiveChannelWorld.TenantB, HiveLevel.Enrolled))), AgentExchangeRefusal.KeyRegistered)
        assert.equal(world.Directory.ListHives().length, 1)
    })

    it('an agent that restarted before keeping the answer gets the same hive for a new code, never a second record', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const key = SigningKeyPair.Generate()
        const lost = await world.Channel.SendText(EnrolmentCases.Request(world, key, await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled))
        assert.ok(lost !== null)
        const [first] = world.Directory.ListHives()
        const reply = await world.Channel.SendText(EnrolmentCases.Request(world, key, await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled))
        assert.ok(reply !== null)
        assert.equal(world.Directory.ListHives().length, 1)
        const verified = await new EnrolmentHandshake({ Clock: world.Clock, Nonces: new InMemoryNonceLedger(world.Clock), PinnedTrustRoot: world.TrustRoot.PublicKey })
            .AcceptHive(reply, SignedEnvelope.Decode(world.Channel.Sent.at(-1) as string))
        assert.equal(verified.Body.HiveId, first?.id)
        assert.equal(world.Codes.Redeemed, 2, 'the new code is used')
    })

    it('the recovery records the details of the repeated enrolment and admin on the same hive', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const key = SigningKeyPair.Generate()
        await world.Channel.SendText(EnrolmentCases.Request(world, key, await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled))
        const [first] = world.Directory.ListHives() as PlatformHiveRecord[]
        world.Clock.Advance(60_000)
        const code = (await world.Codes.Issuer.Issue({ ClientId: HiveChannelWorld.ClientId, TenantId: HiveChannelWorld.TenantA, Level: CustomerHiveLevel.Enrolled, AgentKind: EnrolmentAgentKind.Hive, IssuedBy: EnrolmentCases.OtherAdmin })).Code
        await world.Channel.SendText(EnrolmentCases.Request(world, key, code, HiveChannelWorld.TenantA, HiveLevel.Enrolled))
        const again = world.Directory.GetHive(first!.id) as PlatformHiveRecord
        assert.equal(again.enrolledBy, EnrolmentCases.OtherAdmin)
        assert.equal(again.publicKey, first!.publicKey)
        assert.equal(world.Directory.ListHives().length, 1)
    })

    it('a code for a tenant that no longer exists is refused before it is spent', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const code = await world.IssueCode(HiveChannelWorld.TenantB)
        await world.Directory.DeleteTenant(HiveChannelWorld.TenantB)
        assert.equal(await EnrolmentCases.CodeOf(new FakeHiveAgent(world.Channel, world.Clock).Enrol(code, HiveChannelWorld.TenantB, HiveLevel.Enrolled)), AgentExchangeRefusal.Mismatch)
        assert.equal(world.Codes.Redeemed, 0, 'the code is not touched')
        assert.equal(world.Directory.ListHives().length, 0)
    })

    it('two concurrent enrolments of one key record one hive', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const key = SigningKeyPair.Generate()
        const a = EnrolmentCases.Request(world, key, await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        const b = EnrolmentCases.Request(world, key, await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        await Promise.allSettled([world.Channel.SendText(a), world.Channel.SendText(b)])
        assert.equal(world.Directory.ListHives().length, 1)
    })

    it('Standalone is never enrolled', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const code = await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Standalone)
        assert.equal(await EnrolmentCases.CodeOf(world.Channel.SendText(EnrolmentCases.Request(world, SigningKeyPair.Generate(), code, HiveChannelWorld.TenantA, HiveLevel.Standalone))), AgentExchangeRefusal.Malformed)
        assert.equal(world.Codes.Redeemed, 0)
        assert.equal(world.Directory.ListHives().length, 0)
    })

    it('cross-check: the shared FakePlatform and this handler produce responses the same EnrolmentHandshake accepts', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const fake = new FakePlatform(world.Clock)
        for (const [channel, code, root] of [
            [world.Channel, await world.IssueCode(), world.TrustRoot.PublicKey],
            [new FakeAgentChannel(fake), fake.IssueHiveCode(HiveChannelWorld.TenantA, HiveLevel.Enrolled), fake.TrustRoot],
        ] as const)
        {
            const agent = new FakeHiveAgent(channel, world.Clock, root)
            const response = await agent.Enrol(code, HiveChannelWorld.TenantA, HiveLevel.Enrolled)
            assert.equal(response.Tenant, HiveChannelWorld.TenantA)
            assert.ok(agent.Enrolled)
        }
    })
})
