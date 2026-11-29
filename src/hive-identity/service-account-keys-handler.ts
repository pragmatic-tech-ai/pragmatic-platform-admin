import { AgentExchangeRefusal, MessageKind, ParticipantRole, ServiceAccountKeys, type IBodyDecoder, type VerifiedMessage } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { PlatformHiveRecords } from '../platform-records.js'
import { AgentExchangeRefusedError, type AgentAnswer, type IAgentMessageHandler } from '../hive-channel/platform-agent-exchange.js'
import type { IReportingHives } from '../hive-channel/hive-report-handler.js'
import { ServiceAccountIssuerRefusedError, type ServiceAccountIssuers } from './service-account-issuers.js'

/**
 * A Hosted hive's signed service-account key set (`hive.service-account-keys`): verified against the hive's registered
 * key, then kept for the hive's own issuer path only (ServiceAccountIssuers). A hive its customer left is refused
 * `hive-gone`; a hive that is not Hosted has no issuer on the platform (`unsupported-kind`); an issuer that is not the
 * hive's own is refused `mismatch`. Acknowledged with no answer (204).
 */
export class ServiceAccountKeysHandler implements IAgentMessageHandler<ServiceAccountKeys>
{
    public readonly Kind = MessageKind.ServiceAccountKeys
    public readonly Issuer = ParticipantRole.Hive
    public readonly Decoder: IBodyDecoder<ServiceAccountKeys> = ServiceAccountKeys

    public constructor(private readonly hives: IReportingHives, private readonly issuers: ServiceAccountIssuers)
    {
    }

    public async Handle(message: VerifiedMessage<ServiceAccountKeys>): Promise<AgentAnswer | null>
    {
        const hive = this.hives.GetHive(message.Issuer.Id)
        if (hive === undefined || PlatformHiveRecords.HasLeft(hive))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.HiveGone)
        }
        if (!PlatformHiveRecords.Pushable(hive))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.UnsupportedKind)
        }
        try
        {
            await this.issuers.Record(hive.id, message.Body, message.Envelope.IssuedAt)
        }
        catch (error)
        {
            if (error instanceof ServiceAccountIssuerRefusedError)
            {
                throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
            }
            throw error
        }
        return null
    }
}
