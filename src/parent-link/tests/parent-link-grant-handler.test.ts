import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AgentExchangeRefusal, HiveLevel, MessageKind, ParentLinkGrant, ParentLinkRequest } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import type { ISealedSecrets } from '../../tenant-plane/index.js'
import { HiveChannelWorld, WorldRefusalError } from '../../hive-channel/tests/hive-channel-world.js'
import { PlatformParentLinks } from '../parent-links.js'
import { ParentLinkGrantHandler } from '../parent-link-grant-handler.js'

class FakeCredentials implements ISealedSecrets
{
    public readonly entries = new Map<string, Buffer>()
    public async Get(ref: string): Promise<Buffer | undefined> { return this.entries.get(ref) }
    public async Put(ref: string, value: Buffer): Promise<void> { this.entries.set(ref, value) }
    public async Delete(ref: string): Promise<void> { this.entries.delete(ref) }
}

const SecretRef = 'broker-clients/acme'
const Secret = 'the-broker-secret'
const Issuer = 'https://parent.test/realms/central'

class LinkCases
{
    /** A world whose TenantA has a complete parent link, with the handler wired over the real lookup. */
    public static async Linked(): Promise<{ World: HiveChannelWorld; Hive: FakeHiveAgent }>
    {
        const world = await HiveChannelWorld.Create()
        const credentials = new FakeCredentials()
        credentials.entries.set(SecretRef, Buffer.from(Secret, 'utf8'))
        await world.Directory.SetTenantParentLink(HiveChannelWorld.TenantA, {
            parentIssuer: Issuer, brokerClientId: 'broker-acme', brokerSecretRef: SecretRef, operatorGroups: ['/operators']
        })
        return LinkCases.With(world, new PlatformParentLinks(world.Directory, credentials))
    }

    /** A world whose TenantA has NO parent link (local-only). */
    public static async Unlinked(): Promise<{ World: HiveChannelWorld; Hive: FakeHiveAgent }>
    {
        const world = await HiveChannelWorld.Create()
        return LinkCases.With(world, new PlatformParentLinks(world.Directory, new FakeCredentials()))
    }

    public static async With(world: HiveChannelWorld, links: PlatformParentLinks): Promise<{ World: HiveChannelWorld; Hive: FakeHiveAgent }>
    {
        world.AddHandlers([new ParentLinkGrantHandler(world.Directory, links, world.Clock)])
        const hive = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await hive.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        return { World: world, Hive: hive }
    }

    public static async Ask(hive: FakeHiveAgent): Promise<ParentLinkGrant | null>
    {
        const reply = await hive.Send(MessageKind.ParentLinkRequest, ParentLinkRequest.Create())
        return reply === null ? null : (await hive.Verifier().Verify(reply, MessageKind.ParentLinkGrant, ParentLinkGrant)).Body
    }
}

describe('ParentLinkGrantHandler', () =>
{
    it('answers a grant carrying the tenant link, signed by the trust root, naming the asking hive, valid for 24 hours', async () =>
    {
        const { Hive } = await LinkCases.Linked()
        const grant = await LinkCases.Ask(Hive)
        assert.ok(grant !== null)
        assert.equal(grant.HiveId, Hive.Self.Id)
        assert.equal(grant.Issuer, Issuer)
        assert.equal(grant.ClientId, 'broker-acme')
        assert.equal(grant.ClientSecret, Secret)
        assert.deepEqual([...grant.Groups], ['/operators'])
        assert.equal(grant.GroupsClaim, null)
        assert.equal(grant.ExpiresAt.getTime() - grant.IssuedAt.getTime(), 24 * 3_600_000)
    })

    it('acknowledges without a grant when the tenant has no parent link (local-only)', async () =>
    {
        const { Hive } = await LinkCases.Unlinked()
        assert.equal(await LinkCases.Ask(Hive), null)
    })

    it('answers again once a link is provisioned later (the hive keeps asking)', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const credentials = new FakeCredentials()
        const { Hive } = await LinkCases.With(world, new PlatformParentLinks(world.Directory, credentials))
        assert.equal(await LinkCases.Ask(Hive), null)
        credentials.entries.set(SecretRef, Buffer.from(Secret, 'utf8'))
        await world.Directory.SetTenantParentLink(HiveChannelWorld.TenantA, {
            parentIssuer: Issuer, brokerClientId: 'broker-acme', brokerSecretRef: SecretRef, operatorGroups: ['/operators']
        })
        assert.ok(await LinkCases.Ask(Hive) !== null)
    })

    it('a gone hive gets no grant', async () =>
    {
        const { World, Hive } = await LinkCases.Linked()
        await World.Directory.MarkHiveLeft(Hive.Self.Id)
        await assert.rejects(LinkCases.Ask(Hive), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.HiveGone)
    })
})
