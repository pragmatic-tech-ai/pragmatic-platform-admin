import type { SignedEnvelopeJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { JsonRecordStore, type IRecordMap } from '../tenant-plane/index.js'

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
 * One signed control-plane self-upgrade intent for one frontdoor component, kept until a host executor pulls, verifies
 * and reports on it. The authority over what the executor acts on is the signed `MessageKind.ControlPlaneUpgrade`
 * `envelope`: the platform trust root signs it, the Host audience binds it to this host, and it alone carries the
 * component, the pinned target digest/version, the dump flag, the issue time, the expiry and the nonce. Everything else
 * here is unsigned record metadata — the id, the stated reason, who published it, the approval it was redeemed under,
 * the lifecycle status the executor last reported, and the running image digest an executor reports (`runningDigest`)
 * so a later manual rollback can target the previous image. `issuedAt`, `expiresAt` and `digest` are denormalized from
 * the envelope for the status read's ordering and display; the envelope bytes themselves are the executor's to verify,
 * never the console's status surface to echo.
 */
export type ControlPlaneUpgradeIntent =
{
    id: string
    component: string
    /** The target index digest (`sha256:<64 hex>`) the component must end on. */
    targetDigest: string
    /** The release version the target digest publishes as. */
    targetVersion: string
    /** Whether the executor takes a pre-roll Postgres dump before swapping (default true for stateful components). */
    dumpBeforeRoll: boolean
    /** The operator's stated reason (unsigned metadata; shown in the approval preview and the activity log). */
    reason: string
    /** `operator:<email>` or `agent:<id>` — who invoked the action. */
    publishedBy: string
    /** The approval this intent was redeemed under, when it was gated (Supervised); null for a direct operator call. */
    approvalId: string | null
    /** The index digest the component was running when the executor rolled it; null until a host executor reports it. */
    runningDigest: string | null
    /** Why the roll did not land, set only on a terminal failure (`Failed`/`RolledBack`) — the step and host error the
     *  executor reported; null on a pending, in-flight or cleanly completed intent. */
    failureReason: string | null
    issuedAt: string
    expiresAt: string
    /** `sha256:<hex>` content digest of the signed envelope (safe to show; the envelope bytes stay with the executor). */
    digest: string
    /** The trust-root-signed `MessageKind.ControlPlaneUpgrade` envelope the host executor pulls and verifies. */
    envelope: SignedEnvelopeJson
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
    /** A rollback target is not a digest this component is recorded to have run (rollback only ever goes back to a known image). */
    NotPreviouslyRun = 'not-previously-run',
    /** A report named an intent that is not in the registry. */
    UnknownIntent = 'unknown-intent',
    /** The component is rolled by a remote executor whose audience the admin has not been configured with, so an order
     *  for it could only be signed for the wrong audience (the executor would reject it). Minting is refused rather than
     *  recording an order that can never be served — the quiet-failure guard for the hive host-agent. */
    AudienceUnconfigured = 'audience-unconfigured',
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
        [ControlPlaneUpgradeRefusal.NotPreviouslyRun]: 'The rollback target is not a digest this component is recorded to have run.',
        [ControlPlaneUpgradeRefusal.UnknownIntent]: 'No control-plane intent with that id is recorded.',
        [ControlPlaneUpgradeRefusal.AudienceUnconfigured]: 'This component is rolled by a remote executor whose audience is not configured on the console; an order cannot be addressed to it.',
    }
    private static readonly Statuses: Readonly<Record<ControlPlaneUpgradeRefusal, number>> = {
        [ControlPlaneUpgradeRefusal.UnknownComponent]: 400,
        [ControlPlaneUpgradeRefusal.Malformed]: 400,
        [ControlPlaneUpgradeRefusal.NotNewer]: 409,
        [ControlPlaneUpgradeRefusal.DigestMismatch]: 409,
        [ControlPlaneUpgradeRefusal.RegistryUnavailable]: 502,
        [ControlPlaneUpgradeRefusal.NotPreviouslyRun]: 409,
        [ControlPlaneUpgradeRefusal.UnknownIntent]: 404,
        [ControlPlaneUpgradeRefusal.AudienceUnconfigured]: 409,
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
