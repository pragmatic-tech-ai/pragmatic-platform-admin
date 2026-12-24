import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AgentExchangeRefusal, ConsoleAddress, HiveLevel, IdpTargetSecret, MessageKind, SealingKeyPair, TenantIdpTargetHandover } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { IdpTargetHandoverHandler, type IIdpTargetStore } from '../idp-target-handover-handler.js'
import { StoredIdpTarget } from '../../tenant-plane/stored-idp-target.js'
import type { IServingLabels } from '../../tenant-plane/tenant-idp-target-reader.js'
import { HiveChannelWorld, WorldRefusalError } from './hive-channel-world.js'

const expiresAt = new Date('2026-11-27T10:00:00.000Z')

/**
 * An in-memory IdP-target store that copies on both Put and Get, as the real sealed store does: Put seals (a copy) and
 * Get returns freshly decrypted bytes. The handler and the reader zero the buffers they are handed (the admin token and
 * CA are secret), so a store that returned its own retained buffer would be corrupted by that hygiene.
 */
class MapStore implements IIdpTargetStore
{
    public readonly values = new Map<string, Buffer>()
    public throwOnGet = false

    public Get(ref: string): Promise<Buffer | undefined>
    {
        if (this.throwOnGet)
        {
            return Promise.reject(new Error('unreadable'))
        }
        const bytes = this.values.get(ref)
        return Promise.resolve(bytes === undefined ? undefined : Buffer.from(bytes))
    }

    public Put(ref: string, value: Buffer): Promise<void>
    {
        this.values.set(ref, Buffer.from(value))
        return Promise.resolve()
    }

    public Stored(tenant: string): StoredIdpTarget | undefined
    {
        const bytes = this.values.get(TenantIdpTargetHandover.ReferenceFor(tenant))
        return bytes === undefined ? undefined : StoredIdpTarget.Parse(bytes)
    }
}

class Cases
{
    public static readonly Serving: IServingLabels = { LabelOfHive: () => 'acme-ab12' }
    public static readonly NotServing: IServingLabels = { LabelOfHive: () => undefined }

    public static async Enrolled(sealing: SealingKeyPair, store: IIdpTargetStore, labels: IServingLabels = Cases.Serving): Promise<{ World: HiveChannelWorld, Agent: FakeHiveAgent }>
    {
        const world = await HiveChannelWorld.Create()
        world.AddHandlers([new IdpTargetHandoverHandler(world.Directory, labels, store, sealing)])
        const agent = new FakeHiveAgent(world.Channel, world.Clock)
        await agent.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled, ConsoleAddress.OwnDomain('console.acme.example'))
        return { World: world, Agent: agent }
    }

    public static Send(agent: FakeHiveAgent, sealing: SealingKeyPair, tenant: string, rotation: number, token = 'admin-token', ca = 'ca-pem'): Promise<unknown>
    {
        const handover = TenantIdpTargetHandover.Create({ Hive: agent.Self, Tenant: tenant, Rotation: rotation, ExpiresAt: expiresAt, Secret: new IdpTargetSecret(token, ca), SealingKey: sealing.PublicKey })
        return agent.Send(MessageKind.TenantIdpTargetHandover, handover)
    }
}

describe('IdpTargetHandoverHandler', () =>
{
    it('opens the sealed target and stores it under idp-targets/<tenant>', async () =>
    {
        const sealing = SealingKeyPair.Generate()
        const store = new MapStore()
        const { Agent } = await Cases.Enrolled(sealing, store)
        await Cases.Send(Agent, sealing, HiveChannelWorld.TenantA, 5, 'the-token', 'the-ca')
        const stored = store.Stored(HiveChannelWorld.TenantA)
        assert.equal(stored?.Rotation, 5)
        assert.equal(stored?.AdminToken, 'the-token')
        assert.equal(stored?.Ca, 'the-ca')
    })

    it('refuses a handover when the hive is not the tenant\'s current serving hive', async () =>
    {
        const sealing = SealingKeyPair.Generate()
        const store = new MapStore()
        const { Agent } = await Cases.Enrolled(sealing, store, Cases.NotServing)
        await assert.rejects(Cases.Send(Agent, sealing, HiveChannelWorld.TenantA, 1), (e: unknown) => e instanceof WorldRefusalError && e.Code === AgentExchangeRefusal.Mismatch)
        assert.equal(store.values.size, 0)
    })

    it('refuses a handover for another tenant than the hive\'s', async () =>
    {
        const sealing = SealingKeyPair.Generate()
        const store = new MapStore()
        const { Agent } = await Cases.Enrolled(sealing, store)
        await assert.rejects(Cases.Send(Agent, sealing, HiveChannelWorld.TenantB, 1), (e: unknown) => e instanceof WorldRefusalError && e.Code === AgentExchangeRefusal.Mismatch)
    })

    it('refuses a replayed or older rotation and keeps the newer stored target', async () =>
    {
        const sealing = SealingKeyPair.Generate()
        const store = new MapStore()
        const { Agent } = await Cases.Enrolled(sealing, store)
        await Cases.Send(Agent, sealing, HiveChannelWorld.TenantA, 2, 'new-token', 'new-ca')
        await assert.rejects(Cases.Send(Agent, sealing, HiveChannelWorld.TenantA, 2), (e: unknown) => e instanceof WorldRefusalError && e.Code === AgentExchangeRefusal.Replayed)
        await assert.rejects(Cases.Send(Agent, sealing, HiveChannelWorld.TenantA, 1), (e: unknown) => e instanceof WorldRefusalError && e.Code === AgentExchangeRefusal.Replayed)
        assert.equal(store.Stored(HiveChannelWorld.TenantA)?.AdminToken, 'new-token')
    })

    it('stores a higher rotation over an older one', async () =>
    {
        const sealing = SealingKeyPair.Generate()
        const store = new MapStore()
        const { Agent } = await Cases.Enrolled(sealing, store)
        await Cases.Send(Agent, sealing, HiveChannelWorld.TenantA, 1, 'old', 'ca')
        await Cases.Send(Agent, sealing, HiveChannelWorld.TenantA, 2, 'newer', 'ca')
        assert.equal(store.Stored(HiveChannelWorld.TenantA)?.Rotation, 2)
        assert.equal(store.Stored(HiveChannelWorld.TenantA)?.AdminToken, 'newer')
    })

    it('refuses a handover sealed to another key (not the platform sealing key)', async () =>
    {
        const sealing = SealingKeyPair.Generate()
        const store = new MapStore()
        const { Agent } = await Cases.Enrolled(sealing, store)
        await assert.rejects(Cases.Send(Agent, SealingKeyPair.Generate(), HiveChannelWorld.TenantA, 1), (e: unknown) => e instanceof WorldRefusalError && e.Code === AgentExchangeRefusal.NotVerified)
        assert.equal(store.values.size, 0)
    })
})
