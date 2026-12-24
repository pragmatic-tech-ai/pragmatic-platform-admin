import { HiveLevel as CustomerHiveLevel, RelayedLabels } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import {
    AgentExchangeRefusal, ConsoleAddress, ConsoleAddressOption, HiveEnrolmentRequest, HiveEnrolmentResponse, MessageKind,
    type HiveLevel, type IBodyDecoder, type SealingPublicKey, type SigningPublicKey, type VerifiedMessage,
} from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { EnrolmentCodeRefusal, EnrolmentCodeRefusedError, type EnrolmentCodeExpectation } from '../enrolment/enrolment-code-issuer.js'
import { EnrolmentAgentKind, type EnrolmentCodeRecord } from '../enrolment/enrolment-code-record.js'
import { HiveConsoleSpecs } from '../hive-console-spec.js'
import type { EnrolledHiveInput } from '../platform-directory.js'
import { PlatformHiveRecords, type PlatformHiveRecord } from '../platform-records.js'
import type { IPlacementEnrolments } from '../placement/placement-hive-link.js'
import { HiveNames, type HiveNameBook } from '../hive-names/hive-names.js'
import type { HiveIdAllocator } from './hive-id-allocator.js'
import { AgentAnswer, AgentExchangeRefusedError, type IAgentMessageHandler } from './platform-agent-exchange.js'

/** Redeeming the one-time code (D4's EnrolmentCodeIssuer). */
export interface IEnrolmentCodes
{
    Redeem(code: string, expect: EnrolmentCodeExpectation): Promise<EnrolmentCodeRecord>
    /** What the code is for, without spending it (undefined: unknown). */
    Peek(code: string): Promise<EnrolmentCodeRecord | undefined>
}

/** Where enrolled hives are recorded (PlatformDirectory). */
export interface IEnrolledHives
{
    GetHive(id: string): PlatformHiveRecord | undefined
    HiveByKeyId(keyId: string): PlatformHiveRecord | undefined
    HasTenant(id: string): boolean
    EnrolHive(input: EnrolledHiveInput): Promise<PlatformHiveRecord>
    ReEnrolHive(id: string, input: EnrolledHiveInput): Promise<PlatformHiveRecord>
}

/** Whether a hive has ever reported (the observation registry). */
export interface IHiveReportHistory
{
    LatestRecord(hiveId: string): unknown
}

export interface HiveEnrolmentHandlerParts
{
    Codes: IEnrolmentCodes
    Hives: IEnrolledHives
    Reports: IHiveReportHistory
    Ids: HiveIdAllocator
    TrustRoot: SigningPublicKey
    /** The platform's X25519 sealing key (public half): put in the answer so a Hosted hive can seal its tenant IdP-target handover. Absent when the control plane configures none. */
    SealingKey?: SealingPublicKey
    ChannelUrl: string
    /** Hosted placements (C5.1): a hive enrolled with a placement's code is linked to it. Without it such a code is refused. */
    Placements?: IPlacementEnrolments
    /** Who holds which hive names (C5.2): a hive whose console or sign-in name another hive or placement holds is refused `mismatch`. */
    Names?: HiveNameBook
    /** The clock (a code's expiry is judged against it); default the system clock. */
    Now?: () => Date
    /** Told when a hive was recorded, so its DNS records are published soon (C5.2). */
    Dns?: { Changed(): void }
}

/**
 * "Connect this hive" on the platform (C3.3): a self-signed HiveEnrolmentRequest (its nonce already claimed, so a
 * replayed request never reaches the code) redeems the one-time code for exactly the tenant, level and agent kind it
 * was issued for, records the hive by its public key alone and answers the hive id, tenant, level, trust root and
 * channel URL. A key already registered to a hive is refused `key-registered` before the code is touched, except the
 * one recovery: the agent restarted after the platform recorded it but before it stored the answer (the hive is the
 * same tenant and level and has never reported), where a new valid code answers that same hive again and no second
 * record is made. Enrolments are taken one at a time, so two requests for one key cannot both record a hive. A hosted
 * hive's code (C5.1) names its placement: the hive is linked to it (and attached to its cluster once placed); a code
 * whose placement was removed or cancelled enrols nothing (`mismatch`).
 */
export class HiveEnrolmentHandler implements IAgentMessageHandler<HiveEnrolmentRequest>
{
    public readonly Kind = MessageKind.HiveEnrolmentRequest
    public readonly Decoder: IBodyDecoder<HiveEnrolmentRequest> = HiveEnrolmentRequest
    private static readonly InvalidCodeReasons: ReadonlySet<EnrolmentCodeRefusal> = new Set([EnrolmentCodeRefusal.Unknown, EnrolmentCodeRefusal.Used, EnrolmentCodeRefusal.Expired])
    private turn: Promise<unknown> = Promise.resolve()

    public constructor(private readonly parts: HiveEnrolmentHandlerParts)
    {
    }

    public KeyOf(body: HiveEnrolmentRequest): SigningPublicKey
    {
        return HiveEnrolmentRequest.KeyOf(body)
    }

    public Handle(message: VerifiedMessage<HiveEnrolmentRequest>): Promise<AgentAnswer>
    {
        const next = this.turn.then(() => this.Enrol(message))
        this.turn = next.catch(() => undefined)
        return next
    }

    private async Enrol(message: VerifiedMessage<HiveEnrolmentRequest>): Promise<AgentAnswer>
    {
        const request = message.Body
        const level = HiveEnrolmentHandler.CustomerLevelOf(request.Level)
        const existing = this.parts.Hives.HiveByKeyId(request.PublicKey.KeyId)
        if (existing !== undefined && !this.IsUnconfirmed(existing, request.Tenant, level))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.KeyRegistered)
        }
        // Everything that could still fail before the record is written is settled first, so a spent code always made a hive.
        if (!this.parts.Hives.HasTenant(request.Tenant))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
        }
        const id = existing?.id ?? this.parts.Ids.Next()
        // A placement's code enrols only the hive its placement is for (checked before the code is spent): the placement
        // still stands, links no other hive, and the console answers at the placement's relayed hive subdomain.
        const peeked = await this.parts.Codes.Peek(request.EnrolmentCode)
        const placementId = peeked?.placementId
        // A relayed code's label binds the hive that may use it, and a label that reads as ours is never served (both settled before the code is spent).
        // Only a code that is still valid is judged here: an expired, spent or unknown one is refused by Redeem as the invalid code it is.
        const live = peeked !== undefined && peeked.redeemedAt === undefined && Date.parse(peeked.expiresAt) > (this.parts.Now ?? (() => new Date()))().getTime()
        if (live && !HiveEnrolmentHandler.RelayedLabelAllowed(request, peeked))
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
        }
        if (placementId !== undefined && this.parts.Placements?.Accepts(placementId, id, request.ConsoleAddress) !== true)
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
        }
        // One name belongs to one holder (C5.2): checked before the code is spent, like the placement's.
        if (this.parts.Names?.Collides(HiveEnrolmentHandler.NamesOf(request), existing?.id, placementId) === true)
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
        }
        const code = await this.Redeem(request, level)
        if (code.placementId !== placementId)
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
        }
        const input: EnrolledHiveInput = {
            id,
            tenantId: request.Tenant,
            level,
            publicKey: request.PublicKey.ToJson(),
            keyId: request.PublicKey.KeyId,
            engineVersion: request.EngineVersion,
            consoleAddress: { Option: request.ConsoleAddress.Option, Host: request.ConsoleAddress.HostName, IngressAddress: request.ConsoleAddress.IngressAddress },
            enrolledBy: code.issuedBy,
        }
        // A host-agent-placed (Hosted) hive's console is enabled with the hive, so the signed console advert is accepted for it.
        if (code.placementId !== undefined && request.ConsoleAddress.Option === ConsoleAddressOption.RelayedHiveSubdomain)
        {
            input.console = HiveConsoleSpecs.DevelopmentOf(request.ConsoleAddress.HostName)
        }
        // The recovery keeps the hive (its id and key) and records this enrolment's details and who asked.
        const hive = existing === undefined ? await this.parts.Hives.EnrolHive(input) : await this.parts.Hives.ReEnrolHive(existing.id, input)
        if (code.placementId !== undefined)
        {
            await this.parts.Placements?.HiveEnrolled(code.placementId, hive.id)
        }
        this.parts.Dns?.Changed()
        const response = HiveEnrolmentResponse.Create({
            HiveId: hive.id, Tenant: request.Tenant, Level: request.Level, TrustRoot: this.parts.TrustRoot, SealingKey: this.parts.SealingKey, ChannelUrl: this.parts.ChannelUrl, RequestNonce: message.Envelope.Nonce,
        })
        return new AgentAnswer(MessageKind.HiveEnrolmentResponse, response)
    }

    /** Recorded for this tenant and level, never reported and not left: the answer was lost before the agent kept it. */
    private IsUnconfirmed(hive: PlatformHiveRecord, tenant: string, level: CustomerHiveLevel): boolean
    {
        return hive.tenantId === tenant && PlatformHiveRecords.LevelOf(hive) === level && !PlatformHiveRecords.HasLeft(hive)
            && this.parts.Reports.LatestRecord(hive.id) === undefined
    }

    private async Redeem(request: HiveEnrolmentRequest, level: CustomerHiveLevel): Promise<EnrolmentCodeRecord>
    {
        try
        {
            return await this.parts.Codes.Redeem(request.EnrolmentCode, { TenantId: request.Tenant, Level: level, AgentKind: EnrolmentAgentKind.Hive, KeyId: request.PublicKey.KeyId })
        }
        catch (error)
        {
            if (error instanceof EnrolmentCodeRefusedError)
            {
                throw new AgentExchangeRefusedError(HiveEnrolmentHandler.InvalidCodeReasons.has(error.Reason) ? AgentExchangeRefusal.InvalidCode : AgentExchangeRefusal.Mismatch)
            }
            throw error
        }
    }

    /**
     * A code issued for a relayed label enrols only a relayed hive at exactly `<label>.hives.pragmatic-tech.ai`; and a relayed hive
     * a placement does not own may not take a label whose first `-` word is reserved (the words a tenant id may not be).
     */
    private static RelayedLabelAllowed(request: HiveEnrolmentRequest, code: EnrolmentCodeRecord | undefined): boolean
    {
        const address = request.ConsoleAddress
        if (code?.label !== undefined && (address.Option !== ConsoleAddressOption.RelayedHiveSubdomain || address.HostName !== ConsoleAddress.SubdomainOf(code.label)))
        {
            return false
        }
        return address.Option !== ConsoleAddressOption.RelayedHiveSubdomain || code?.placementId !== undefined || !RelayedLabels.IsReserved(HiveNames.LabelOf(address.HostName))
    }

    /** The names the request's console address takes on our domain (none on the customer's own). */
    private static NamesOf(request: HiveEnrolmentRequest): readonly string[]
    {
        return request.ConsoleAddress.Option === ConsoleAddressOption.OwnDomain ? [] : HiveNames.OfHost(request.ConsoleAddress.HostName)
    }

    /** The customer API's level of the same wire value (the two enums share their values). */
    public static CustomerLevelOf(level: HiveLevel): CustomerHiveLevel
    {
        return level as string as CustomerHiveLevel
    }
}
