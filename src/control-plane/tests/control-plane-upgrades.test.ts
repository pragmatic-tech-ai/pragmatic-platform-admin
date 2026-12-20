import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { MemoryRecordMap } from '../../tenant-plane/index.js'
import { ControlPlaneIntentSigner } from '../control-plane-intent-signer.js'
import { RunningComponentVersions } from '../control-plane-component-sources.js'
import { ControlPlaneUpgrades, type IControlPlaneDigests } from '../control-plane-upgrades.js'
import { ControlPlaneIntentKind, ControlPlaneIntentStatus, ControlPlaneIntentStore, ControlPlaneUpgradeRefusal, ControlPlaneUpgradeRefusedError, type ControlPlaneUpgradeIntent } from '../control-plane-upgrade-intent.js'

/** A registry stub: answers a fixed digest per version, or throws to stand for an unreachable registry. */
class FakeDigests implements IControlPlaneDigests
{
    public constructor(private readonly byVersion: ReadonlyMap<string, string>, private readonly fail: boolean = false)
    {
    }

    public DigestFor(_component: string, version: string): Promise<string>
    {
        if (this.fail)
        {
            return Promise.reject(new Error('registry down'))
        }
        const digest = this.byVersion.get(version)
        return digest === undefined ? Promise.reject(new Error('no such version')) : Promise.resolve(digest)
    }
}

class Cases
{
    public static readonly Component = ControlPlaneUpgrades.PlatformAdminComponent
    public static readonly Running = '0.1.40'
    public static readonly TargetVersion = '0.1.41'
    public static readonly TargetDigest = 'sha256:' + 'a'.repeat(64)
    public static readonly KeyRef = 'platform-signing'
    public static readonly PublishedBy = 'operator:admin@control-plane.test'
    private static readonly Reason = 'roll admin to the signed 0.1.41 index'
    private static readonly KeyType = 'ed25519'
    private static readonly PemFormat = 'pem'

    public static async Build(options: { digests?: IControlPlaneDigests } = {}): Promise<{ Service: ControlPlaneUpgrades; Signer: ControlPlaneIntentSigner; Store: ControlPlaneIntentStore }>
    {
        const pair = generateKeyPairSync(Cases.KeyType, { publicKeyEncoding: { type: 'spki', format: Cases.PemFormat }, privateKeyEncoding: { type: 'pkcs8', format: Cases.PemFormat } })
        const signer = ControlPlaneIntentSigner.FromPrivatePem(pair.privateKey, Cases.KeyRef)
        const store = new ControlPlaneIntentStore(new MemoryRecordMap<ControlPlaneUpgradeIntent>())
        await store.Load()
        const digests = options.digests ?? new FakeDigests(new Map([[Cases.TargetVersion, Cases.TargetDigest]]))
        const service = new ControlPlaneUpgrades({
            Store: store,
            Signer: signer,
            Digests: digests,
            RunningVersions: new RunningComponentVersions(new Map([[Cases.Component, Cases.Running]])),
        })
        return { Service: service, Signer: signer, Store: store }
    }

    public static UpgradeBody(overrides: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { targetDigest: Cases.TargetDigest, targetVersion: Cases.TargetVersion, dumpBeforeRoll: true, reason: Cases.Reason, ...overrides }
    }

    public static RollbackBody(overrides: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { reason: 'back to the last good admin image', ...overrides }
    }

    public static async RefusalOf(work: () => Promise<unknown>): Promise<ControlPlaneUpgradeRefusal>
    {
        try
        {
            await work()
        }
        catch (err)
        {
            assert.ok(err instanceof ControlPlaneUpgradeRefusedError, `expected a refusal, got ${String(err)}`)
            return err.Code
        }
        throw new assert.AssertionError({ message: 'expected a refusal, but the call resolved' })
    }
}

describe('ControlPlaneUpgrades', () =>
{
    it('records a pending signed upgrade intent for a valid target', async () =>
    {
        const { Service, Store } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        assert.equal(intent.kind, ControlPlaneIntentKind.Upgrade)
        assert.equal(intent.component, Cases.Component)
        assert.equal(intent.targetDigest, Cases.TargetDigest)
        assert.equal(intent.targetVersion, Cases.TargetVersion)
        assert.equal(intent.status, ControlPlaneIntentStatus.Pending)
        assert.equal(intent.keyRef, Cases.KeyRef)
        assert.deepEqual(Store.List().map(r => r.id), [intent.id])
    })

    it('refuses a target not newer than the running version (no silent downgrade)', async () =>
    {
        const { Service } = await Cases.Build()
        const code = await Cases.RefusalOf(() => Service.Upgrade(Cases.Component, Cases.UpgradeBody({ targetVersion: Cases.Running }), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.NotNewer)
    })

    it('refuses an unknown component', async () =>
    {
        const { Service, Store } = await Cases.Build()
        const code = await Cases.RefusalOf(() => Service.Upgrade('platform-edge', Cases.UpgradeBody(), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.UnknownComponent)
        assert.equal(Store.List().length, 0)
    })

    it('refuses a digest that does not match the version on the registry', async () =>
    {
        const digests = new FakeDigests(new Map([[Cases.TargetVersion, 'sha256:' + 'b'.repeat(64)]]))
        const { Service } = await Cases.Build({ digests })
        const code = await Cases.RefusalOf(() => Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.DigestMismatch)
    })

    it('refuses when the registry cannot be reached', async () =>
    {
        const { Service } = await Cases.Build({ digests: new FakeDigests(new Map(), true) })
        const code = await Cases.RefusalOf(() => Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.RegistryUnavailable)
    })

    it('refuses a malformed digest', async () =>
    {
        const { Service } = await Cases.Build()
        const code = await Cases.RefusalOf(() => Service.Upgrade(Cases.Component, Cases.UpgradeBody({ targetDigest: 'not-a-digest' }), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.Malformed)
    })

    it('records a rollback intent with no target', async () =>
    {
        const { Service } = await Cases.Build()
        const intent = await Service.Rollback(Cases.Component, Cases.RollbackBody(), Cases.PublishedBy, null)
        assert.equal(intent.kind, ControlPlaneIntentKind.Rollback)
        assert.equal(intent.targetDigest, null)
        assert.equal(intent.targetVersion, null)
        assert.equal(intent.status, ControlPlaneIntentStatus.Pending)
    })

    it('signs the intent so its signature verifies under the platform key, and tampering fails', async () =>
    {
        const { Service, Signer } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        assert.equal(ControlPlaneIntentSigner.Verify(intent.signed, intent.signature, Signer.PublicKey()), true)
        const tampered = intent.signed.replace(Cases.TargetDigest, 'sha256:' + 'c'.repeat(64))
        assert.notEqual(tampered, intent.signed)
        assert.equal(ControlPlaneIntentSigner.Verify(tampered, intent.signature, Signer.PublicKey()), false)
    })

    it('carries the approval id into the signed core when redeemed under a gate', async () =>
    {
        const { Service } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, 'ap-abc123')
        assert.equal(intent.approvalId, 'ap-abc123')
        assert.ok(intent.signed.includes('ap-abc123'))
    })
})
