import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { MemoryRecordMap } from '../../tenant-plane/index.js'
import type { SignedEnvelopeJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { ControlPlaneIntentSigner, ControlPlaneSigners } from '../control-plane-intent-signer.js'
import { RunningComponentVersions } from '../control-plane-component-sources.js'
import { ControlPlaneUpgrades, type IControlPlaneDigests } from '../control-plane-upgrades.js'
import { ControlPlaneIntentStatus, ControlPlaneIntentStore, type ControlPlaneUpgradeIntent } from '../control-plane-upgrade-intent.js'
import { ControlPlaneComponentStatuses, ControlPlaneComponentHealth } from '../control-plane-component-status.js'

/** Builds intent records for the projector (the fields the view carries, plus the signed envelope it must drop). */
class Intents
{
    public static readonly Component = ControlPlaneUpgrades.PlatformAdminComponent
    /** A stand-in signed envelope; the projector never reads it, so a minimal shape is enough to prove it is dropped. */
    private static readonly Envelope = { Protocol: 1, Kind: 'platform.control-plane-upgrade', Body: { Component: 'platform-admin' } } as unknown as SignedEnvelopeJson

    public static Upgrade(overrides: Partial<ControlPlaneUpgradeIntent> = {}): ControlPlaneUpgradeIntent
    {
        const issuedAt = overrides.issuedAt ?? '2026-12-20T10:00:00.000Z'
        return {
            id: overrides.id ?? 'cpuaaaaaaaaaa',
            component: overrides.component ?? Intents.Component,
            targetDigest: overrides.targetDigest ?? 'sha256:' + 'a'.repeat(64),
            targetVersion: overrides.targetVersion ?? '0.1.41',
            dumpBeforeRoll: overrides.dumpBeforeRoll ?? true,
            reason: overrides.reason ?? 'roll admin to the signed 0.1.41 index',
            publishedBy: overrides.publishedBy ?? 'operator:admin@control-plane.test',
            approvalId: overrides.approvalId ?? null,
            runningDigest: overrides.runningDigest ?? null,
            failureReason: overrides.failureReason ?? null,
            issuedAt,
            expiresAt: overrides.expiresAt ?? '2026-12-27T10:00:00.000Z',
            digest: overrides.digest ?? 'sha256:' + 'd'.repeat(64),
            envelope: overrides.envelope ?? Intents.Envelope,
            status: overrides.status ?? ControlPlaneIntentStatus.Pending,
        }
    }
}

describe('ControlPlaneComponentStatuses.Project', () =>
{
    it('projects a component whose newest intent is pending as its latest, with the executor placeholders', () =>
    {
        const intent = Intents.Upgrade()
        const [status, ...rest] = ControlPlaneComponentStatuses.Project([Intents.Component], [intent])
        assert.equal(rest.length, 0)
        assert.equal(status?.component, Intents.Component)
        assert.equal(status?.runningDigest, null)
        assert.equal(status?.health, ControlPlaneComponentHealth.Unknown)
        assert.equal(status?.history.length, 1)
        assert.equal(status?.latest?.id, intent.id)
        assert.equal(status?.latest?.status, ControlPlaneIntentStatus.Pending)
        assert.equal(status?.latest?.targetVersion, '0.1.41')
    })

    it('projects a component with no recorded intents: no latest, an empty history, the placeholders present', () =>
    {
        const [status] = ControlPlaneComponentStatuses.Project([Intents.Component], [])
        assert.equal(status?.component, Intents.Component)
        assert.equal(status?.latest, null)
        assert.deepEqual(status?.history, [])
        assert.equal(status?.runningDigest, null)
        assert.equal(status?.health, ControlPlaneComponentHealth.Unknown)
    })

    it('orders a completed and a failed intent newest first and carries each one\'s status/outcome', () =>
    {
        const done = Intents.Upgrade({ id: 'cpudone000001', issuedAt: '2026-12-20T09:00:00.000Z', status: ControlPlaneIntentStatus.Done })
        const failed = Intents.Upgrade({ id: 'cpufail000002', issuedAt: '2026-12-20T11:00:00.000Z', status: ControlPlaneIntentStatus.Failed })
        const [status] = ControlPlaneComponentStatuses.Project([Intents.Component], [done, failed])
        assert.deepEqual(status?.history.map(v => v.id), [failed.id, done.id])
        assert.deepEqual(status?.history.map(v => v.status), [ControlPlaneIntentStatus.Failed, ControlPlaneIntentStatus.Done])
        assert.equal(status?.latest?.id, failed.id)
        assert.equal(status?.latest?.status, ControlPlaneIntentStatus.Failed)
    })

    it('surfaces a failed intent\'s failure reason in the view and leaves a pending one\'s null', () =>
    {
        const why = 'image swap or restart failed: swap:platform-admin exited 125'
        const failed = Intents.Upgrade({ id: 'cpufail000003', issuedAt: '2026-12-20T11:00:00.000Z', status: ControlPlaneIntentStatus.Failed, failureReason: why })
        const pending = Intents.Upgrade({ id: 'cpupend000004', issuedAt: '2026-12-20T09:00:00.000Z' })
        const [status] = ControlPlaneComponentStatuses.Project([Intents.Component], [failed, pending])
        assert.equal(status?.latest?.failureReason, why)
        assert.equal(status?.history.find(v => v.id === pending.id)?.failureReason, null)
    })

    it('never exposes the signed envelope, signature or signing key in the view', () =>
    {
        const [status] = ControlPlaneComponentStatuses.Project([Intents.Component], [Intents.Upgrade()])
        const view = status?.latest as Record<string, unknown>
        assert.ok(view !== undefined)
        for (const secret of ['envelope', 'signed', 'signature', 'signatureAlg', 'keyRef', 'nonce'])
        {
            assert.equal(secret in view, false, `the status view must not carry ${secret}`)
        }
        assert.equal(view.digest, 'sha256:' + 'd'.repeat(64))
    })

    it('groups intents by component, leaving another component\'s intents out', () =>
    {
        const mine = Intents.Upgrade({ id: 'cpumine00001' })
        const other = Intents.Upgrade({ id: 'cpuother0001', component: 'platform-edge' })
        const [status] = ControlPlaneComponentStatuses.Project([Intents.Component], [mine, other])
        assert.deepEqual(status?.history.map(v => v.id), [mine.id])
    })

    it('surfaces the target image and healthy once a roll reports done', () =>
    {
        const done = Intents.Upgrade({ id: 'cpudone000001', status: ControlPlaneIntentStatus.Done, targetDigest: 'sha256:' + 'a'.repeat(64), runningDigest: 'sha256:' + 'e'.repeat(64) })
        const [status] = ControlPlaneComponentStatuses.Project([Intents.Component], [done])
        // A landed roll leaves the component on the target image.
        assert.equal(status?.runningDigest, 'sha256:' + 'a'.repeat(64))
        assert.equal(status?.health, ControlPlaneComponentHealth.Healthy)
    })

    it('surfaces the recorded previous image and healthy after a rollback', () =>
    {
        const previous = 'sha256:' + 'e'.repeat(64)
        const rolledBack = Intents.Upgrade({ id: 'cpuroll000001', status: ControlPlaneIntentStatus.RolledBack, targetDigest: 'sha256:' + 'a'.repeat(64), runningDigest: previous })
        const [status] = ControlPlaneComponentStatuses.Project([Intents.Component], [rolledBack])
        // A rolled-back roll leaves the component back on the image it was running (the previous digest), and healthy.
        assert.equal(status?.runningDigest, previous)
        assert.equal(status?.health, ControlPlaneComponentHealth.Healthy)
    })

    it('reads the running image from the newest terminal roll, not an older one, ignoring a newer in-flight intent', () =>
    {
        const oldDone = Intents.Upgrade({ id: 'cpuold0000001', issuedAt: '2026-12-20T08:00:00.000Z', status: ControlPlaneIntentStatus.Done, targetDigest: 'sha256:' + '1'.repeat(64) })
        const newDone = Intents.Upgrade({ id: 'cpunew0000002', issuedAt: '2026-12-20T09:00:00.000Z', status: ControlPlaneIntentStatus.Done, targetDigest: 'sha256:' + '2'.repeat(64) })
        const pending = Intents.Upgrade({ id: 'cpupend000003', issuedAt: '2026-12-20T10:00:00.000Z', status: ControlPlaneIntentStatus.Pending, targetDigest: 'sha256:' + '3'.repeat(64) })
        const [status] = ControlPlaneComponentStatuses.Project([Intents.Component], [oldDone, newDone, pending])
        // The newest intent is pending (an in-flight roll); the running image is the newest terminal one.
        assert.equal(status?.latest?.id, pending.id)
        assert.equal(status?.runningDigest, 'sha256:' + '2'.repeat(64))
        assert.equal(status?.health, ControlPlaneComponentHealth.Healthy)
    })
})

/** A registry stub that resolves a fixed digest per version. */
class FakeDigests implements IControlPlaneDigests
{
    public constructor(private readonly byVersion: ReadonlyMap<string, string>)
    {
    }

    public DigestFor(_component: string, version: string): Promise<string>
    {
        const digest = this.byVersion.get(version)
        return digest === undefined ? Promise.reject(new Error('no such version')) : Promise.resolve(digest)
    }
}

class ServiceCases
{
    public static readonly Component = ControlPlaneUpgrades.PlatformAdminComponent
    public static readonly Running = '0.1.40'
    public static readonly TargetVersion = '0.1.41'
    public static readonly TargetDigest = 'sha256:' + 'a'.repeat(64)
    private static readonly KeyType = 'ed25519'
    private static readonly PemFormat = 'pem'
    public static readonly PublishedBy = 'operator:admin@control-plane.test'

    public static async Service(): Promise<ControlPlaneUpgrades>
    {
        const pair = generateKeyPairSync(ServiceCases.KeyType, { publicKeyEncoding: { type: 'spki', format: ServiceCases.PemFormat }, privateKeyEncoding: { type: 'pkcs8', format: ServiceCases.PemFormat } })
        const store = new ControlPlaneIntentStore(new MemoryRecordMap<ControlPlaneUpgradeIntent>())
        await store.Load()
        return new ControlPlaneUpgrades({
            Store: store,
            Signers: new ControlPlaneSigners(ControlPlaneIntentSigner.FromPrivatePem(pair.privateKey, 'frontdoor-host')),
            Digests: new FakeDigests(new Map([[ServiceCases.TargetVersion, ServiceCases.TargetDigest]])),
            RunningVersions: new RunningComponentVersions(new Map([[ServiceCases.Component, ServiceCases.Running]])),
        })
    }

    public static UpgradeBody(): Record<string, unknown>
    {
        return { targetDigest: ServiceCases.TargetDigest, targetVersion: ServiceCases.TargetVersion, dumpBeforeRoll: true, reason: 'roll admin to 0.1.41' }
    }
}

describe('ControlPlaneUpgrades.ComponentStatuses', () =>
{
    it('lists every managed component with an empty history before any intent is recorded', async () =>
    {
        const service = await ServiceCases.Service()
        const statuses = service.ComponentStatuses()
        assert.deepEqual(statuses.map(s => s.component),
            [ControlPlaneUpgrades.PlatformAdminComponent, ControlPlaneUpgrades.PlatformEdgeComponent, ControlPlaneUpgrades.LedgerComponent, ControlPlaneUpgrades.HostAgentComponent])
        for (const status of statuses)
        {
            assert.equal(status.latest, null)
            assert.deepEqual(status.history, [])
        }
    })

    it('reads a recorded upgrade back as the component\'s pending latest intent', async () =>
    {
        const service = await ServiceCases.Service()
        const recorded = await service.Upgrade(ServiceCases.Component, ServiceCases.UpgradeBody(), ServiceCases.PublishedBy, null)
        const [status] = service.ComponentStatuses()
        assert.equal(status?.latest?.id, recorded.id)
        assert.equal(status?.latest?.status, ControlPlaneIntentStatus.Pending)
        assert.equal(status?.latest?.targetDigest, ServiceCases.TargetDigest)
        assert.equal(status?.history.length, 1)
        assert.equal(status?.runningDigest, null)
        assert.equal(status?.health, ControlPlaneComponentHealth.Unknown)
    })
})
