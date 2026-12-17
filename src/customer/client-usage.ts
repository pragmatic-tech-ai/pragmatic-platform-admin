import { EntitledOperation } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { PlatformDirectory } from '../platform-directory.js'
import { PlatformHiveRecords, type PlatformHiveRecord } from '../platform-records.js'

/** Hives a tenant holds before they exist: unexpired unredeemed enrolment codes, open placements of that tenant. */
export interface IHiveReservations
{
    OutstandingFor(tenantId: string, now: Date): number
}

/** The email domains a set of tenants holds (claimed and not revoked: pending or verified). */
export interface IDomainUsage
{
    HeldCount(tenantIds: readonly string[]): number
}

/** One held operation: the operation and the id of the scope it is counted against (a client for `create-tenant`, a
 *  tenant for `enrol-hive`/`verify-email-domain`). */
export interface ReservationEntry
{
    Operation: EntitledOperation
    ScopeId: string
}

/**
 * Usage an operator's allowed operation holds while its slow work (an IdP set-up, a provisioning) runs outside the
 * lock: decided and taken inside the section, so a concurrent decision sees it, and released once the work ended (by
 * then a successful work's own record counts instead). Each held operation names the scope id it is counted against.
 */
export class UsageReservation
{
    private released = false

    public constructor(private readonly usage: ClientUsage, public readonly Entries: readonly ReservationEntry[])
    {
    }

    public Release(): void
    {
        if (!this.released)
        {
            this.released = true
            this.usage.Release(this)
        }
    }
}

/**
 * How much of each gated operation's limit the scope it is counted against uses now, counted at the moment of the
 * decision (callers run it inside the scope's ClientLock section): `create-tenant` = the client's tenants (scope =
 * client); `enrol-hive` = the tenant's hives that are not gone, plus every reservation of that tenant (an unexpired
 * unredeemed enrolment code, an open placement), so a tenant cannot hold more pending hives than its plan;
 * `verify-email-domain` = the tenant's domains pending or verified. Each count adds the operations reserved for the
 * same scope id and not yet released (Reserve). A tenant's hive/domain usage is thus independent of its siblings.
 */
export class ClientUsage
{
    private static readonly KeySeparator = '\n'

    private readonly reserved = new Map<string, number>()

    public constructor(
        private readonly directory: PlatformDirectory,
        private readonly domains: IDomainUsage,
        private readonly reservations: readonly IHiveReservations[] = [],
        private readonly now: () => Date = () => new Date())
    {
    }

    /** `scopeId`: the client id for `create-tenant`, the tenant id for `enrol-hive`/`verify-email-domain`. */
    public async Of(scopeId: string, operation: EntitledOperation): Promise<number>
    {
        return this.Recorded(scopeId, operation) + (this.reserved.get(ClientUsage.KeyOf(scopeId, operation)) ?? 0)
    }

    /** Holds each entry's operation against its scope id until the reservation is released; take it inside the lock. */
    public Reserve(entries: readonly ReservationEntry[]): UsageReservation
    {
        for (const entry of entries)
        {
            const key = ClientUsage.KeyOf(entry.ScopeId, entry.Operation)
            this.reserved.set(key, (this.reserved.get(key) ?? 0) + 1)
        }
        return new UsageReservation(this, entries)
    }

    /** Called by UsageReservation.Release. */
    public Release(reservation: UsageReservation): void
    {
        for (const entry of reservation.Entries)
        {
            const key = ClientUsage.KeyOf(entry.ScopeId, entry.Operation)
            const left = (this.reserved.get(key) ?? 0) - 1
            if (left > 0)
            {
                this.reserved.set(key, left)
            }
            else
            {
                this.reserved.delete(key)
            }
        }
    }

    private Recorded(scopeId: string, operation: EntitledOperation): number
    {
        switch (operation)
        {
            case EntitledOperation.CreateTenant:
                return this.directory.ListTenants(scopeId).length
            case EntitledOperation.EnrolHive:
                return this.HivesOf(scopeId) + this.ReservedFor(scopeId)
            case EntitledOperation.VerifyEmailDomain:
                return this.domains.HeldCount([scopeId])
        }
    }

    private static KeyOf(scopeId: string, operation: EntitledOperation): string
    {
        return scopeId + ClientUsage.KeySeparator + operation
    }

    private HivesOf(tenantId: string): number
    {
        return (this.directory.ListHives(tenantId) as readonly PlatformHiveRecord[])
            .filter(hive => !PlatformHiveRecords.HasLeft(hive))
            .length
    }

    private ReservedFor(tenantId: string): number
    {
        const now = this.now()
        return this.reservations.reduce((sum, reservation) => sum + reservation.OutstandingFor(tenantId, now), 0)
    }
}
