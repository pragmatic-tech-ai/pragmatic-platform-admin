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
