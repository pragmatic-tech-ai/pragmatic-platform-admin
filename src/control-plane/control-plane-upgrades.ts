import { randomBytes } from 'node:crypto'
import { VersionOrder } from '../version-order.js'
import { ControlPlaneIntentStatus, ControlPlaneUpgradeRefusal, ControlPlaneUpgradeRefusedError, type ControlPlaneIntentStore, type ControlPlaneUpgradeIntent } from './control-plane-upgrade-intent.js'
import { ControlPlaneComponentStatuses, type ControlPlaneComponentStatus } from './control-plane-component-status.js'
import type { ControlPlaneOrderWire } from './control-plane-executor-link.js'
import type { IControlPlaneSigners } from './control-plane-intent-signer.js'

/** Where the running version of a frontdoor component is read (so an upgrade can refuse a non-newer target). */
export interface IRunningComponentVersions
{
    /** The version the component is running now, or undefined when it is not a component this console tracks. */
    RunningVersionOf(component: string): string | undefined
}

/** Resolves a component release version to the index digest the registry holds for it (GHCR, with the read credential). */
export interface IControlPlaneDigests
{
    /** The `sha256:…` index digest the registry serves for `component` at `version`. */
    DigestFor(component: string, version: string): Promise<string>
}

/** The validated target an upgrade or rollback records: the image, the version it publishes as, the dump flag and the reason. */
interface ControlPlaneTarget
{
    TargetDigest: string
    TargetVersion: string
    DumpBeforeRoll: boolean
    Reason: string
}

/** What the signer, store and seams the service runs over are. */
export interface ControlPlaneUpgradesDeps
{
    Store: ControlPlaneIntentStore
    Signers: IControlPlaneSigners
    Digests: IControlPlaneDigests
    RunningVersions: IRunningComponentVersions
    /** The id random source (tests pin it); default crypto random. The signed envelope carries its own nonce and times. */
    Random?: (size: number) => Buffer
}

/**
 * Builds and persists signed control-plane self-upgrade intents (the in-process half of Option A). It is the governed
 * action's doer: it validates the component and the target, refuses a non-newer target (an upgrade never silently
 * downgrades) and a digest that does not match the version on the registry, then records a `MessageKind.ControlPlaneUpgrade`
 * envelope — signed by the platform trust root, addressed to the host executor — that the executor pulls, verifies and
 * acts on. With no executor enrolled the intent simply sits `pending` and nothing acts on it (the gated-off state).
 * Nothing here reaches the host or any deploy path — this half only mints the signed order.
 */
export class ControlPlaneUpgrades
{
    /** The control-plane components the governed self-upgrade action manages. The first three are co-located frontdoor
     *  components rolled by the frontdoor executor; `host-agent` is the hive-laptop Docker container rolled by the hive
     *  executor (its own audience, Docker recreate, no pre-roll dump — see §2 of the host-agent upgrade design). */
    public static readonly PlatformAdminComponent = 'platform-admin'
    public static readonly PlatformEdgeComponent = 'platform-edge'
    public static readonly LedgerComponent = 'ledger'
    /** The hive-laptop host agent. Named `host-agent` (not `pragmatic-host-agent`) so the registry repo resolves to
     *  `<namespace>/pragmatic-host-agent`, never a doubled `pragmatic-pragmatic-…` prefix. */
    public static readonly HostAgentComponent = 'host-agent'
    private static readonly SupportedComponents: ReadonlySet<string> = new Set([
        ControlPlaneUpgrades.PlatformAdminComponent,
        ControlPlaneUpgrades.PlatformEdgeComponent,
        ControlPlaneUpgrades.LedgerComponent,
        ControlPlaneUpgrades.HostAgentComponent,
    ])
    /** The components that carry state, so a roll takes a pre-roll dump by default. platform-edge is stateless, and the
     *  host agent keeps its identity/placement state on a bind mount preserved across the container recreate (nothing to
     *  dump), so both roll with no dump. */
    private static readonly StatefulComponents: ReadonlySet<string> = new Set([
        ControlPlaneUpgrades.PlatformAdminComponent,
        ControlPlaneUpgrades.LedgerComponent,
    ])
    private static readonly IdPrefix = 'cpu'
    private static readonly IdCharacters = 12
    private static readonly IdAlphabet = 'abcdefghijklmnopqrstuvwxyz234567'
    private static readonly IdCharacterMask = 31
    /** The lifecycle statuses that retire an order: once an executor reports one, the order is done and is never pulled
     *  again. `Healthy` is intermediate (the roll always follows it with `Done`), so a crash between the two leaves the
     *  order pullable and the idempotent re-roll settles it. */
    private static readonly Retired: ReadonlySet<ControlPlaneIntentStatus> = new Set([
        ControlPlaneIntentStatus.Done,
        ControlPlaneIntentStatus.RolledBack,
        ControlPlaneIntentStatus.Failed,
    ])
    private static readonly DigestPattern = /^sha256:[0-9a-f]{64}$/
    private static readonly VersionPattern = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?$/
    private static readonly TargetDigestField = 'targetDigest'
    private static readonly TargetVersionField = 'targetVersion'
    private static readonly DumpBeforeRollField = 'dumpBeforeRoll'
    private static readonly ReasonField = 'reason'

    public constructor(private readonly deps: ControlPlaneUpgradesDeps)
    {
    }

    /** The frontdoor control-plane components the self-upgrade action manages. */
    public Components(): readonly string[]
    {
        return [...ControlPlaneUpgrades.SupportedComponents]
    }

    /**
     * The per-component control-plane status the console read serves (GET /api/control-plane/components): for every
     * managed component, its recorded intent history newest first, the most recent intent, and the running-image digest
     * and health placeholders a host executor fills once enrolled. A pure read over the intent store — it records nothing
     * and reaches no host.
     */
    public ComponentStatuses(): readonly ControlPlaneComponentStatus[]
    {
        return ControlPlaneComponentStatuses.Project(this.Components(), this.deps.Store.List())
    }

    /**
     * The pending (non-terminal) orders for `components`, oldest first — what a co-located host executor pulls to act on.
     * An order is pending until an executor reports it to a retiring status (`Done`, `RolledBack`, `Failed`), so a
     * terminal report takes it out of the pull and a later pull does not return it again; because the roll is idempotent,
     * a half-reported order pulled again settles without re-rolling. Each is the record id the executor reports against,
     * the component the record names (cross-checked against the signed body), and the platform-signed envelope the
     * executor verifies — the unsigned record metadata (reason, publisher, status) is never on this surface. Components
     * the action does not manage contribute nothing.
     */
    public PendingOrders(components: readonly string[]): readonly ControlPlaneOrderWire[]
    {
        const C = ControlPlaneUpgrades
        const wanted = new Set(components.filter(component => C.SupportedComponents.has(component)))
        return this.deps.Store.List()
            .filter(intent => wanted.has(intent.component) && !C.Retired.has(intent.status))
            .sort(C.Oldest)
            .map(intent => ({ id: intent.id, component: intent.component, envelope: intent.envelope }))
    }

    /**
     * Validates and records a signed upgrade intent for `component` to the body's target digest/version. Refuses an
     * unknown component, a malformed body, a target not newer than the running version, a digest that does not match the
     * version on the registry, and an unreachable registry.
     */
    public async Upgrade(component: string, body: Record<string, unknown>, publishedBy: string, approvalId: string | null): Promise<ControlPlaneUpgradeIntent>
    {
        this.RequireSupported(component)
        this.RequireConfiguredSigner(component)
        const target = ControlPlaneUpgrades.ParseTarget(body, component)
        this.RequireNewerTarget(component, target)
        await this.RequireRegistryDigest(component, target)
        return this.Record(component, target, publishedBy, approvalId)
    }

    /**
     * Validates and records a signed rollback intent for `component` to a digest it is recorded to have run. Unlike an
     * upgrade, a rollback deliberately goes to an older image, so it does not apply the not-newer guard; instead it
     * refuses a target that is not a recorded previous running digest of the component (so a rollback only ever returns
     * the component to an image it actually ran), and the same digest-matches-the-registry and reachable-registry
     * guards. The signed order is a `MessageKind.ControlPlaneUpgrade` to the recorded previous digest — the one blessed
     * form — not a second kind; the executor applies it exactly as an upgrade.
     */
    public async Rollback(component: string, body: Record<string, unknown>, publishedBy: string, approvalId: string | null): Promise<ControlPlaneUpgradeIntent>
    {
        this.RequireSupported(component)
        this.RequireConfiguredSigner(component)
        const target = ControlPlaneUpgrades.ParseTarget(body, component)
        if (!this.PreviouslyRan(component, target.TargetDigest))
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.NotPreviouslyRun)
        }
        await this.RequireRegistryDigest(component, target)
        return this.Record(component, target, publishedBy, approvalId)
    }

    /**
     * Applies a host executor's lifecycle report to a recorded intent: its last-reported `status` and, when the executor
     * reports it, the image the component was running when the roll began (`runningDigest`) — the recorded previous
     * image a later manual rollback targets. A report for an unknown intent is refused. This is how the status read
     * stops showing the gated-off placeholders and reflects the roll an enrolled executor is driving.
     */
    public async Report(intentId: string, status: ControlPlaneIntentStatus, runningDigest?: string, reason?: string): Promise<ControlPlaneUpgradeIntent>
    {
        const existing = this.deps.Store.Get(intentId)
        if (existing === undefined)
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.UnknownIntent)
        }
        // A reason only ever arrives on a terminal failure (Failed / RolledBack); a successful report carries none and
        // keeps whatever was recorded (null on a clean roll), so the status read shows why a roll did not land.
        const updated: ControlPlaneUpgradeIntent = { ...existing, status, runningDigest: runningDigest ?? existing.runningDigest, failureReason: reason ?? existing.failureReason }
        await this.deps.Store.Put(updated)
        return updated
    }

    private RequireSupported(component: string): void
    {
        if (!ControlPlaneUpgrades.SupportedComponents.has(component))
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.UnknownComponent)
        }
    }

    /**
     * Refuses an order for a component whose signer is not configured — a remote component (the hive host-agent) whose
     * executor audience the console has not been given. Signing it would address the order to the wrong (default)
     * audience and record an order the remote executor silently rejects — exactly the quiet failure the self-upgrade
     * path must not produce. The frontdoor components always have their signer, so this only ever fires for a
     * misconfigured remote component.
     */
    private RequireConfiguredSigner(component: string): void
    {
        if (!this.deps.Signers.IsConfigured(component))
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.AudienceUnconfigured)
        }
    }

    /**
     * Refuses an upgrade that is not a move forward. When the console knows the component's running VERSION (platform-admin
     * embeds its own version in this image), the guard is the version order: the target must compare strictly newer, so an
     * upgrade never silently downgrades. For a component whose running version this console cannot know (platform-edge and
     * ledger do not embed their version in the admin image), there is no version to order against, so the guard falls to
     * the running DIGEST the executor last reported: the upgrade is refused only when it would re-apply the digest the
     * component is recorded to be running now. A genuine downgrade of such a component is the explicit rollback lever,
     * never a bare upgrade. Until a component has ever been rolled there is no recorded running digest, so its first
     * upgrade is allowed.
     */
    private RequireNewerTarget(component: string, target: ControlPlaneTarget): void
    {
        const running = this.deps.RunningVersions.RunningVersionOf(component)
        if (running !== undefined)
        {
            if (VersionOrder.Compare(target.TargetVersion, running) !== 1)
            {
                throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.NotNewer)
            }
            return
        }
        if (this.RunningDigestOf(component) === target.TargetDigest)
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.NotNewer)
        }
    }

    /** The index digest the component is recorded to be running now (the newest settled intent's image), or null when it
     *  has never been rolled — the same projection the status read serves, so the upgrade guard and the status agree. */
    private RunningDigestOf(component: string): string | null
    {
        const [status] = ControlPlaneComponentStatuses.Project([component], this.deps.Store.List())
        return status?.runningDigest ?? null
    }

    /** Resolves the target's digest on the registry and refuses a mismatch, an unresolved version, or an unreachable registry. */
    private async RequireRegistryDigest(component: string, target: ControlPlaneTarget): Promise<void>
    {
        const resolved = await this.ResolveDigest(component, target.TargetVersion)
        if (resolved !== target.TargetDigest)
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.DigestMismatch)
        }
    }

    private async ResolveDigest(component: string, version: string): Promise<string>
    {
        try
        {
            return await this.deps.Digests.DigestFor(component, version)
        }
        catch
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.RegistryUnavailable)
        }
    }

    /** Whether `digest` is recorded as a running image of `component` — a digest an executor reported it rolled from. */
    private PreviouslyRan(component: string, digest: string): boolean
    {
        return this.deps.Store.List().some(intent => intent.component === component && intent.runningDigest === digest)
    }

    private async Record(component: string, target: ControlPlaneTarget, publishedBy: string, approvalId: string | null): Promise<ControlPlaneUpgradeIntent>
    {
        const envelope = this.deps.Signers.For(component).Sign({ Component: component, TargetDigest: target.TargetDigest, TargetVersion: target.TargetVersion, DumpBeforeRoll: target.DumpBeforeRoll })
        const record: ControlPlaneUpgradeIntent = {
            id: this.NewId(),
            component,
            targetDigest: target.TargetDigest,
            targetVersion: target.TargetVersion,
            dumpBeforeRoll: target.DumpBeforeRoll,
            reason: target.Reason,
            publishedBy,
            approvalId,
            runningDigest: null,
            failureReason: null,
            issuedAt: envelope.IssuedAt.toISOString(),
            expiresAt: envelope.ExpiresAt.toISOString(),
            digest: envelope.Digest,
            envelope: envelope.ToJson(),
            status: ControlPlaneIntentStatus.Pending,
        }
        await this.deps.Store.Put(record)
        return record
    }

    /** Parses and validates the shared target fields of an upgrade or rollback body (digest, version, dump flag, reason). */
    private static ParseTarget(body: Record<string, unknown>, component: string): ControlPlaneTarget
    {
        const C = ControlPlaneUpgrades
        return {
            TargetDigest: C.RequireString(body[C.TargetDigestField], C.DigestPattern),
            TargetVersion: C.RequireString(body[C.TargetVersionField], C.VersionPattern),
            DumpBeforeRoll: C.DumpBeforeRollOf(body, component),
            Reason: C.RequireReason(body),
        }
    }

    private static DumpBeforeRollOf(body: Record<string, unknown>, component: string): boolean
    {
        const raw = body[ControlPlaneUpgrades.DumpBeforeRollField]
        if (raw === undefined)
        {
            // A stateful component (platform-admin, ledger) defaults to a pre-roll dump; a stateless one (platform-edge) to none.
            return ControlPlaneUpgrades.StatefulComponents.has(component)
        }
        if (typeof raw !== 'boolean')
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.Malformed)
        }
        return raw
    }

    private static RequireReason(body: Record<string, unknown>): string
    {
        const raw = body[ControlPlaneUpgrades.ReasonField]
        if (typeof raw !== 'string' || raw.trim().length === 0)
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.Malformed)
        }
        return raw.trim()
    }

    private static RequireString(raw: unknown, pattern: RegExp): string
    {
        if (typeof raw !== 'string' || !pattern.test(raw))
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.Malformed)
        }
        return raw
    }

    /** Oldest first: the earlier issue time wins, with the id as a stable tie-break for intents issued in the same instant. */
    private static Oldest(a: ControlPlaneUpgradeIntent, b: ControlPlaneUpgradeIntent): number
    {
        if (a.issuedAt !== b.issuedAt)
        {
            return a.issuedAt < b.issuedAt ? -1 : 1
        }
        return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)
    }

    private NewId(): string
    {
        const C = ControlPlaneUpgrades
        return C.IdPrefix + this.Base32(C.IdCharacters)
    }

    private Base32(characters: number): string
    {
        const C = ControlPlaneUpgrades
        const random = (this.deps.Random ?? (size => randomBytes(size)))(characters)
        return [...random].map(byte => C.IdAlphabet[byte & C.IdCharacterMask] as string).join('')
    }
}
