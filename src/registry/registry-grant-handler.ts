import {
    AgentExchangeRefusal, MessageKind, ParticipantRole, RegistryGrant, RegistryGrantRequest,
    type IBodyDecoder, type IProtocolClock, type VerifiedMessage,
} from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { AgentAnswer, AgentExchangeRefusedError, type IAgentMessageHandler } from '../hive-channel/platform-agent-exchange.js'
import { PlatformHiveRecords, type PlatformHiveRecord } from '../platform-records.js'
import type { IRegistryHives } from './registry-authorizer.js'

/**
 * A hive's `RegistryGrantRequest` (C3.5): answers a `RegistryGrant`, signed under the platform signing key (the trust
 * root the hive adopted), valid for 24 hours, naming the asking hive. A hive that has left gets `hive-gone`. A revoked
 * hive gets no grant: the request is acknowledged without an answer (the agent keeps running what it has and stops
 * renewing), so a revocation is not an error the hive can read a reason from.
 */
export class RegistryGrantHandler implements IAgentMessageHandler<RegistryGrantRequest>
{
    public readonly Kind = MessageKind.RegistryGrantRequest
    public readonly Issuer = ParticipantRole.Hive
    public readonly Decoder: IBodyDecoder<RegistryGrantRequest> = RegistryGrantRequest

    public constructor(private readonly hives: IRegistryHives, private readonly clock: IProtocolClock)
    {
    }

    public async Handle(message: VerifiedMessage<RegistryGrantRequest>): Promise<AgentAnswer | null>
    {
        const hive = this.hives.GetHive(message.Issuer.Id) as PlatformHiveRecord | undefined
        if (hive === undefined || PlatformHiveRecords.HasLeft(hive))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.HiveGone)
        }
        if (hive.registryRevoked === true)
        {
            return null
        }
        return new AgentAnswer(MessageKind.RegistryGrant, RegistryGrant.Issue(hive.id, this.clock.Now()))
    }
}
