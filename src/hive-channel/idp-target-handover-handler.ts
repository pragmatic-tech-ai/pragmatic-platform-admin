import { AgentExchangeRefusal, MessageKind, ParticipantRole, TenantIdpTargetHandover, type IBodyDecoder, type SealingKeyPair, type VerifiedMessage } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { AgentExchangeRefusedError, type AgentAnswer, type IAgentMessageHandler } from './platform-agent-exchange.js'
import type { IServingLabels } from '../tenant-plane/tenant-idp-target-reader.js'
import { StoredIdpTarget } from '../tenant-plane/stored-idp-target.js'

/** Where the issuing hive's record is read (PlatformDirectory): its tenant. */
export interface IIdpTargetHives
{
    GetHive(id: string): { tenantId: string } | undefined
}

/** Where an opened tenant IdP target is kept: the platform's sealed secret store (sealed under the master key). */
export interface IIdpTargetStore
{
    Get(ref: string): Promise<Buffer | undefined>
    Put(ref: string, value: Buffer): Promise<void>
}

/**
 * A serving hive's sealed tenant IdP-target handover (B of the read-target fix): verified against the hive's registered
 * key, checked to be the tenant's CURRENT serving hive, then opened with the platform's X25519 sealing key and stored
 * REBUILT (`StoredIdpTarget`: the admin token, CA and the handover's rotation) in the sealed secret store under
 * `idp-targets/<tenant>` (the blob itself is never stored); `platform.tenant-realm.read-target` reads it back
 * synchronously, so the frontdoor never holds cluster-admin over the hive mesh to read the live Secret.
 *
 * Refused: a handover from a hive that is not enrolled, not the named tenant's, or no longer serving (`mismatch`); a
 * rotation number at or below the stored one (`replayed`: an old handover never overwrites a newer one); a blob that
 * does not open for this hive, tenant, reference, rotation and expiry (`not-verified`: a blob moved from another
 * message, or sealed to another key). One handover at a time, so two rotations never race. Acknowledged with no answer
 * (204).
 */
export class IdpTargetHandoverHandler implements IAgentMessageHandler<TenantIdpTargetHandover>
{
    public readonly Kind = MessageKind.TenantIdpTargetHandover
    public readonly Issuer = ParticipantRole.Hive
    public readonly Decoder: IBodyDecoder<TenantIdpTargetHandover> = TenantIdpTargetHandover
    private turn: Promise<unknown> = Promise.resolve()

    public constructor(
        private readonly hives: IIdpTargetHives,
        private readonly servingLabels: IServingLabels,
        private readonly store: IIdpTargetStore,
        private readonly sealingKey: SealingKeyPair)
    {
    }

    public Handle(message: VerifiedMessage<TenantIdpTargetHandover>): Promise<AgentAnswer | null>
    {
        const next = this.turn.then(() => this.Take(message))
        this.turn = next.catch(() => undefined)
        return next
    }

    private async Take(message: VerifiedMessage<TenantIdpTargetHandover>): Promise<AgentAnswer | null>
    {
        const handover = message.Body
        const hive = this.hives.GetHive(message.Issuer.Id)
        if (hive === undefined || hive.tenantId !== handover.Tenant || this.servingLabels.LabelOfHive(message.Issuer.Id) === undefined)
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Mismatch)
        }
        const reference = TenantIdpTargetHandover.ReferenceFor(handover.Tenant)
        const stored = await this.Stored(reference)
        if (stored !== undefined && handover.Rotation <= stored.Rotation)
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.Replayed)
        }
        let adminToken: string
        let ca: string
        try
        {
            const secret = handover.Open(this.sealingKey, message.Issuer)
            adminToken = secret.AdminToken
            ca = secret.Ca
        }
        catch
        {
            throw new AgentExchangeRefusedError(AgentExchangeRefusal.NotVerified)
        }
        const value = new StoredIdpTarget(handover.Rotation, adminToken, ca).ToBytes()
        try
        {
            await this.store.Put(reference, value)
        }
        finally
        {
            value.fill(0)
        }
        return null
    }

    /** The stored target for `reference`, or undefined when absent or unreadable (a corrupt value is replaced by this handover). */
    private async Stored(reference: string): Promise<StoredIdpTarget | undefined>
    {
        let bytes: Buffer | undefined
        try
        {
            bytes = await this.store.Get(reference)
        }
        catch
        {
            return undefined
        }
        if (bytes === undefined)
        {
            return undefined
        }
        try
        {
            return StoredIdpTarget.Parse(bytes)
        }
        catch
        {
            return undefined
        }
        finally
        {
            bytes.fill(0)
        }
    }
}
