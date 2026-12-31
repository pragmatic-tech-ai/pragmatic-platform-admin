import { type ObjectKind } from '@pragmatic-tech-ai/pragmatic-app-host'

/**
 * The capability model (north-star phase 1): a deployable DECLARES the platform seams it needs, a provider
 * PROCURES and reconciles each one idempotently, and the status is observable. This file is the contract —
 * the cloud-agnostic port a provider implements and the status value it reports. It mirrors the shapes the
 * platform already uses for its wrappers (the realm/identity port + per-target adapter + registry pattern)
 * and the Helm/intent idempotent-outcome model (requested → procuring → ready → failed).
 *
 * This increment lands the contract and its registry only; real providers and the deploy-routing cutover
 * (retiring the `template.id === pragmatic-env` fork) follow as separate increments.
 */

/** A named platform seam a deployable opts into. The same set `TemplateCapability` already declares, promoted
 *  here to the routing key a provider is resolved by. */
export enum CapabilityKind
{
    Identity = 'identity',
    Ingress = 'ingress',
    Graph = 'graph',
    Persistence = 'persistence',
    Egress = 'egress',
}

/** How one capability stands after a procure/reconcile pass. Mirrors HelmRollout / IntentProgress: a rich
 *  internal outcome maps down to this narrow status, and a `Procuring` result is retried on the next pass,
 *  exactly as `IntentProgress.Applying` is. */
export enum CapabilityState
{
    Requested = 'requested',
    Procuring = 'procuring',
    Ready = 'ready',
    Failed = 'failed',
}

/** Fixed failure codes — the IntentFailure discipline, no free-text reason travels. Extended per kind as
 *  real providers need finer codes. */
export enum CapabilityFailure
{
    SettingsInvalid = 'settings-invalid',
    TargetUnavailable = 'target-unavailable',
    ProcureFailed = 'procure-failed',
    NotReady = 'not-ready',
}

/** What a deployable declares for one capability: the kind plus the kind-specific settings a provider needs
 *  to procure it (a host for ingress, a store class for persistence, a realm for identity, …). Settings are a
 *  closed string map, validated per kind by the provider before anything is procured. */
export interface CapabilityDeclaration
{
    readonly Kind: CapabilityKind
    readonly Settings: Readonly<Record<string, string>>
}

/** The object a capability is procured FOR: the governed object whose tags gate the procurement and whose
 *  realm/location selects the per-target adapter. Its `Kind` reuses the governance ObjectKind so a procurement
 *  is a governance point over the very object it names. */
export interface CapabilityTarget
{
    readonly Kind: ObjectKind
    readonly Id: string
    readonly Realm?: string
    readonly Location?: string
}

/**
 * The status of one capability on a target: an immutable value object. Invariant (enforced by the factories):
 * `Failure` is non-null if and only if `State` is `Failed` — the same shape as `IntentStatus.Of` /
 * `FailedWith`.
 */
export class CapabilityStatus
{
    private constructor(
        public readonly Kind: CapabilityKind,
        public readonly State: CapabilityState,
        public readonly Failure: CapabilityFailure | null)
    {
    }

    /** A non-failed status (requested / procuring / ready). */
    public static Of(kind: CapabilityKind, state: CapabilityState): CapabilityStatus
    {
        if (state === CapabilityState.Failed)
        {
            throw new Error(CapabilityStatus.FailedNeedsCodeMessage)
        }
        return new CapabilityStatus(kind, state, null)
    }

    /** A failed status carrying a fixed failure code. */
    public static FailedWith(kind: CapabilityKind, failure: CapabilityFailure): CapabilityStatus
    {
        return new CapabilityStatus(kind, CapabilityState.Failed, failure)
    }

    private static readonly FailedNeedsCodeMessage = 'a Failed capability status must carry a CapabilityFailure code; use FailedWith'
}

/**
 * The cloud-agnostic port one provider implements for its `CapabilityKind`. The verbs are the platform's
 * established ones: `Procure` is the idempotent apply (the Upsert / UpgradeInstall precedent — a second call
 * with the same declaration changes nothing), `Status` is the readiness read (the Verify precedent), and
 * `Teardown` is the idempotent delete (the Uninstall / DeleteRecordByName precedent — done when gone, also
 * when it was never there).
 */
export interface ICapabilityProvider
{
    readonly Kind: CapabilityKind
    Procure(declaration: CapabilityDeclaration, target: CapabilityTarget): Promise<CapabilityStatus>
    Status(target: CapabilityTarget): Promise<CapabilityStatus>
    Teardown(target: CapabilityTarget): Promise<void>
}

/**
 * Resolves the provider for a `(kind, target)`. One provider per kind in this increment; `target` is carried
 * so a later increment can select a per-target adapter without changing the seam. A kind with no registered
 * provider fails closed (`CapabilityProviderUnavailableError`) — a capability is never silently skipped.
 */
export interface ICapabilityProviderRegistry
{
    ProviderFor(kind: CapabilityKind, target: CapabilityTarget): ICapabilityProvider
}

/** Raised when no provider is registered for a declared capability kind — the fail-closed path. */
export class CapabilityProviderUnavailableError extends Error
{
    public constructor(public readonly Kind: CapabilityKind)
    {
        super(CapabilityProviderUnavailableError.MessageFor(Kind))
        this.name = CapabilityProviderUnavailableError.Name
    }

    private static readonly Name = 'CapabilityProviderUnavailableError'

    private static MessageFor(kind: CapabilityKind): string
    {
        return 'no capability provider is registered for kind: ' + kind
    }
}
