import { ControlPlaneUpgrade, EnvelopeVerifier, InMemoryNonceLedger, KeyDirectory, MessageKind, Participant, SignedEnvelope, SigningPublicKey, SystemProtocolClock, type IProtocolClock, type SignedEnvelopeJson, type VerifiedMessage } from '@pragmatic-tech-ai/pragmatic-hive-protocol'

/**
 * The host executor's verify side: it accepts a self-upgrade order only when it is a `MessageKind.ControlPlaneUpgrade`
 * envelope signed by the platform trust root and addressed to this host. This is the same `EnvelopeVerifier` the host
 * agent uses (C5.1) — the one signing model across the platform: the trust-root signature proves the order came from
 * the platform, the Host audience binds it to this executor's host, the kind's Standing freshness and the nonce ledger
 * keep a captured order from being replayed, and the body decodes strictly to a `ControlPlaneUpgrade`. The executor
 * holds only the platform's public signing key; it never trusts an unsigned or mis-signed order, and so it never rolls
 * the control plane on anything but a verified platform order.
 */
export class ControlPlaneOrderVerifier
{
    /** The platform is the only role that may issue a control-plane upgrade order; the executor trusts its key alone. */
    private static readonly Issuer = Participant.Platform
    private static readonly Kind = MessageKind.ControlPlaneUpgrade
    private readonly verifier: EnvelopeVerifier

    public constructor(trustRoot: SigningPublicKey, hostId: string, clock: IProtocolClock = new SystemProtocolClock())
    {
        this.verifier = new EnvelopeVerifier({
            Self: Participant.Host(hostId),
            Keys: new KeyDirectory().Add(ControlPlaneOrderVerifier.Issuer, trustRoot),
            Nonces: new InMemoryNonceLedger(clock),
            Clock: clock,
        })
    }

    /** Builds a verifier for `hostId` that trusts the platform under the public signing key in `trustRootPem`. */
    public static FromPublicPem(trustRootPem: string, hostId: string, clock: IProtocolClock = new SystemProtocolClock()): ControlPlaneOrderVerifier
    {
        return new ControlPlaneOrderVerifier(SigningPublicKey.FromPem(trustRootPem), hostId, clock)
    }

    /**
     * Verifies a stored signed order's envelope bytes and returns the decoded upgrade order. Throws a
     * `ProtocolVerificationError` on any failure (wrong kind, issuer, audience, key, signature, freshness, replay, or a
     * malformed body) — the executor acts only on what this returns. An order is accepted at most once: the nonce
     * ledger claims it, so a second verify of the same envelope is refused as a replay.
     */
    public async Verify(envelope: SignedEnvelopeJson): Promise<VerifiedMessage<ControlPlaneUpgrade>>
    {
        return this.verifier.Verify(SignedEnvelope.Parse(envelope), ControlPlaneOrderVerifier.Kind, ControlPlaneUpgrade)
    }
}
