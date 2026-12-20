import { JsonRecordStore, type IRecordMap } from '../tenant-plane/index.js'

/** What a control-plane intent asks the frontdoor host executor to do. */
export enum ControlPlaneIntentKind
{
    /** Roll the named component to a target index digest (dump → swap → restart → health-gate → rollback-on-fail). */
    Upgrade = 'upgrade',
    /** Force the named component back to its kept `.bak` image (the manual downgrade lever). */
    Rollback = 'rollback',
}

/**
 * The lifecycle the host executor reports back over the signed channel (C3.4/C5.1). `pending` is where every intent
 * starts; with no executor enrolled it stays there (the gated-off state) and nothing acts on it.
 */
export enum ControlPlaneIntentStatus
{
    Pending = 'pending',
    Dumping = 'dumping',
    Swapping = 'swapping',
    Restarting = 'restarting',
    Healthy = 'healthy',
    Done = 'done',
    RolledBack = 'rolled-back',
    Failed = 'failed',
}

/**
 * The security-relevant core of a control-plane self-upgrade intent — the exact bytes signed under the platform signing
 * key (serialized canonically by the signer). The host executor verifies this before acting, so every field it trusts
 * lives here; mutable metadata (status, reason, who published it) is kept out of the signed core.
 */
export type ControlPlaneUpgradeCore =
{
    id: string
    component: string
    kind: ControlPlaneIntentKind
    /** The target index digest (`sha256:<64 hex>`) for an upgrade; null for a rollback (the `.bak` is the target). */
    targetDigest: string | null
    /** The release version the target digest belongs to for an upgrade; null for a rollback. */
    targetVersion: string | null
    /** Whether the executor takes a pre-roll Postgres dump before swapping (default true for stateful components). */
    dumpBeforeRoll: boolean
    /** A fresh random nonce, so two identical requests are two distinct signed intents. */
    nonce: string
    issuedAt: string
    expiresAt: string
    /** The approval this intent was redeemed under, when it was gated (Supervised); null for a direct operator call. */
    approvalId: string | null
}

/**
 * One signed control-plane self-upgrade (or rollback) intent for one frontdoor component, kept until a host executor
 * pulls, verifies and reports on it. It carries the signed core, the canonical wire text that was signed (`signed`,
 * served verbatim to the executor's pulls) and its digest, the detached signature under the platform signing key, the
 * unsigned metadata (reason, who published it), and the status the executor last reported.
 */
export type ControlPlaneUpgradeIntent = ControlPlaneUpgradeCore &
{
    /** The operator's stated reason (unsigned metadata; shown in the approval preview and the activity log). */
    reason: string
    /** `operator:<email>` or `agent:<id>` — who invoked the action. */
    publishedBy: string
    /** The canonical JSON of the core, exactly as signed and served to the executor. */
    signed: string
    /** `sha256:<hex>` of `signed`. */
    digest: string
    /** The detached signature of `signed`, base64. */
    signature: string
    /** The signature algorithm (`ed25519`). */
    signatureAlg: string
    /** The platform signing-key reference the signature was made under (the trust root the executor verifies against). */
    keyRef: string
    status: ControlPlaneIntentStatus
}

/** The `control_plane_intents` registry: each frontdoor component's signed self-upgrade intents. */
export class ControlPlaneIntentStore extends JsonRecordStore<ControlPlaneUpgradeIntent>
{
    public static readonly RootKey = 'controlPlaneIntents'

    public constructor(location: string | IRecordMap<ControlPlaneUpgradeIntent>)
    {
        super(location, ControlPlaneIntentStore.RootKey)
    }
}

/** The codes a control-plane upgrade or rollback request refuses with. */
export enum ControlPlaneUpgradeRefusal
{
    /** The component is not one the action manages yet (platform-admin only, for now). */
    UnknownComponent = 'unknown-component',
    /** A field is missing or not the shape the action requires. */
    Malformed = 'malformed',
    /** The target version is not newer than the running one — an upgrade never silently downgrades (rollback is the lever). */
    NotNewer = 'not-newer',
    /** The target digest does not match the version's index digest on the registry. */
    DigestMismatch = 'digest-mismatch',
    /** The registry could not be reached to resolve the target version's digest. */
    RegistryUnavailable = 'registry-unavailable',
}

/** A control-plane request refused with a code; the route answers its HTTP status. */
export class ControlPlaneUpgradeRefusedError extends Error
{
    private static readonly ErrorName = 'ControlPlaneUpgradeRefusedError'
    private static readonly Texts: Readonly<Record<ControlPlaneUpgradeRefusal, string>> = {
        [ControlPlaneUpgradeRefusal.UnknownComponent]: 'This control-plane component is not managed by the self-upgrade action.',
        [ControlPlaneUpgradeRefusal.Malformed]: 'The upgrade request is not valid.',
        [ControlPlaneUpgradeRefusal.NotNewer]: 'The target version is not newer than the running one; use rollback to go back.',
        [ControlPlaneUpgradeRefusal.DigestMismatch]: 'The target digest does not match the version on the registry.',
        [ControlPlaneUpgradeRefusal.RegistryUnavailable]: 'The registry could not be reached to resolve the target version.',
    }
    private static readonly Statuses: Readonly<Record<ControlPlaneUpgradeRefusal, number>> = {
        [ControlPlaneUpgradeRefusal.UnknownComponent]: 400,
        [ControlPlaneUpgradeRefusal.Malformed]: 400,
        [ControlPlaneUpgradeRefusal.NotNewer]: 409,
        [ControlPlaneUpgradeRefusal.DigestMismatch]: 409,
        [ControlPlaneUpgradeRefusal.RegistryUnavailable]: 502,
    }

    /** The HTTP status this refusal answers with. */
    public get Status(): number
    {
        return ControlPlaneUpgradeRefusedError.Statuses[this.Code]
    }

    public constructor(public readonly Code: ControlPlaneUpgradeRefusal)
    {
        super(ControlPlaneUpgradeRefusedError.Texts[Code])
        this.name = ControlPlaneUpgradeRefusedError.ErrorName
    }
}
