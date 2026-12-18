import {
    AgentExchangeRefusal, MessageKind, ParentLinkGrant, ParentLinkRequest, ParticipantRole,
    type IBodyDecoder, type IProtocolClock, type VerifiedMessage,
} from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { AgentAnswer, AgentExchangeRefusedError, type IAgentMessageHandler } from '../hive-channel/platform-agent-exchange.js'
import { PlatformHiveRecords, type PlatformHiveRecord } from '../platform-records.js'
import type { IRegistryHives } from '../registry/registry-authorizer.js'
import type { IParentLinks } from './parent-links.js'

/**
 * A hive's `ParentLinkRequest` (T-B5): answers a `ParentLinkGrant`, signed under the platform signing key (the trust
 * root the hive adopted), valid for 24 hours, naming the asking hive and carrying its tenant realm's parent link (the
 * org parent issuer, the broker client id/secret, the operator group). A hive that has left gets `hive-gone`. A tenant
 * with no parent link (local-only) gets no answer: the request is acknowledged without a grant, exactly as a revoked
 * registry request is, so the hive's seeder leaves the realm on its local accounts and keeps renewing in case a link is
 * provisioned later.
 */
export class ParentLinkGrantHandler implements IAgentMessageHandler<ParentLinkRequest>
{
    public readonly Kind = MessageKind.ParentLinkRequest
    public readonly Issuer = ParticipantRole.Hive
    public readonly Decoder: IBodyDecoder<ParentLinkRequest> = ParentLinkRequest

    public constructor(private readonly hives: IRegistryHives, private readonly links: IParentLinks, private readonly clock: IProtocolClock)
    {
    }

    public async Handle(message: VerifiedMessage<ParentLinkRequest>): Promise<AgentAnswer | null>
    {
        const hive = this.hives.GetHive(message.Issuer.Id) as PlatformHiveRecord | undefined
        if (hive === undefined || PlatformHiveRecords.HasLeft(hive))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.HiveGone)
        }
        const link = await this.links.ForHive(hive.id)
        if (link === null)
        {
            return null
        }
        return new AgentAnswer(MessageKind.ParentLinkGrant, ParentLinkGrant.Issue(hive.id, link, this.clock.Now()))
    }
}
