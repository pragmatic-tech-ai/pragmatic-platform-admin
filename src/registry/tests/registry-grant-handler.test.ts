import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AgentExchangeRefusal, HiveLevel, MessageKind, RegistryGrant, RegistryGrantRequest, RegistryGrantToken } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { HiveChannelWorld, WorldRefusalError } from '../../hive-channel/tests/hive-channel-world.js'
import { RegistryGrantHandler } from '../registry-grant-handler.js'

class GrantCases
{
    public static async World(): Promise<{ World: HiveChannelWorld, Hive: FakeHiveAgent }>
    {
        const world = await HiveChannelWorld.Create()
        world.AddHandlers([new RegistryGrantHandler(world.Directory, world.Clock)])
        const hive = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await hive.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        return { World: world, Hive: hive }
    }

    public static async Ask(hive: FakeHiveAgent): Promise<RegistryGrant | null>
    {
        const reply = await hive.Send(MessageKind.RegistryGrantRequest, RegistryGrantRequest.Create())
        if (reply === null)
        {
            return null
        }
        return (await hive.Verifier().Verify(reply, MessageKind.RegistryGrant, RegistryGrant)).Body
    }
}

describe('RegistryGrantHandler', () =>
{
    it('answers a grant for the asking hive, signed by the trust root, valid for 24 hours', async () =>
    {
        const { World, Hive } = await GrantCases.World()
        const reply = await Hive.Send(MessageKind.RegistryGrantRequest, RegistryGrantRequest.Create())
        assert.ok(reply !== null)
        const grant = (await Hive.Verifier().Verify(reply, MessageKind.RegistryGrant, RegistryGrant)).Body
        assert.equal(grant.HiveId, Hive.Self.Id)
        assert.equal(grant.Registry, RegistryGrant.RegistryHost)
        assert.equal(grant.ExpiresAt.getTime() - grant.IssuedAt.getTime(), 24 * 3_600_000)
        const verified = await RegistryGrantToken.Of(reply).Verify(World.TrustRoot.PublicKey, World.Clock)
        assert.equal(verified.HiveId, Hive.Self.Id)
    })

    it('a revoked hive is refused and gets no new grant, and gets one again once restored', async () =>
    {
        const { World, Hive } = await GrantCases.World()
        assert.ok(await GrantCases.Ask(Hive) !== null)
        await World.Directory.SetRegistryRevoked(Hive.Self.Id, true)
        assert.equal(await GrantCases.Ask(Hive), null)
        await World.Directory.SetRegistryRevoked(Hive.Self.Id, false)
        assert.ok(await GrantCases.Ask(Hive) !== null)
    })

    it('a gone hive gets no grant', async () =>
    {
        const { World, Hive } = await GrantCases.World()
        await World.Directory.MarkHiveLeft(Hive.Self.Id)
        await assert.rejects(GrantCases.Ask(Hive), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.HiveGone)
    })
})
