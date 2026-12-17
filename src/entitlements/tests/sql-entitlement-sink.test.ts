import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'
import { SqlRecordStore } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { ClientKind, EntitlementScope, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { SqlEntitlementSink } from '../sql-entitlement-sink.js'
import { ClientProjection } from '../client-projection.js'
import { PlatformAdminRegistry } from '../../platform-admin-database.js'
import type { EntitlementRecord } from '../entitlement-record.js'
import { EntitlementSamples } from './entitlement-samples.js'

class SinkFixture
{
    public static readonly Five = 'Five'
    public static readonly Again = 'Again'
    public static readonly Three = 'Three'
    public static readonly OtherClient = 'globex'
    public static readonly Orders: ReadonlyArray<readonly [number, number]> = [[7, 8], [8, 7]]
    public static readonly NamePrefix = 'v'
}

/** A projection whose first Project throws (a crash between the SQL write and the projection). */
class FailingOnceProjection extends ClientProjection
{
    public static readonly Failure = /projection down/
    private static readonly FailureText = 'projection down'
    private failed = false

    public override async Project(statement: EntitlementStatement): Promise<void>
    {
        if (!this.failed)
        {
            this.failed = true
            throw new Error(FailingOnceProjection.FailureText)
        }
        await super.Project(statement)
    }
}

describe('SqlEntitlementSink', () =>
{
    const S = EntitlementSamples
    const F = SinkFixture
    SqlTestSessions.Describe('SqlEntitlementSink', (makeSession, backend) =>
    {
        it(`${backend}: applies version 1 then 2`, async () =>
        {
            const { Database, Clients } = await S.Open(await makeSession())
            const sink = await SqlEntitlementSink.Open(Database, new ClientProjection(Clients))
            assert.equal(await sink.CurrentVersion(S.ClientSubject()), undefined)
            assert.equal(await sink.Current(S.ClientId), undefined)
            await sink.Apply(S.Statement(1))
            assert.equal(await sink.CurrentVersion(S.ClientSubject()), 1)
            await sink.Apply(S.Statement(2, { State: EntitlementState.Suspended }))
            assert.equal(await sink.CurrentVersion(S.ClientSubject()), 2)
            assert.equal((await sink.Current(S.ClientId))?.State, EntitlementState.Suspended)
        })

        it(`${backend}: Apply of a lower or equal version changes nothing`, async () =>
        {
            const { Database, Clients } = await S.Open(await makeSession())
            const sink = await SqlEntitlementSink.Open(Database, new ClientProjection(Clients))
            await sink.Apply(S.Statement(5, { ClientName: F.Five }))
            await sink.Apply(S.Statement(5, { ClientName: F.Again }))
            await sink.Apply(S.Statement(3, { ClientName: F.Three }))
            assert.equal(await sink.CurrentVersion(S.ClientSubject()), 5)
            assert.equal((await sink.Current(S.ClientId))?.ClientName, F.Five)
            assert.equal(Clients.Get(S.ClientId)?.displayName, F.Five)
        })

        it(`${backend}: racing Apply of 7 and 8 leaves 8, whatever the order`, async () =>
        {
            for (const [first, second] of F.Orders)
            {
                const { Database, Clients } = await S.Open(await makeSession())
                // Two concurrent Apply calls race on one row with no receiver in front (which would serialise them per
                // client): only the SQL version condition orders them, even within one process.
                const sink = await SqlEntitlementSink.Open(Database, new ClientProjection(Clients))
                await Promise.all([sink.Apply(S.Statement(first, { ClientName: F.NamePrefix + first })), sink.Apply(S.Statement(second, { ClientName: F.NamePrefix + second }))])
                assert.equal(await sink.CurrentVersion(S.ClientSubject()), 8)
                assert.equal((await sink.Current(S.ClientId))?.ClientName, F.NamePrefix + 8)
                assert.equal(Clients.Get(S.ClientId)?.displayName, F.NamePrefix + 8)
            }
        })

        it(`${backend}: a projection that failed after its statement was stored heals on the ledger's retry`, async () =>
        {
            const { Database, Clients } = await S.Open(await makeSession())
            const projection = new FailingOnceProjection(Clients)
            const sink = await SqlEntitlementSink.Open(Database, projection)
            await assert.rejects(sink.Apply(S.Statement(3, { ClientName: F.Three })), FailingOnceProjection.Failure)
            assert.equal(Clients.Get(S.ClientId), undefined)
            assert.equal(await sink.CurrentVersion(S.ClientSubject()), undefined, 'the retry is not answered as a duplicate')
            await sink.Apply(S.Statement(3, { ClientName: F.Three }))
            assert.equal(Clients.Get(S.ClientId)?.displayName, F.Three)
            assert.equal(await sink.CurrentVersion(S.ClientSubject()), 3)
        })

        it(`${backend}: opening the sink re-projects the stored statements`, async () =>
        {
            const session = await makeSession()
            const first = await S.Open(session)
            await (await SqlEntitlementSink.Open(first.Database, new ClientProjection(first.Clients))).Apply(S.Statement(4))
            await first.Clients.Remove(S.ClientId)
            const second = await S.Open(session)
            assert.equal(second.Clients.Get(S.ClientId), undefined)
            await SqlEntitlementSink.Open(second.Database, new ClientProjection(second.Clients))
            assert.equal(second.Clients.Get(S.ClientId)?.entitlementVersion, 4)
        })

        it(`${backend}: All lists every client's statement`, async () =>
        {
            const { Database, Clients } = await S.Open(await makeSession())
            const sink = await SqlEntitlementSink.Open(Database, new ClientProjection(Clients))
            await sink.Apply(S.Statement(1))
            await sink.Apply(S.Statement(1, { ClientId: F.OtherClient }))
            assert.deepEqual((await sink.All()).map(statement => statement.ClientId).sort(), [S.ClientId, F.OtherClient])
        })

        it(`${backend}: a tenant-scope statement lands in the tenant store, not the client record`, async () =>
        {
            const { Database, Clients } = await S.Open(await makeSession())
            const sink = await SqlEntitlementSink.Open(Database, new ClientProjection(Clients))
            await sink.Apply(S.TenantStatement(1))
            // Kept for the per-tenant gate, keyed and versioned by the tenant subject.
            assert.equal(await sink.CurrentVersion(S.TenantSubject()), 1)
            assert.equal((await sink.CurrentTenant(S.TenantId))?.Version, 1)
            // The client record is untouched and the client-scope reads stay empty.
            assert.equal(Clients.Get(S.ClientId), undefined, 'a tenant statement does not project onto the client record')
            assert.equal(await sink.Current(S.ClientId), undefined)
            assert.equal(await sink.CurrentVersion(S.ClientSubject()), undefined)
            assert.deepEqual(await sink.All(), [])
            await sink.Apply(S.TenantStatement(2, { State: EntitlementState.Suspended }))
            assert.equal((await sink.CurrentTenant(S.TenantId))?.State, EntitlementState.Suspended)
        })

        it(`${backend}: Open upgrades a legacy pre-Scope client statement in place and projects it`, async () =>
        {
            const session = await makeSession()
            const { Database, Clients } = await S.Open(session)
            // A client-scope statement in the schema that predated the `Scope` discriminator: no `Scope`, and `PlanId`
            // still on the client statement. The strict current codec rejects it, so opening the sink would throw
            // unless the stored row is upgraded first.
            const legacy = {
                Schema: 1,
                ClientId: S.ClientId,
                ClientKind: ClientKind.Organisation,
                ClientName: S.ClientName,
                Admins: [S.Admin().ToJson()],
                Limits: S.DefaultLimits,
                PlanId: S.PlanId,
                State: EntitlementState.Active,
                Version: 4,
                IssuedAt: S.IssuedAt.toISOString(),
            }
            const store = await SqlRecordStore.Open<EntitlementRecord>(session, PlatformAdminRegistry.Entitlements)
            await store.Put({ id: S.ClientId, statement: legacy, version: 4, receivedAt: S.IssuedAt.toISOString() })

            // Opening must not throw and must project the client from the upgraded statement.
            const sink = await SqlEntitlementSink.Open(Database, new ClientProjection(Clients))
            const current = await sink.Current(S.ClientId)
            assert.equal(current?.Scope, EntitlementScope.Client)
            assert.equal(current?.ClientId, S.ClientId)
            assert.equal(current?.Version, 4)
            assert.equal(Clients.Get(S.ClientId)?.entitlementVersion, 4)

            // The stored row was rewritten: `Scope` stamped, `Schema` bumped, legacy `PlanId` dropped.
            const upgraded = (await store.Get(S.ClientId))?.statement as Record<string, unknown>
            assert.equal(upgraded.Scope, EntitlementScope.Client)
            assert.equal(upgraded.Schema, 2)
            assert.equal(upgraded.PlanId, undefined)

            // Idempotent: a second open over the already-upgraded store still succeeds.
            await SqlEntitlementSink.Open(Database, new ClientProjection(Clients))
        })
    })
})
