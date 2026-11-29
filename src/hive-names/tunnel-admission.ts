import { AgentExchangeRefusal, MessageKind, ParticipantRole, TunnelHello, type IBodyDecoder, type SignedEnvelope, type VerifiedMessage } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { AgentExchangeRefusedError } from '../hive-channel/platform-agent-exchange.js'
import type { HiveNameBook } from './hive-names.js'

/** Verifying an agent's envelope under its registered key with the nonce claimed once (PlatformAgentExchange). */
export interface IEnvelopeVerification
{
    Verify<T>(request: SignedEnvelope, kind: MessageKind, decoder: IBodyDecoder<T>): Promise<VerifiedMessage<T>>
}

/**
 * Admits an agent's tunnel (C5.2): the signed `TunnelHello` the edge relayed is verified like any agent message (kind
 * table, the issuer's registered key, freshness, the nonce claimed once) and the names it asks for must all be names the
 * platform's records give that issuer: a relayed hive its console and sign-in names, a host the names of the hives
 * placed on it. A hello naming anyone else's name is refused whole (`mismatch`), so a hijack attempt is loud and admits
 * nothing. The answer is the names to relay to that tunnel; the edge admits exactly these.
 */
export class TunnelAdmission
{
    public constructor(private readonly verifier: IEnvelopeVerification, private readonly names: HiveNameBook)
    {
    }

    public async Admit(envelope: SignedEnvelope): Promise<readonly string[]>
    {
        const hello = (await this.verifier.Verify(envelope, MessageKind.TunnelHello, TunnelHello)).Body
        const issuer = envelope.Issuer
        const allowed = new Set(issuer.Role === ParticipantRole.Host ? this.names.NamesForHostTunnel(issuer.Id) : this.names.NamesForHiveTunnel(issuer.Id))
        if (hello.Names.length === 0 || !hello.Names.every(name => allowed.has(name)))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
        }
        return hello.Names
    }
}
