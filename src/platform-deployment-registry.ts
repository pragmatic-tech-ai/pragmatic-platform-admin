import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { InfraMode, type HiveRecord, ReleaseState, type ManifestRecord, type ManifestRegistry, type HiveHealthDto, type HiveOrchestratorFactory, UnsupportedBackendError, type EnvironmentRecord, type EnvironmentWorkload, type AdoptionLedgerRegistry, type AdoptionLedgerRecord, type LedgerAction, type HiveRolloutStatus } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { KindHiveOrchestrator } from './kind-hive-orchestrator.js'
import type { GatingRecord, GatingRegistry } from './gating-record.js'
import type { SelectionRecord, SelectionRegistry } from './selection-record.js'
import type { HiveObservationRegistry } from './hive-observation-record.js'
import type { RolloutRegistrationRegistry } from './rollout-registration-record.js'
import type { IEnvironmentLookup } from './platform-directory.js'
import { Channel, type ReleaseChart } from '@pragmatic-tech-ai/pragmatic-release-toolkit'
import { ReleaseCharts } from './release/release-charts.js'
import type { IManifestSigner } from './manifest-signer.js'
import { ReleasePolicyRegistry, type ReleasePolicyRecord } from './release-policy-record.js'
import { PolicyStoreUnavailableError, AgentUnauthorizedError, HiveNotRegisteredError, ManifestExistsError, ManifestNotGatedError, UnknownHiveError, UnknownManifestError, ManifestWithdrawnError, TenantOnHoldError, ChannelNotSubscribedError, VersionBelowFloorError, ReleaseRejectedError, ReleaseNotRejectedError, ReleaseNotRunnableYetError } from '@pragmatic-tech-ai/pragmatic-platform-link'
import { VersionOrder } from './version-order.js'
import { HiveNotPushableError, HiveReach } from './hive-reach.js'
import { PlatformHiveRecords, type PlatformHiveRecord } from './platform-records.js'
import { IntentRefusal, IntentRefusedError } from './intents/intent-publisher.js'

type PolicyBlock = 'not-gated' | 'withdrawn' | 'held' | 'channel' | 'floor'

export interface IHiveLookup
{
    GetHive(id: string): HiveRecord | undefined
}

export interface IWorkloadPlacement
{
    WorkloadFor(record: EnvironmentRecord): EnvironmentWorkload
}

export type RolloutTarget = { version: string; image: string }

/** What a release selection publishes for a hive managed by pulled intents (RolloutIntents, C3.4). */
export interface IReleaseIntents
{
    /**
     * One intent per engine component whose image in `to` is not the one the hive runs (the last it applied by intent,
     * else the one of `installed`, the release it enrolled at), unless an open intent already asks for it.
     */
    PublishRelease(hive: PlatformHiveRecord, installed: ManifestRecord | undefined, to: ManifestRecord): Promise<readonly string[]>
}

/** The hive's customer left it (leave-hive): it is kept as a record but never registered again. */
export class HiveLeftError extends Error
{
    private static readonly ErrorName = 'HiveLeftError'
    private static readonly MessagePrefix = 'The customer left this hive; it cannot be registered again: '

    public constructor(hiveId: string)
    {
        super(HiveLeftError.MessagePrefix + hiveId)
        this.name = HiveLeftError.ErrorName
    }
}

export class PlatformDeploymentRegistry
{
    private static readonly TokenBytes = 32
    private static readonly TokenEncoding = 'base64url'
    private static readonly HashAlgorithm = 'sha256'
    private static readonly HashEncoding = 'hex'
    private static readonly KeySeparator = ':'
    private static readonly HiveKeyPrefix = 'h:'
    private static readonly LedgerFailureMessage = 'adoption ledger append failed:'
    private static readonly SelectedAction: LedgerAction = 'selected'

    public constructor(
        private readonly manifests: ManifestRegistry,
        private readonly gating: GatingRegistry,
        private readonly selections: SelectionRegistry,
        private readonly registrations: RolloutRegistrationRegistry,
        private readonly hives: IHiveLookup,
        private readonly orchestrators: HiveOrchestratorFactory,
        private readonly environments: IEnvironmentLookup,
        private readonly placement: IWorkloadPlacement,
        private readonly observations: HiveObservationRegistry,
        private readonly signer?: IManifestSigner,
        private readonly policies?: ReleasePolicyRegistry,
        private readonly ledger?: AdoptionLedgerRegistry,
        private readonly releaseIntents?: IReleaseIntents)
    {
    }

    public async Publish(version: string, image: string, notes?: string, channel?: Channel): Promise<ManifestRecord>
    {
        if (this.manifests.Get(version) !== undefined)
        {
            throw new ManifestExistsError(version)
        }
        const record: ManifestRecord = { id: version, image, publishedAt: new Date().toISOString(), channel: channel ?? Channel.Stable }
        if (notes !== undefined)
        {
            record.notes = notes
        }
        if (this.signer !== undefined)
        {
            const { digest, signed } = await this.signer.SignForPublish(image)
            if (digest !== undefined)
            {
                record.digest = digest
            }
            record.signed = signed
        }
        await this.manifests.Put(record)
        return record
    }

    /** Stores a manifest record built from a registry release (verified or rejected) exactly as given. */
    public async ImportRelease(record: ManifestRecord): Promise<void>
    {
        if (this.manifests.Get(record.id) !== undefined)
        {
            throw new ManifestExistsError(record.id)
        }
        await this.manifests.Put(record)
    }

    /**
     * Replaces a Rejected release record with its re-inspected import (a refresh found the version now verifies). Safe because
     * a Rejected record can never be gated or selected; any other record (verified, local) is refused, never overwritten. An
     * operator's withdrawal of the Rejected record is carried over, reason and all, so the verified record stays withdrawn.
     */
    public async ReplaceRejectedRelease(record: ManifestRecord): Promise<void>
    {
        const existing = this.manifests.Get(record.id)
        if (existing === undefined)
        {
            throw new UnknownManifestError(record.id)
        }
        if (existing.release?.state !== ReleaseState.Rejected)
        {
            throw new ReleaseNotRejectedError(record.id)
        }
        const { withdrawn: _withdrawn, withdrawal: _withdrawal, ...fresh } = record
        const replacement: ManifestRecord = existing.withdrawn === true
            ? { ...fresh, withdrawn: true, ...(existing.withdrawal === undefined ? {} : { withdrawal: existing.withdrawal }) }
            : fresh
        await this.manifests.Put(replacement)
    }

    /**
     * Records the engine chart a verified release's signed descriptor carries (C5.1: the catalogue back-fills releases
     * imported before it recorded charts), or (null) that it carries none. Any other record is refused, never changed.
     */
    public async RecordReleaseChart(version: string, chart: ReleaseChart | null): Promise<void>
    {
        const existing = this.manifests.Get(version)
        if (existing?.release?.state !== ReleaseState.Verified)
        {
            throw new UnknownManifestError(version)
        }
        await this.manifests.Put({ ...existing, release: chart === null ? ReleaseCharts.Chartless(existing.release) : ReleaseCharts.With(existing.release, chart) })
    }

    /** Every published manifest, including withdrawn versions. */
    public AllManifests(): readonly ManifestRecord[]
    {
        return this.manifests.List()
    }

    /** Every gating allowlist record, across all tenants. */
    public AllGating(): readonly GatingRecord[]
    {
        return this.gating.List()
    }

    /** Every per-hive selection record. */
    public AllSelections(): readonly SelectionRecord[]
    {
        return this.selections.List()
    }

    /** Marks a published version withdrawn (or restores it). A withdrawn version stays published and gated but is flagged for the UI. */
    public async SetWithdrawn(version: string, withdrawn: boolean, reason?: string, actor?: string): Promise<ManifestRecord>
    {
        const manifest = this.manifests.Get(version)
        if (manifest === undefined)
        {
            throw new UnknownManifestError(version)
        }
        const changed = (manifest.withdrawn === true) !== withdrawn
        const { withdrawal: _previous, ...rest } = manifest
        const updated: ManifestRecord = withdrawn
            ? { ...rest, withdrawn, withdrawal: { reason: reason!, actor: actor!, at: new Date().toISOString() } }
            : { ...rest, withdrawn }
        await this.manifests.Put(updated)
        if (changed)
        {
            await this.RecordLedger({ version, action: withdrawn ? 'withdrawn' : 'restored' })
        }
        return updated
    }

    /** Every per-tenant release-policy record. */
    public AllPolicies(): readonly ReleasePolicyRecord[]
    {
        return this.policies?.List() ?? []
    }

    public async SetChannels(tenantId: string, channels: Channel[]): Promise<ReleasePolicyRecord>
    {
        return this.SavePolicy(tenantId, { ...this.PolicyBase(tenantId), channels: [...channels] })
    }

    public async SetMinVersion(tenantId: string, version: string): Promise<ReleasePolicyRecord>
    {
        return this.SavePolicy(tenantId, { ...this.PolicyBase(tenantId), minVersion: version })
    }

    public async ClearMinVersion(tenantId: string): Promise<ReleasePolicyRecord>
    {
        const { minVersion: _removed, ...rest } = this.PolicyBase(tenantId)
        return this.SavePolicy(tenantId, rest)
    }

    public async SetHold(tenantId: string, reason: string, actor: string): Promise<ReleasePolicyRecord>
    {
        return this.SavePolicy(tenantId, { ...this.PolicyBase(tenantId), hold: { reason, actor, at: new Date().toISOString() } })
    }

    public async ClearHold(tenantId: string): Promise<ReleasePolicyRecord>
    {
        const { hold: _removed, ...rest } = this.PolicyBase(tenantId)
        return this.SavePolicy(tenantId, rest)
    }

    private PolicyBase(tenantId: string): ReleasePolicyRecord
    {
        if (this.policies === undefined)
        {
            throw new PolicyStoreUnavailableError(tenantId)
        }
        return this.policies.Get(tenantId) ?? { id: tenantId, tenantId }
    }

    private async SavePolicy(tenantId: string, record: ReleasePolicyRecord): Promise<ReleasePolicyRecord>
    {
        const updated: ReleasePolicyRecord = { ...record, id: tenantId, tenantId }
        await this.policies!.Put(updated)
        return updated
    }

    public async SetChannelsForHive(tenantId: string, hiveId: string, channels: Channel[]): Promise<ReleasePolicyRecord>
    {
        return this.SaveHivePolicy(tenantId, hiveId, { ...this.PolicyBaseForHive(tenantId, hiveId), channels: [...channels] })
    }

    public async SetMinVersionForHive(tenantId: string, hiveId: string, version: string): Promise<ReleasePolicyRecord>
    {
        return this.SaveHivePolicy(tenantId, hiveId, { ...this.PolicyBaseForHive(tenantId, hiveId), minVersion: version })
    }

    public async ClearMinVersionForHive(tenantId: string, hiveId: string): Promise<ReleasePolicyRecord>
    {
        const { minVersion: _removed, ...rest } = this.PolicyBaseForHive(tenantId, hiveId)
        return this.SaveHivePolicy(tenantId, hiveId, rest)
    }

    public async SetHoldForHive(tenantId: string, hiveId: string, reason: string, actor: string): Promise<ReleasePolicyRecord>
    {
        return this.SaveHivePolicy(tenantId, hiveId, { ...this.PolicyBaseForHive(tenantId, hiveId), hold: { reason, actor, at: new Date().toISOString() } })
    }

    public async ClearHoldForHive(tenantId: string, hiveId: string): Promise<ReleasePolicyRecord>
    {
        const { hold: _removed, ...rest } = this.PolicyBaseForHive(tenantId, hiveId)
        return this.SaveHivePolicy(tenantId, hiveId, rest)
    }

    private PolicyKeyForHive(hiveId: string): string
    {
        return PlatformDeploymentRegistry.HiveKeyPrefix + hiveId
    }

    private PolicyBaseForHive(tenantId: string, hiveId: string): ReleasePolicyRecord
    {
        if (this.policies === undefined)
        {
            throw new PolicyStoreUnavailableError(tenantId)
        }
        return this.policies.Get(this.PolicyKeyForHive(hiveId)) ?? { id: this.PolicyKeyForHive(hiveId), tenantId, hiveId }
    }

    private async SaveHivePolicy(tenantId: string, hiveId: string, record: ReleasePolicyRecord): Promise<ReleasePolicyRecord>
    {
        const updated: ReleasePolicyRecord = { ...record, id: this.PolicyKeyForHive(hiveId), tenantId, hiveId }
        await this.policies!.Put(updated)
        return updated
    }

    public ManifestsFor(tenantId: string): readonly ManifestRecord[]
    {
        const result: ManifestRecord[] = []
        for (const gate of this.gating.List())
        {
            if (gate.tenantId !== tenantId)
            {
                continue
            }
            const manifest = this.manifests.Get(gate.version)
            if (manifest !== undefined)
            {
                result.push(manifest)
            }
        }
        return result
    }

    public async Gate(tenantId: string, version: string): Promise<void>
    {
        const manifest = this.manifests.Get(version)
        if (manifest === undefined)
        {
            throw new UnknownManifestError(version)
        }
        if (manifest.release?.state === ReleaseState.Rejected)
        {
            throw new ReleaseRejectedError(version)
        }
        const existed = this.gating.Get(this.GateId(tenantId, version)) !== undefined
        await this.gating.Put({ id: this.GateId(tenantId, version), tenantId, version, gatedAt: new Date().toISOString() })
        if (!existed)
        {
            await this.RecordLedger({ tenantId, version, action: 'gated' })
        }
    }

    public async Ungate(tenantId: string, version: string): Promise<void>
    {
        const existed = this.gating.Get(this.GateId(tenantId, version)) !== undefined
        await this.gating.Remove(this.GateId(tenantId, version))
        if (existed)
        {
            await this.RecordLedger({ tenantId, version, action: 'ungated' })
        }
    }

    /**
     * Records the selection (after the gating check) and pushes the roll to the hive's orchestrator. A hive managed by
     * pulled intents (Enrolled, Delegated) is never pushed to: its selection must be a verified registry release, and it is
     * told by one signed component-at-version intent per engine component whose image changed (RolloutIntents, C3.4).
     */
    public async SelectTarget(hiveId: string, version: string): Promise<void>
    {
        const hive = this.hives.GetHive(hiveId)
        if (hive !== undefined && !HiveReach.Pushable(hive))
        {
            await this.SelectByIntents(hive as PlatformHiveRecord, version)
            return
        }
        const recorded = await this.Record(hiveId, version, 'selected')
        await this.Push(recorded.hive, recorded.image)
    }

    /**
     * The release selection of a hive managed by pulled intents (never pushed): the hive must take intents, the release
     * be a verified registry release the hive's gating admits; its intents are published first (idempotently per
     * component), then the selection and the ledger are recorded, so a failure part-way leaves nothing recorded and a
     * retry publishes only what is still missing.
     */
    private async SelectByIntents(hive: PlatformHiveRecord, version: string): Promise<void>
    {
        if (!PlatformHiveRecords.TakesIntents(hive))
        {
            throw new IntentRefusedError(IntentRefusal.HiveTakesNoIntents)
        }
        if (this.releaseIntents === undefined)
        {
            throw new HiveNotPushableError()
        }
        const manifest = this.manifests.Get(version)
        if (manifest === undefined)
        {
            throw new UnknownManifestError(version)
        }
        if (manifest.release === undefined)
        {
            throw new ReleaseNotRunnableYetError(version)
        }
        if (manifest.release.state !== ReleaseState.Verified)
        {
            throw new ReleaseRejectedError(version)
        }
        const reason = this.BlockReasonFor(hive.tenantId, hive.id, manifest)
        if (reason !== undefined)
        {
            throw this.BlockError(reason, version)
        }
        const installed = hive.engineVersion === undefined ? undefined : this.manifests.Get(hive.engineVersion)
        await this.releaseIntents.PublishRelease(hive, installed, manifest)
        await this.selections.Put({ id: hive.id, hiveId: hive.id, targetVersion: version, selectedAt: new Date().toISOString() })
        await this.RecordLedger({ hiveId: hive.id, tenantId: hive.tenantId, version, action: PlatformDeploymentRegistry.SelectedAction })
    }

    /** Records the selection after the same gating check as SelectTarget but does NOT push: the hive's own agent rolls locally by polling the target. */
    public async RecordAdoption(hiveId: string, version: string): Promise<void>
    {
        await this.Record(hiveId, version, 'adopted')
    }

    /** The versions gated for the tenant that owns the hive (registry releases excluded until hives can run them, R4). */
    public AdoptableFor(hiveId: string): readonly ManifestRecord[]
    {
        const hive = this.hives.GetHive(hiveId)
        if (hive === undefined)
        {
            throw new UnknownHiveError(hiveId)
        }
        return this.ManifestsFor(hive.tenantId).filter(m => m.release === undefined && this.BlockReasonFor(hive.tenantId, hive.id, m) === undefined)
    }

    /**
     * The releases (registry releases included) the hive's release policy admits (C3.5: what the image proxy serves it):
     * gated for its tenant and passing every rule (withdrawn, hold, channels, floor). Empty for an unknown hive.
     */
    public AdmittedFor(hiveId: string): readonly ManifestRecord[]
    {
        const hive = this.hives.GetHive(hiveId)
        if (hive === undefined)
        {
            return []
        }
        return this.ManifestsFor(hive.tenantId).filter(m => this.BlockReasonFor(hive.tenantId, hive.id, m) === undefined)
    }

    /** Gated versions that also pass every release-policy rule (withdrawn, hold, channels, floor); registry releases excluded (R4). */
    public AdoptableForTenant(tenantId: string): readonly ManifestRecord[]
    {
        return this.ManifestsFor(tenantId).filter(m => m.release === undefined && this.BlockReasonFor(tenantId, undefined, m) === undefined)
    }

    /** First failing rule in fixed order, or undefined when the version may be adopted. */
    private BlockReasonFor(tenantId: string, hiveId: string | undefined, manifest: ManifestRecord): PolicyBlock | undefined
    {
        const gate = this.gating.Get(this.GateId(tenantId, manifest.id))
        if (gate === undefined || gate.tenantId !== tenantId)
        {
            return 'not-gated'
        }
        return this.PolicyBlockFor(tenantId, hiveId, manifest)
    }

    /**
     * The platform release a customer installs the engine at for the tenant: the newest verified release of the catalogue
     * that the tenant's release policy admits (not withdrawn, no hold, an allowed channel, at or above the floor). Gating is
     * not asked: it governs what the platform rolls a hive to, while this only names the chart version the customer starts
     * from. Undefined while the catalogue holds no such release.
     */
    public InstallReleaseFor(tenantId: string): string | undefined
    {
        const admitted = this.manifests.List()
            .filter(m => m.release?.state === ReleaseState.Verified && this.PolicyBlockFor(tenantId, undefined, m) === undefined)
            .map(m => m.id)
            .sort((a, b) => VersionOrder.Compare(a, b))
        return admitted.at(-1)
    }

    /** The release-policy rules alone (withdrawn, hold, channels, floor), in that order. */
    private PolicyBlockFor(tenantId: string, hiveId: string | undefined, manifest: ManifestRecord): PolicyBlock | undefined
    {
        if (manifest.withdrawn === true)
        {
            return 'withdrawn'
        }
        const tenantPolicy = this.policies?.Get(tenantId)
        const hivePolicy = hiveId === undefined ? undefined : this.policies?.Get(this.PolicyKeyForHive(hiveId))
        if (tenantPolicy === undefined && hivePolicy === undefined)
        {
            return undefined
        }
        if (tenantPolicy?.hold !== undefined || hivePolicy?.hold !== undefined)
        {
            return 'held'
        }
        const channel = manifest.channel ?? Channel.Stable
        if (PlatformDeploymentRegistry.ChannelExcludes(tenantPolicy, channel) || PlatformDeploymentRegistry.ChannelExcludes(hivePolicy, channel))
        {
            return 'channel'
        }
        const floor = PlatformDeploymentRegistry.MaxFloor(tenantPolicy?.minVersion, hivePolicy?.minVersion)
        if (floor !== undefined && VersionOrder.Compare(manifest.id, floor) < 0)
        {
            return 'floor'
        }
        return undefined
    }

    private static ChannelExcludes(policy: ReleasePolicyRecord | undefined, channel: Channel): boolean
    {
        return policy?.channels !== undefined && policy.channels.length > 0 && !policy.channels.includes(channel)
    }

    private static MaxFloor(a: string | undefined, b: string | undefined): string | undefined
    {
        if (a === undefined)
        {
            return b
        }
        if (b === undefined)
        {
            return a
        }
        return VersionOrder.Compare(a, b) >= 0 ? a : b
    }

    private BlockError(reason: PolicyBlock, version: string): Error
    {
        switch (reason)
        {
            case 'not-gated':
                return new ManifestNotGatedError(version)
            case 'withdrawn':
                return new ManifestWithdrawnError(version)
            case 'held':
                return new TenantOnHoldError(version)
            case 'channel':
                return new ChannelNotSubscribedError(version)
            case 'floor':
                return new VersionBelowFloorError(version)
        }
    }

    /** Validates hive, published and gated-for-the-hive's-tenant, then writes the selection; returns what a push needs. */
    private async Record(hiveId: string, version: string, source: LedgerAction): Promise<{ hive: HiveRecord; image: string }>
    {
        const hive = this.hives.GetHive(hiveId)
        if (hive === undefined)
        {
            throw new UnknownHiveError(hiveId)
        }
        const manifest = this.manifests.Get(version)
        if (manifest === undefined)
        {
            throw new UnknownManifestError(version)
        }
        if (manifest.release !== undefined)
        {
            throw new ReleaseNotRunnableYetError(version)
        }
        const reason = this.BlockReasonFor(hive.tenantId, hiveId, manifest)
        if (reason !== undefined)
        {
            throw this.BlockError(reason, version)
        }
        await this.selections.Put({ id: hiveId, hiveId, targetVersion: version, selectedAt: new Date().toISOString() })
        await this.RecordLedger({ hiveId, tenantId: hive.tenantId, version, action: source })
        return { hive, image: manifest.image }
    }

    /** The hive's version-change timeline, newest first; empty when no ledger is configured. */
    public LedgerFor(hiveId: string, limit: number): readonly AdoptionLedgerRecord[]
    {
        return this.ledger?.ForHive(hiveId, limit) ?? []
    }

    /** The hive's tenant adoption timeline (tenant events plus version-scoped withdraw/restore); empty for an unknown hive or no ledger. */
    public LedgerForHive(hiveId: string, limit: number): readonly AdoptionLedgerRecord[]
    {
        const hive = this.hives.GetHive(hiveId)
        if (hive === undefined || this.ledger === undefined)
        {
            return []
        }
        return this.ledger.ForTenantIncludingVersionEvents(hive.tenantId, limit)
    }

    /** Best-effort: a ledger failure never breaks the operation that already succeeded. */
    private async RecordLedger(entry: { tenantId?: string; hiveId?: string; version: string; action: LedgerAction }): Promise<void>
    {
        if (this.ledger === undefined)
        {
            return
        }
        try
        {
            await this.ledger.Append(entry)
        }
        catch (error)
        {
            console.error(PlatformDeploymentRegistry.LedgerFailureMessage, (error as Error).name)
        }
    }

    /**
     * Hive-scoped teardown of the hive's cluster, for the delete path. Only a Provision-mode kind hive has a cluster to
     * destroy; Attach-mode, unknown hives and unsupported backends are no-ops. A destroy failure propagates (fail-closed).
     */
    public async DestroyHiveCluster(hiveId: string): Promise<void>
    {
        const hive = this.hives.GetHive(hiveId)
        if (hive === undefined || hive.cluster.mode !== InfraMode.Provision)
        {
            return
        }
        let orchestrator
        try
        {
            orchestrator = this.orchestrators.For(hive)
        }
        catch (error)
        {
            if (error instanceof UnsupportedBackendError)
            {
                return
            }
            throw error
        }
        if (orchestrator instanceof KindHiveOrchestrator)
        {
            await orchestrator.DestroyCluster()
        }
    }

    /** Rolls every environment bound to the hive; an unreachable backend leaves the recorded selection for the pull agent. */
    private async Push(hive: HiveRecord, image: string): Promise<void>
    {
        let orchestrator
        try
        {
            orchestrator = this.orchestrators.For(hive)
        }
        catch (error)
        {
            if (error instanceof UnsupportedBackendError)
            {
                return
            }
            throw error
        }
        for (const env of this.environments.List())
        {
            if (env.hiveId === hive.id)
            {
                await orchestrator.Roll(this.placement.WorkloadFor(env), image)
            }
        }
    }

    public TargetFor(hiveId: string): RolloutTarget | undefined
    {
        const selection = this.selections.Get(hiveId)
        if (selection === undefined)
        {
            return undefined
        }
        const manifest = this.manifests.Get(selection.targetVersion)
        return manifest === undefined ? undefined : { version: manifest.id, image: manifest.image }
    }

    /** The single whole-hive snapshot up-feed; replaces the hive's prior observation. The caller has already verified the bearer. */
    public async ReportSnapshot(hiveId: string, environments: HiveHealthDto[]): Promise<void>
    {
        await this.observations.RecordSnapshot(hiveId, environments)
    }

    public StatusFor(hiveId: string): HiveRolloutStatus
    {
        const target = this.TargetFor(hiveId)
        const environments = this.observations.LatestFor(hiveId)
            .map(h => ({
                environmentName: h.environmentName,
                runningImage: h.runningImage,
                obsolete: target !== undefined && h.runningImage !== target.image,
                ready: h.ready
            }))
        return { targetVersion: target?.version, environments }
    }

    /** Issues a fresh agent token and makes it the hive's only valid one at once (the manual reissue path). */
    public async RegisterHive(hiveId: string): Promise<string>
    {
        const token = this.NewAgentToken()
        await this.CommitAgentToken(hiveId, token)
        return token
    }

    /** Mints a fresh agent token without registering it: the hive's current token stays valid until CommitAgentToken. */
    public NewAgentToken(): string
    {
        return randomBytes(PlatformDeploymentRegistry.TokenBytes).toString(PlatformDeploymentRegistry.TokenEncoding)
    }

    /** Makes the token the hive's only valid one (stores its hash; the previous token stops verifying). A hive its
     *  customer left (D4) is never registered again: HiveLeftError. */
    public async CommitAgentToken(hiveId: string, token: string): Promise<void>
    {
        const hive = this.hives.GetHive(hiveId) as PlatformHiveRecord | undefined
        if (hive?.leftAt !== undefined)
        {
            throw new HiveLeftError(hiveId)
        }
        // A hive managed by pulled intents holds no agent token: the legacy bearer channel is a push path (C3.4).
        if (hive !== undefined)
        {
            HiveReach.Require(hive)
        }
        await this.registrations.Put({ id: hiveId, hiveId, agentTokenHash: this.HashToken(token), registeredAt: new Date().toISOString() })
    }

    public async DeregisterHive(hiveId: string): Promise<void>
    {
        await this.registrations.Remove(hiveId)
    }

    public async VerifyAgentToken(hiveId: string, presentedToken: string): Promise<void>
    {
        const registration = this.registrations.Get(hiveId)
        if (registration === undefined)
        {
            throw new HiveNotRegisteredError(hiveId)
        }
        const expected = Buffer.from(registration.agentTokenHash, PlatformDeploymentRegistry.HashEncoding)
        const presented = Buffer.from(this.HashToken(presentedToken), PlatformDeploymentRegistry.HashEncoding)
        if (expected.length !== presented.length || !timingSafeEqual(expected, presented))
        {
            throw new AgentUnauthorizedError(hiveId)
        }
    }

    private HashToken(token: string): string
    {
        return createHash(PlatformDeploymentRegistry.HashAlgorithm).update(token).digest(PlatformDeploymentRegistry.HashEncoding)
    }

    private GateId(tenantId: string, version: string): string
    {
        return tenantId + PlatformDeploymentRegistry.KeySeparator + version
    }
}
