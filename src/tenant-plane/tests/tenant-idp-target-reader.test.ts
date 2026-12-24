import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { TenantIdpTargetHandover } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { TenantIdpTargetReader, TenantIdpUnreachableError, TenantIdpCredentialUnreadableError, type IIdpTargetReadStore, type IServingLabels } from '../tenant-idp-target-reader.js'
import { StoredIdpTarget } from '../stored-idp-target.js'
import type { HiveRecord } from '../platform-records.js'

const tenantId = 'tenant-x'
const hive = { id: 'hive-1' } as HiveRecord

/** A store double returning a stored value per reference; can be told to throw (a tampered/unreadable value). */
class FakeStore implements IIdpTargetReadStore
{
    private readonly values = new Map<string, Buffer>()
    public throwOn = false

    public Set(reference: string, value: Buffer): void
    {
        this.values.set(reference, value)
    }

    public Get(ref: string): Promise<Buffer | undefined>
    {
        return this.throwOn ? Promise.reject(new Error('stored value is not readable')) : Promise.resolve(this.values.get(ref))
    }
}

const serving: IServingLabels = { LabelOfHive: () => 'tenant-x-ab12' }

function reader(store: IIdpTargetReadStore, labels: IServingLabels = serving, zone: string | undefined = 'hives.test'): TenantIdpTargetReader
{
    return new TenantIdpTargetReader(store, labels, zone)
}

function seeded(): FakeStore
{
    const store = new FakeStore()
    store.Set(TenantIdpTargetHandover.ReferenceFor(tenantId), new StoredIdpTarget(1, 'the-admin-token', '-----BEGIN CERTIFICATE-----').ToBytes())
    return store
}

describe('TenantIdpTargetReader', () =>
{
    it('reads the admin target + credential from the sealed store', async () =>
    {
        const target = await reader(seeded()).Read(tenantId, hive)
        assert.equal(target.idpTarget.adminUrl, 'https://tenant-x-ab12-idp.hives.test')
        assert.equal(target.idpTarget.publicIssuerBase, 'https://tenant-x-ab12-idp.hives.test')
        assert.equal(target.idpTargetCredential.adminToken, 'the-admin-token')
        assert.equal(target.idpTargetCredential.ca, '-----BEGIN CERTIFICATE-----')
    })

    it('refuses when the tenant is not serving (no placement label)', async () =>
    {
        await assert.rejects(reader(seeded(), { LabelOfHive: () => undefined }).Read(tenantId, hive), TenantIdpUnreachableError)
    })

    it('refuses when the hive-IdP zone is not configured', async () =>
    {
        await assert.rejects(new TenantIdpTargetReader(seeded(), serving, undefined).Read(tenantId, hive), TenantIdpUnreachableError)
    })

    it('treats a target not handed over yet (no stored value) as not reachable, so the driver may retry', async () =>
    {
        await assert.rejects(reader(new FakeStore()).Read(tenantId, hive), TenantIdpUnreachableError)
    })

    it('treats a stored value that does not read as an unreadable credential', async () =>
    {
        const store = new FakeStore()
        store.Set(TenantIdpTargetHandover.ReferenceFor(tenantId), Buffer.from('not the stored shape'))
        await assert.rejects(reader(store).Read(tenantId, hive), TenantIdpCredentialUnreadableError)
    })

    it('treats a store read that throws (a tampered value) as an unreadable credential, never a raw 500', async () =>
    {
        const store = seeded()
        store.throwOn = true
        await assert.rejects(reader(store).Read(tenantId, hive), TenantIdpCredentialUnreadableError)
    })
})
