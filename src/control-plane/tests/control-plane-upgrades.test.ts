import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { ControlPlaneUpgrade, EnvelopeVerifier, InMemoryNonceLedger, KeyDirectory, MessageKind, Participant, ProtocolVerificationError, SignedEnvelope, SystemProtocolClock, VerificationFailure, type IProtocolClock, type SignedEnvelopeJson, type SigningPublicKey } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { MemoryRecordMap } from '../../tenant-plane/index.js'
import { ControlPlaneIntentSigner, ControlPlaneSigners } from '../control-plane-intent-signer.js'
import { RunningComponentVersions } from '../control-plane-component-sources.js'
import { ControlPlaneUpgrades, type IControlPlaneDigests } from '../control-plane-upgrades.js'
import { ControlPlaneIntentStatus, ControlPlaneIntentStore, ControlPlaneUpgradeRefusal, ControlPlaneUpgradeRefusedError, type ControlPlaneUpgradeIntent } from '../control-plane-upgrade-intent.js'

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
    public static readonly HostId = 'frontdoor-host'
    public static readonly HiveHostId = 'hive-laptop'
    public static readonly HostAgentVersion = '0.1.12'
    public static readonly HostAgentDigest = 'sha256:' + '7'.repeat(64)
    public static readonly PublishedBy = 'operator:admin@control-plane.test'
    private static readonly Reason = 'roll admin to the signed 0.1.41 index'
    private static readonly KeyType = 'ed25519'
    private static readonly PemFormat = 'pem'

    public static async Build(options: { digests?: IControlPlaneDigests; map?: MemoryRecordMap<ControlPlaneUpgradeIntent> } = {}): Promise<{ Service: ControlPlaneUpgrades; Signer: ControlPlaneIntentSigner; Store: ControlPlaneIntentStore; Clock: IProtocolClock; Map: MemoryRecordMap<ControlPlaneUpgradeIntent> }>
    {
        const pair = generateKeyPairSync(Cases.KeyType, { publicKeyEncoding: { type: 'spki', format: Cases.PemFormat }, privateKeyEncoding: { type: 'pkcs8', format: Cases.PemFormat } })
        const clock = new SystemProtocolClock()
        const signer = ControlPlaneIntentSigner.FromPrivatePem(pair.privateKey, Cases.HostId, clock)
        // The backing record map stands in for the admin's durable Postgres table; when a test reuses it across two
        // stores it simulates an admin restart over the same persisted rows.
        const map = options.map ?? new MemoryRecordMap<ControlPlaneUpgradeIntent>()
        const store = new ControlPlaneIntentStore(map)
        await store.Load()
        const digests = options.digests ?? new FakeDigests(new Map([[Cases.TargetVersion, Cases.TargetDigest]]))
        const service = new ControlPlaneUpgrades({
            Store: store,
            Signers: new ControlPlaneSigners(signer),
            Digests: digests,
            RunningVersions: new RunningComponentVersions(new Map([[Cases.Component, Cases.Running]])),
        })
        return { Service: service, Signer: signer, Store: store, Clock: clock, Map: map }
    }

    /** A service that manages the hive `host-agent` (a remote component), with its hive audience configured or not, so a
     *  test can exercise the quiet-failure guard. One key underlies both signers; only the audience host id differs. */
    public static async HostAgentBuild(configured: boolean): Promise<{ Service: ControlPlaneUpgrades; TrustRoot: SigningPublicKey; Clock: IProtocolClock }>
    {
        const pair = generateKeyPairSync(Cases.KeyType, { publicKeyEncoding: { type: 'spki', format: Cases.PemFormat }, privateKeyEncoding: { type: 'pkcs8', format: Cases.PemFormat } })
        const clock = new SystemProtocolClock()
        const frontdoor = ControlPlaneIntentSigner.FromPrivatePem(pair.privateKey, Cases.HostId, clock)
        const overrides = new Map<string, ControlPlaneIntentSigner>()
        if (configured)
        {
            overrides.set(ControlPlaneUpgrades.HostAgentComponent, ControlPlaneIntentSigner.FromPrivatePem(pair.privateKey, Cases.HiveHostId, clock))
        }
        const store = new ControlPlaneIntentStore(new MemoryRecordMap<ControlPlaneUpgradeIntent>())
        await store.Load()
        const service = new ControlPlaneUpgrades({
            Store: store,
            Signers: new ControlPlaneSigners(frontdoor, overrides, new Set([ControlPlaneUpgrades.HostAgentComponent])),
            Digests: new FakeDigests(new Map([[Cases.HostAgentVersion, Cases.HostAgentDigest]])),
            RunningVersions: new RunningComponentVersions(new Map()),
        })
        return { Service: service, TrustRoot: frontdoor.PublicKey, Clock: clock }
    }

    public static HostAgentBody(): Record<string, unknown>
    {
        return { targetDigest: Cases.HostAgentDigest, targetVersion: Cases.HostAgentVersion, reason: 'roll the hive host agent' }
    }

    public static UpgradeBody(overrides: Record<string, unknown> = {}): Record<string, unknown>
    {
        return { targetDigest: Cases.TargetDigest, targetVersion: Cases.TargetVersion, dumpBeforeRoll: true, reason: Cases.Reason, ...overrides }
    }

    /** A host executor's verifier for `hostId`, trusting the platform under `trustRoot` and keyed on the same clock. */
    public static Verifier(trustRoot: SigningPublicKey, clock: IProtocolClock, hostId: string = Cases.HostId): EnvelopeVerifier
    {
        return new EnvelopeVerifier({
            Self: Participant.Host(hostId),
            Keys: new KeyDirectory().Add(Participant.Platform, trustRoot),
            Nonces: new InMemoryNonceLedger(clock),
            Clock: clock,
        })
    }

    /** A fresh independent signer (a foreign trust root), to stand for an order signed under the wrong key. */
    public static Signer(clock: IProtocolClock): ControlPlaneIntentSigner
    {
        const pair = generateKeyPairSync(Cases.KeyType, { publicKeyEncoding: { type: 'spki', format: Cases.PemFormat }, privateKeyEncoding: { type: 'pkcs8', format: Cases.PemFormat } })
        return ControlPlaneIntentSigner.FromPrivatePem(pair.privateKey, Cases.HostId, clock)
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
        assert.equal(intent.component, Cases.Component)
        assert.equal(intent.targetDigest, Cases.TargetDigest)
        assert.equal(intent.targetVersion, Cases.TargetVersion)
        assert.equal(intent.status, ControlPlaneIntentStatus.Pending)
        // The running digest is an executor-reported slot, empty until one is enrolled.
        assert.equal(intent.runningDigest, null)
        assert.ok(intent.digest.startsWith('sha256:'))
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
        const code = await Cases.RefusalOf(() => Service.Upgrade('unmanaged-component', Cases.UpgradeBody(), Cases.PublishedBy, null))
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

    it('signs the upgrade as a ControlPlaneUpgrade envelope that verifies on the host executor', async () =>
    {
        const { Service, Signer, Clock } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        const verified = await Cases.Verifier(Signer.PublicKey, Clock).Verify(SignedEnvelope.Parse(intent.envelope), MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade)
        assert.equal(verified.Body.Component, Cases.Component)
        assert.equal(verified.Body.TargetDigest, Cases.TargetDigest)
        assert.equal(verified.Body.TargetVersion, Cases.TargetVersion)
        assert.equal(verified.Body.DumpBeforeRoll, true)
    })

    it('rejects a tampered body, an order signed under the wrong key, and one addressed to another host', async () =>
    {
        const { Service, Signer, Clock } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)

        // Tamper: edit the signed digest in the stored envelope; the signature no longer covers the body.
        const tampered = JSON.parse(JSON.stringify(intent.envelope)) as SignedEnvelopeJson
        tampered.Body = { ...(tampered.Body as Record<string, unknown>), TargetDigest: 'sha256:' + 'c'.repeat(64) }
        await assert.rejects(
            Cases.Verifier(Signer.PublicKey, Clock).Verify(SignedEnvelope.Parse(tampered), MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade),
            (err: unknown) => err instanceof ProtocolVerificationError && err.Failure === VerificationFailure.BadSignature)

        // Verified under a foreign trust root: the key id does not match the one the host trusts.
        await assert.rejects(
            Cases.Verifier(Cases.Signer(Clock).PublicKey, Clock).Verify(SignedEnvelope.Parse(intent.envelope), MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade),
            ProtocolVerificationError)

        // An order for this host is refused by a verifier receiving for another host (the audience binds it).
        await assert.rejects(
            Cases.Verifier(Signer.PublicKey, Clock, 'other-host').Verify(SignedEnvelope.Parse(intent.envelope), MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade),
            (err: unknown) => err instanceof ProtocolVerificationError && err.Failure === VerificationFailure.WrongAudience)
    })

    it('records the redeeming approval id as metadata when gated', async () =>
    {
        const { Service } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, 'ap-abc123')
        assert.equal(intent.approvalId, 'ap-abc123')
    })
})

describe('ControlPlaneUpgrades reports', () =>
{
    it('applies a host executor report: the status and the running digest it reported', async () =>
    {
        const { Service, Store } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        const previous = 'sha256:' + 'd'.repeat(64)
        const reported = await Service.Report(intent.id, ControlPlaneIntentStatus.Done, previous)
        assert.equal(reported.status, ControlPlaneIntentStatus.Done)
        assert.equal(reported.runningDigest, previous)
        assert.equal(Store.Get(intent.id)?.runningDigest, previous)
    })

    it('keeps the recorded running digest when a report omits it', async () =>
    {
        const { Service } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        const previous = 'sha256:' + 'd'.repeat(64)
        await Service.Report(intent.id, ControlPlaneIntentStatus.Dumping, previous)
        const second = await Service.Report(intent.id, ControlPlaneIntentStatus.Swapping)
        assert.equal(second.runningDigest, previous)
    })

    it('records the failure reason a terminal failure reports and surfaces it in the component status', async () =>
    {
        const { Service, Store } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        const previous = 'sha256:' + 'd'.repeat(64)
        const why = 'image swap or restart failed: swap:platform-admin exited 125'
        const reported = await Service.Report(intent.id, ControlPlaneIntentStatus.Failed, previous, why)
        assert.equal(reported.failureReason, why)
        assert.equal(Store.Get(intent.id)?.failureReason, why)
        const status = Service.ComponentStatuses().find(s => s.component === Cases.Component)
        assert.equal(status?.latest?.failureReason, why)
    })

    it('leaves the failure reason null on a report that carries none', async () =>
    {
        const { Service } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        const reported = await Service.Report(intent.id, ControlPlaneIntentStatus.Done, 'sha256:' + 'd'.repeat(64))
        assert.equal(reported.failureReason, null)
    })

    it('refuses a report for an unknown intent', async () =>
    {
        const { Service } = await Cases.Build()
        const code = await Cases.RefusalOf(() => Service.Report('cpu-nope', ControlPlaneIntentStatus.Done))
        assert.equal(code, ControlPlaneUpgradeRefusal.UnknownIntent)
    })
})

describe('ControlPlaneUpgrades rollback', () =>
{
    const PreviousVersion = '0.1.39'
    const PreviousDigest = 'sha256:' + 'e'.repeat(64)

    const rollbackCase = async (): Promise<{ Service: ControlPlaneUpgrades; Store: ControlPlaneIntentStore }> =>
    {
        // The registry knows both the forward target and the earlier image a rollback returns to.
        const digests = new FakeDigests(new Map([[Cases.TargetVersion, Cases.TargetDigest], [PreviousVersion, PreviousDigest]]))
        const { Service, Store } = await Cases.Build({ digests })
        // The component ran PreviousDigest before its last upgrade — recorded by the executor's report.
        const forward = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        await Service.Report(forward.id, ControlPlaneIntentStatus.Done, PreviousDigest)
        return { Service, Store }
    }

    const rollbackBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> =>
    {
        return { targetDigest: PreviousDigest, targetVersion: PreviousVersion, reason: 'roll admin back to the previous image', ...overrides }
    }

    it('records a rollback to a recorded previous digest even though it is not newer than the running version', async () =>
    {
        const { Service, Store } = await rollbackCase()
        const intent = await Service.Rollback(Cases.Component, rollbackBody(), Cases.PublishedBy, null)
        assert.equal(intent.targetDigest, PreviousDigest)
        assert.equal(intent.targetVersion, PreviousVersion)
        assert.equal(intent.status, ControlPlaneIntentStatus.Pending)
        assert.equal(Store.Get(intent.id)?.id, intent.id)
    })

    it('refuses a rollback to a digest the component is not recorded to have run', async () =>
    {
        // The registry resolves the target, but no executor report recorded the component running it: the recorded-previous
        // guard is checked before the registry, so the refusal is NotPreviouslyRun.
        const digests = new FakeDigests(new Map([[PreviousVersion, PreviousDigest], [Cases.TargetVersion, Cases.TargetDigest]]))
        const { Service } = await Cases.Build({ digests })
        const code = await Cases.RefusalOf(() => Service.Rollback(Cases.Component, rollbackBody(), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.NotPreviouslyRun)
    })

    it('still refuses a rollback whose digest does not match the version on the registry', async () =>
    {
        const { Service } = await rollbackCase()
        const code = await Cases.RefusalOf(() => Service.Rollback(Cases.Component, rollbackBody({ targetVersion: Cases.TargetVersion }), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.DigestMismatch)
    })

    it('refuses a rollback for an unknown component', async () =>
    {
        const { Service } = await rollbackCase()
        const code = await Cases.RefusalOf(() => Service.Rollback('unmanaged-component', rollbackBody(), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.UnknownComponent)
    })
})

describe('ControlPlaneUpgrades pending orders', () =>
{
    it('hands out a fresh upgrade as a pending order with its id, component and signed envelope', async () =>
    {
        const { Service } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        const pending = Service.PendingOrders([Cases.Component])
        assert.equal(pending.length, 1)
        assert.deepEqual({ id: pending[0]!.id, component: pending[0]!.component }, { id: intent.id, component: Cases.Component })
        assert.deepEqual(pending[0]!.envelope, intent.envelope)
    })

    it('drops an order once it is reported to a retiring status, but keeps an in-flight one', async () =>
    {
        const { Service } = await Cases.Build()
        const intent = await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        await Service.Report(intent.id, ControlPlaneIntentStatus.Dumping, 'sha256:' + 'c'.repeat(64))
        assert.equal(Service.PendingOrders([Cases.Component]).length, 1)
        await Service.Report(intent.id, ControlPlaneIntentStatus.Done, 'sha256:' + 'c'.repeat(64))
        assert.equal(Service.PendingOrders([Cases.Component]).length, 0)
    })

    it('returns nothing for a component the action does not manage', async () =>
    {
        const { Service } = await Cases.Build()
        await Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        assert.deepEqual(Service.PendingOrders(['unmanaged-component']), [])
    })
})

describe('ControlPlaneUpgrades edge and ledger (no embedded running version)', () =>
{
    const Edge = ControlPlaneUpgrades.PlatformEdgeComponent
    const Ledger = ControlPlaneUpgrades.LedgerComponent
    const EdgeVersion = '0.3.0'
    const EdgeDigest = 'sha256:' + 'f'.repeat(64)
    const EdgeNextVersion = '0.3.1'
    const EdgeNextDigest = 'sha256:' + '8'.repeat(64)
    const LedgerVersion = '0.5.0'
    const LedgerDigest = 'sha256:' + '9'.repeat(64)
    const Reported = 'sha256:' + '1'.repeat(64)

    // Only platform-admin has an embedded running version (Cases.Build's version map); edge and ledger are managed but
    // version-less, so the registry resolves their targets and the running-digest guard stands in for the version order.
    const build = async (): Promise<ControlPlaneUpgrades> =>
    {
        const digests = new FakeDigests(new Map([[EdgeVersion, EdgeDigest], [EdgeNextVersion, EdgeNextDigest], [LedgerVersion, LedgerDigest]]))
        return (await Cases.Build({ digests })).Service
    }

    const body = (version: string, digest: string): Record<string, unknown> =>
        ({ targetDigest: digest, targetVersion: version, reason: 'roll to the signed index' })

    it('records a first platform-edge upgrade with no pre-roll dump (stateless default)', async () =>
    {
        const intent = await (await build()).Upgrade(Edge, body(EdgeVersion, EdgeDigest), Cases.PublishedBy, null)
        assert.equal(intent.component, Edge)
        assert.equal(intent.dumpBeforeRoll, false)
        assert.equal(intent.status, ControlPlaneIntentStatus.Pending)
    })

    it('records a first ledger upgrade with a pre-roll dump (stateful default)', async () =>
    {
        const intent = await (await build()).Upgrade(Ledger, body(LedgerVersion, LedgerDigest), Cases.PublishedBy, null)
        assert.equal(intent.component, Ledger)
        assert.equal(intent.dumpBeforeRoll, true)
    })

    it('refuses an upgrade to the digest the component is already recorded to run (no silent re-apply)', async () =>
    {
        const service = await build()
        const first = await service.Upgrade(Edge, body(EdgeVersion, EdgeDigest), Cases.PublishedBy, null)
        // The executor reports the roll Done: platform-edge is now running EdgeDigest (its latest intent's target).
        await service.Report(first.id, ControlPlaneIntentStatus.Done, Reported)
        const code = await Cases.RefusalOf(() => service.Upgrade(Edge, body(EdgeVersion, EdgeDigest), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.NotNewer)
    })

    it('allows a forward upgrade to a different digest once the component has been rolled', async () =>
    {
        const service = await build()
        const first = await service.Upgrade(Edge, body(EdgeVersion, EdgeDigest), Cases.PublishedBy, null)
        await service.Report(first.id, ControlPlaneIntentStatus.Done, Reported)
        const next = await service.Upgrade(Edge, body(EdgeNextVersion, EdgeNextDigest), Cases.PublishedBy, null)
        assert.equal(next.targetDigest, EdgeNextDigest)
        assert.equal(next.status, ControlPlaneIntentStatus.Pending)
    })
})

describe('ControlPlaneUpgrades durability across a restart', () =>
{
    // The admin keeps orders in its Postgres `control_plane_intents` table and reloads them at startup (server.ts
    // ControlPlaneUpgradesOf: `new ControlPlaneIntentStore(await database.Map(...))` then `store.Load()`). These tests
    // pin that contract by reusing one backing record map across two stores — a stand-in for an admin restart over the
    // same persisted rows — so a swap to a non-durable map or a dropped startup load would fail here. (The Postgres
    // backing itself is exercised by the live database tests.)
    it('still serves a pending order after a restart', async () =>
    {
        const first = await Cases.Build()
        const order = await first.Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, 'ap-restart')
        // Restart: a fresh service + store over the same backing map, loaded from scratch.
        const restarted = await Cases.Build({ map: first.Map })
        const pending = restarted.Service.PendingOrders([Cases.Component])
        assert.deepEqual(pending.map(o => o.id), [order.id])
        assert.deepEqual(pending[0]?.envelope, order.envelope)
        const [reloaded] = restarted.Store.List().filter(r => r.id === order.id)
        assert.equal(reloaded?.status, ControlPlaneIntentStatus.Pending)
        assert.equal(reloaded?.approvalId, 'ap-restart')
    })

    it('keeps an executor lifecycle report after a restart (and does not re-serve a retired order)', async () =>
    {
        const first = await Cases.Build()
        const order = await first.Service.Upgrade(Cases.Component, Cases.UpgradeBody(), Cases.PublishedBy, null)
        const runningDigest = 'sha256:' + 'b'.repeat(64)
        await first.Service.Report(order.id, ControlPlaneIntentStatus.Done, runningDigest)
        const restarted = await Cases.Build({ map: first.Map })
        assert.deepEqual(restarted.Service.PendingOrders([Cases.Component]), [])
        const [reloaded] = restarted.Store.List().filter(r => r.id === order.id)
        assert.equal(reloaded?.status, ControlPlaneIntentStatus.Done)
        assert.equal(reloaded?.runningDigest, runningDigest)
    })
})

describe('ControlPlaneUpgrades remote-component audience guard', () =>
{
    const HostAgent = ControlPlaneUpgrades.HostAgentComponent

    it('refuses to mint a host-agent order when its hive audience is not configured (quiet-failure guard)', async () =>
    {
        const { Service } = await Cases.HostAgentBuild(false)
        const code = await Cases.RefusalOf(() => Service.Upgrade(HostAgent, Cases.HostAgentBody(), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.AudienceUnconfigured)
    })

    it('refuses a host-agent rollback when its hive audience is not configured', async () =>
    {
        const { Service } = await Cases.HostAgentBuild(false)
        const code = await Cases.RefusalOf(() => Service.Rollback(HostAgent, Cases.HostAgentBody(), Cases.PublishedBy, null))
        assert.equal(code, ControlPlaneUpgradeRefusal.AudienceUnconfigured)
    })

    it('mints a host-agent order addressed to the hive executor when configured', async () =>
    {
        const { Service, TrustRoot, Clock } = await Cases.HostAgentBuild(true)
        const order = await Service.Upgrade(HostAgent, Cases.HostAgentBody(), Cases.PublishedBy, null)
        assert.equal(order.component, HostAgent)
        assert.equal(order.status, ControlPlaneIntentStatus.Pending)
        // The order verifies for the hive executor's audience, and not the frontdoor's — the wrong default audience that
        // left the #25/#26 host-agent order unservable.
        const verified = await Cases.Verifier(TrustRoot, Clock, Cases.HiveHostId).Verify(SignedEnvelope.Parse(order.envelope), MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade)
        assert.equal(verified.Body.Component, HostAgent)
        assert.equal(verified.Body.TargetDigest, Cases.HostAgentDigest)
        await assert.rejects(
            Cases.Verifier(TrustRoot, Clock, Cases.HostId).Verify(SignedEnvelope.Parse(order.envelope), MessageKind.ControlPlaneUpgrade, ControlPlaneUpgrade),
            (err: unknown) => err instanceof ProtocolVerificationError && err.Failure === VerificationFailure.WrongAudience)
    })
})
