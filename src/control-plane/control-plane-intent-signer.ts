import { ControlPlaneUpgrade, EnvelopeSigner, MessageKind, Participant, SigningKeyPair, SystemProtocolClock, type ControlPlaneUpgradeOptions, type IProtocolClock, type SignedEnvelope, type SigningPublicKey } from '@pragmatic-tech-ai/pragmatic-hive-protocol'

/**
 * Signs a control-plane self-upgrade order as the platform, addressed to the frontdoor host executor, as a
 * `MessageKind.ControlPlaneUpgrade` envelope under the platform signing key — the trust root every agent already
 * verifies against. The executor pulls the envelope and verifies it with the same `EnvelopeVerifier` the host agent
 * uses: the trust-root signature and the Host audience bind the order to this host; the pinned target digest makes the
 * roll exact; the kind's Standing freshness and the nonce ledger keep a captured order from being replayed. There is no
 * detached signature and no canonical-JSON scheme of its own — the signed envelope is the one blessed, shared form.
 */
export class ControlPlaneIntentSigner
{
    /** The platform is the only role that may issue a control-plane upgrade order. */
    private static readonly Issuer = Participant.Platform
    private static readonly Kind = MessageKind.ControlPlaneUpgrade
    private readonly signer: EnvelopeSigner

    public constructor(private readonly key: SigningKeyPair, public readonly Audience: Participant, private readonly clock: IProtocolClock)
    {
        this.signer = new EnvelopeSigner(key, ControlPlaneIntentSigner.Issuer, clock)
    }

    /** Builds a signer from the platform signing key's private PEM and the id of the host executor the order addresses. */
    public static FromPrivatePem(privatePem: string, hostId: string, clock: IProtocolClock = new SystemProtocolClock()): ControlPlaneIntentSigner
    {
        return new ControlPlaneIntentSigner(SigningKeyPair.FromPrivatePem(privatePem), Participant.Host(hostId), clock)
    }

    /** The platform trust root's public half — the key an executor (or a test) verifies the order under. */
    public get PublicKey(): SigningPublicKey
    {
        return this.key.PublicKey
    }

    /** Signs `target` as an upgrade order to the host executor, issued now, returning the trust-root-signed envelope. */
    public Sign(target: ControlPlaneUpgradeOptions): SignedEnvelope
    {
        const order = ControlPlaneUpgrade.Create(target, this.clock.Now())
        return this.signer.Sign(ControlPlaneIntentSigner.Kind, this.Audience, order)
    }
}

/**
 * Resolves the signer — and so the host-executor audience — a component's upgrade order is signed under. The co-located
 * frontdoor components (platform-admin, platform-edge, ledger) share one executor on the frontdoor VPS and so one
 * audience; the hive-laptop `host-agent` is rolled by a separate executor on another machine and must be addressed to
 * its own audience, or the hive executor (verifying `Self = Participant.Host(hive-laptop)`) would reject an order signed
 * for the frontdoor. One platform signing key underlies every signer — only the audience differs per component.
 */
export interface IControlPlaneSigners
{
    /** The signer for `component`'s order; its audience is the host executor that component is rolled by. The caller must
     *  first confirm the component is configured (IsConfigured): a component whose order must be addressed to a remote
     *  executor whose audience has not been configured has no correct signer, and For then falls back to the default
     *  audience, which that executor would reject. */
    For(component: string): ControlPlaneIntentSigner
    /** Whether `component` has a correctly-addressed signer: true for the co-located frontdoor components (they share the
     *  default audience) and for a remote component whose executor audience has been configured; false for a remote
     *  component still missing its audience, so an order for it could only be signed for the wrong one. */
    IsConfigured(component: string): boolean
}

/**
 * A default signer (the co-located frontdoor executor's audience) with per-component overrides — `host-agent` to the
 * hive executor's audience. A component with no override is signed under the fallback, so a frontdoor component keeps
 * the frontdoor audience and only the explicitly-overridden components are addressed elsewhere.
 *
 * Some components MUST be addressed to a remote executor and so must not fall back to the default audience: they are
 * listed in `requiresOverride` and are configured only once their override is present. `IsConfigured` reports this, so
 * the service refuses to mint an order for a remote component whose audience the console has not been given — rather
 * than signing it for the wrong (default) audience and recording an order the remote executor would silently reject.
 */
export class ControlPlaneSigners implements IControlPlaneSigners
{
    public constructor(private readonly fallback: ControlPlaneIntentSigner, private readonly overrides: ReadonlyMap<string, ControlPlaneIntentSigner> = new Map(), private readonly requiresOverride: ReadonlySet<string> = new Set())
    {
    }

    public For(component: string): ControlPlaneIntentSigner
    {
        return this.overrides.get(component) ?? this.fallback
    }

    public IsConfigured(component: string): boolean
    {
        return !this.requiresOverride.has(component) || this.overrides.has(component)
    }
}
