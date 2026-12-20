import { randomBytes } from 'node:crypto'
import { VersionOrder } from '../version-order.js'
import { ControlPlaneIntentKind, ControlPlaneIntentStatus, ControlPlaneUpgradeRefusal, ControlPlaneUpgradeRefusedError, type ControlPlaneIntentStore, type ControlPlaneUpgradeCore, type ControlPlaneUpgradeIntent } from './control-plane-upgrade-intent.js'
import { ControlPlaneComponentStatuses, type ControlPlaneComponentStatus } from './control-plane-component-status.js'
import type { ControlPlaneIntentSigner } from './control-plane-intent-signer.js'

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

/** What the signer, store and seams the service runs over are. */
export interface ControlPlaneUpgradesDeps
{
    Store: ControlPlaneIntentStore
    Signer: ControlPlaneIntentSigner
    Digests: IControlPlaneDigests
    RunningVersions: IRunningComponentVersions
    /** The clock (tests pin it); default the system clock. */
    Now?: () => Date
    /** The id/nonce random source (tests pin it); default crypto random. */
    Random?: (size: number) => Buffer
    /** How long a signed intent stands before it expires; default seven days (the standing-order default). */
    LifetimeMs?: number
}

/**
 * Builds and persists signed control-plane self-upgrade and rollback intents (the in-process half of Option A). It is
 * the governed action's doer: it validates the component and the target, refuses a non-newer target (an upgrade never
 * silently downgrades — rollback is the lever) and a digest that does not match the version on the registry, then
 * records a signed intent that a frontdoor host executor pulls, verifies and acts on. With no executor enrolled the
 * intent simply sits `pending` and nothing acts on it (the gated-off state). Nothing here reaches the host or any
 * deploy path — this half only mints the signed order.
 */
export class ControlPlaneUpgrades
{
    /** The only component the action manages for now (platform-admin first; edge/ledger follow once this is proven). */
    public static readonly PlatformAdminComponent = 'platform-admin'
    private static readonly SupportedComponents: ReadonlySet<string> = new Set([ControlPlaneUpgrades.PlatformAdminComponent])
    private static readonly IdPrefix = 'cpu'
    private static readonly IdCharacters = 12
    private static readonly IdAlphabet = 'abcdefghijklmnopqrstuvwxyz234567'
    private static readonly IdCharacterMask = 31
    private static readonly DefaultLifetimeMs = 7 * 86_400_000
    private static readonly DigestPattern = /^sha256:[0-9a-f]{64}$/
    private static readonly VersionPattern = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?$/
    private static readonly TargetDigestField = 'targetDigest'
    private static readonly TargetVersionField = 'targetVersion'
    private static readonly DumpBeforeRollField = 'dumpBeforeRoll'
    private static readonly ReasonField = 'reason'

    public constructor(private readonly deps: ControlPlaneUpgradesDeps)
    {
    }

    /** The frontdoor components the self-upgrade action manages (platform-admin only, for now). */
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
     * Validates and records a signed upgrade intent for `component` to the body's target digest/version. Refuses an
     * unknown component, a malformed body, a target not newer than the running version, a digest that does not match the
     * version on the registry, and an unreachable registry.
     */
    public async Upgrade(component: string, body: Record<string, unknown>, publishedBy: string, approvalId: string | null): Promise<ControlPlaneUpgradeIntent>
    {
        const C = ControlPlaneUpgrades
        const running = this.RequireSupported(component)
        const targetDigest = C.RequireString(body[C.TargetDigestField], C.DigestPattern)
        const targetVersion = C.RequireString(body[C.TargetVersionField], C.VersionPattern)
        const dumpBeforeRoll = C.DumpBeforeRollOf(body, component)
        const reason = C.RequireReason(body)
        if (VersionOrder.Compare(targetVersion, running) !== 1)
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.NotNewer)
        }
        const resolved = await this.ResolveDigest(component, targetVersion)
        if (resolved !== targetDigest)
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.DigestMismatch)
        }
        return this.Record(ControlPlaneIntentKind.Upgrade, component, targetDigest, targetVersion, dumpBeforeRoll, reason, publishedBy, approvalId)
    }

    /**
     * Validates and records a signed rollback intent for `component` (force back to the kept `.bak` image). No target or
     * newer-than check applies — rollback is the deliberate downgrade lever.
     */
    public async Rollback(component: string, body: Record<string, unknown>, publishedBy: string, approvalId: string | null): Promise<ControlPlaneUpgradeIntent>
    {
        const C = ControlPlaneUpgrades
        this.RequireSupported(component)
        const dumpBeforeRoll = C.DumpBeforeRollOf(body, component)
        const reason = C.RequireReason(body)
        return this.Record(ControlPlaneIntentKind.Rollback, component, null, null, dumpBeforeRoll, reason, publishedBy, approvalId)
    }

    private RequireSupported(component: string): string
    {
        const running = ControlPlaneUpgrades.SupportedComponents.has(component) ? this.deps.RunningVersions.RunningVersionOf(component) : undefined
        if (running === undefined)
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.UnknownComponent)
        }
        return running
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

    private async Record(kind: ControlPlaneIntentKind, component: string, targetDigest: string | null, targetVersion: string | null, dumpBeforeRoll: boolean, reason: string, publishedBy: string, approvalId: string | null): Promise<ControlPlaneUpgradeIntent>
    {
        const C = ControlPlaneUpgrades
        const now = (this.deps.Now ?? (() => new Date()))()
        const lifetimeMs = this.deps.LifetimeMs ?? C.DefaultLifetimeMs
        const core: ControlPlaneUpgradeCore = {
            id: this.NewId(),
            component,
            kind,
            targetDigest,
            targetVersion,
            dumpBeforeRoll,
            nonce: this.NewNonce(),
            issuedAt: now.toISOString(),
            expiresAt: new Date(now.getTime() + lifetimeMs).toISOString(),
            approvalId,
        }
        const signed = this.deps.Signer.Sign(core)
        const record: ControlPlaneUpgradeIntent = {
            ...core,
            reason,
            publishedBy,
            signed: signed.signed,
            digest: signed.digest,
            signature: signed.signature,
            signatureAlg: signed.signatureAlg,
            keyRef: signed.keyRef,
            status: ControlPlaneIntentStatus.Pending,
        }
        await this.deps.Store.Put(record)
        return record
    }

    private static DumpBeforeRollOf(body: Record<string, unknown>, component: string): boolean
    {
        const raw = body[ControlPlaneUpgrades.DumpBeforeRollField]
        if (raw === undefined)
        {
            // platform-admin is stateful, so its default is a pre-roll dump; stateless components default false once added.
            return component === ControlPlaneUpgrades.PlatformAdminComponent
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

    private NewId(): string
    {
        const C = ControlPlaneUpgrades
        return C.IdPrefix + this.Base32(C.IdCharacters)
    }

    private NewNonce(): string
    {
        return this.Base32(ControlPlaneUpgrades.IdCharacters)
    }

    private Base32(characters: number): string
    {
        const C = ControlPlaneUpgrades
        const random = (this.deps.Random ?? (size => randomBytes(size)))(characters)
        return [...random].map(byte => C.IdAlphabet[byte & C.IdCharacterMask] as string).join('')
    }
}
