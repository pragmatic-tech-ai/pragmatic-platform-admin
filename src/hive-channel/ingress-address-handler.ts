import { AgentExchangeRefusal, HiveIngressAddress, MessageKind, type IBodyDecoder, type VerifiedMessage } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import type { PlatformHiveRecord } from '../platform-records.js'
import type { AgentAnswer, IAgentMessageHandler } from './platform-agent-exchange.js'
import { AgentExchangeRefusedError } from './platform-agent-exchange.js'

/** Where a reporting hive's stored ingress address is changed (PlatformDirectory). */
export interface IIngressReportingHives
{
    SetHiveIngressAddress(id: string, address: string): Promise<PlatformHiveRecord | undefined>
}

/** Told when a hive's record that the zone follows has changed (HiveDnsPublisher). */
export interface IIngressDnsNudge
{
    Changed(): void
}

/**
 * A direct hive-subdomain hive's signed ingress address (C5.2 follow-up A): verified against the hive's registered key,
 * then kept as the hive's stored `consoleAddress.IngressAddress`, and the DNS publisher is told so it re-points the hive's
 * record. A hive of any other console option (relayed, own domain) has no record that follows its address: the report is
 * acknowledged and nothing changes. A report from a hive its customer left, or an unknown one, is refused `hive-gone`.
 * Acknowledged with no answer (204).
 */
export class IngressAddressHandler implements IAgentMessageHandler<HiveIngressAddress>
{
    public readonly Kind = MessageKind.HiveIngressAddress
    public readonly Decoder: IBodyDecoder<HiveIngressAddress> = HiveIngressAddress

    public constructor(private readonly hives: IIngressReportingHives, private readonly dns: IIngressDnsNudge)
    {
    }

    public async Handle(message: VerifiedMessage<HiveIngressAddress>): Promise<AgentAnswer | null>
    {
        const address = message.Body.Address
        const hive = await this.hives.SetHiveIngressAddress(message.Issuer.Id, address)
        if (hive === undefined)
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.HiveGone)
        }
        if (hive.consoleAddress?.IngressAddress === address)
        {
            this.dns.Changed()
        }
        return null
    }
}
