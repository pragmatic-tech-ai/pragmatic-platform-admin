import { AgentExchangeRefusal, ConsoleAdvert, ConsoleAdvertAccepted, ConsoleDomainVerified, ConsoleDomainVerify, DomainVerificationAnswer as ProtocolAnswer, MessageKind, ParticipantRole, type DomainVerificationAnswerJson, type IBodyDecoder, type VerifiedMessage } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import type { DomainVerificationAnswer } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import type { ConsoleAdvertReceiver } from '../console-advert-receiver.js'
import { PlatformHiveRecords } from '../platform-records.js'
import type { IReportingHives } from './hive-report-handler.js'
import { AgentAnswer, AgentExchangeRefusedError, type IAgentMessageHandler } from './platform-agent-exchange.js'

/** What both console handlers share: the hive behind the verified issuer, and a verification answer in the protocol's shape. */
class ConsoleAdvertMapping
{
    /** The protocol's closed shapes list every member, so an absent optional travels as null. */
    public static readonly NoValue = null

    /** The hive behind the VERIFIED signed identity (never anything in the body); refused `hive-gone` when unknown or left. */
    public static HiveIdOf(hives: IReportingHives, issuerId: string): string
    {
        const hive = hives.GetHive(issuerId)
        if (hive === undefined || PlatformHiveRecords.HasLeft(hive))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.HiveGone)
        }
        return hive.id
    }

    public static AnswerOf(answer: DomainVerificationAnswer): DomainVerificationAnswerJson
    {
        return ProtocolAnswer.Parse({
            Domain: answer.domain,
            Token: answer.token,
            Verified: answer.verified,
            State: answer.state,
            LastCheckedAt: answer.lastCheckedAt ?? ConsoleAdvertMapping.NoValue,
        }).ToJson()
    }
}

/**
 * A Hosted hive's signed console advert: the hive is the VERIFIED signed issuer (its `hv...` id); the body names none. The
 * receiver validates and stores the advert; the answer carries the refused domains, the Owner reset and each domain's verification.
 */
export class ConsoleAdvertHandler implements IAgentMessageHandler<ConsoleAdvert>
{
    public readonly Kind = MessageKind.ConsoleAdvert
    public readonly Issuer = ParticipantRole.Hive
    public readonly Decoder: IBodyDecoder<ConsoleAdvert> = ConsoleAdvert

    public constructor(private readonly hives: IReportingHives, private readonly adverts: ConsoleAdvertReceiver)
    {
    }

    public async Handle(message: VerifiedMessage<ConsoleAdvert>): Promise<AgentAnswer | null>
    {
        const hiveId = ConsoleAdvertMapping.HiveIdOf(this.hives, message.Issuer.Id)
        const outcome = await this.adverts.Receive(hiveId, {
            consoleUrl: message.Body.ConsoleUrl,
            fingerprints: [...message.Body.Fingerprints],
            emailDomains: [...message.Body.EmailDomains],
        })
        return new AgentAnswer(MessageKind.ConsoleAdvertAccepted, ConsoleAdvertAccepted.Parse({
            RefusedEmailDomains: outcome.refusedEmailDomains,
            OwnerResetAt: outcome.ownerResetAt ?? ConsoleAdvertMapping.NoValue,
            DomainVerifications: outcome.domainVerifications === undefined ? ConsoleAdvertMapping.NoValue : outcome.domainVerifications.map(answer => ConsoleAdvertMapping.AnswerOf(answer)),
        }))
    }
}

/** A Hosted hive's signed request to check one claimed domain's TXT record now; keyed on the verified issuer, like the advert. */
export class ConsoleDomainVerifyHandler implements IAgentMessageHandler<ConsoleDomainVerify>
{
    public readonly Kind = MessageKind.ConsoleDomainVerify
    public readonly Issuer = ParticipantRole.Hive
    public readonly Decoder: IBodyDecoder<ConsoleDomainVerify> = ConsoleDomainVerify

    public constructor(private readonly hives: IReportingHives, private readonly adverts: ConsoleAdvertReceiver)
    {
    }

    public async Handle(message: VerifiedMessage<ConsoleDomainVerify>): Promise<AgentAnswer | null>
    {
        const hiveId = ConsoleAdvertMapping.HiveIdOf(this.hives, message.Issuer.Id)
        const answer = await this.adverts.VerifyDomain(hiveId, { domain: message.Body.Domain })
        return new AgentAnswer(MessageKind.ConsoleDomainVerified, ConsoleDomainVerified.Parse({ Verification: ConsoleAdvertMapping.AnswerOf(answer) }))
    }
}
