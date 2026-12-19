import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { ISealedSecrets, TenantRecord } from '../../tenant-plane/index.js'
import { PlatformParentLinks, type IParentLinkRecords } from '../parent-links.js'

/** An in-memory sealed store for the unit under test. */
class FakeCredentials implements ISealedSecrets
{
    public readonly entries = new Map<string, Buffer>()

    public async Get(ref: string): Promise<Buffer | undefined>
    {
        return this.entries.get(ref)
    }

    public async Put(ref: string, value: Buffer): Promise<void>
    {
        this.entries.set(ref, value)
    }

    public async Delete(ref: string): Promise<void>
    {
        this.entries.delete(ref)
    }
}

/** A records double: a single hive mapped to a single tenant record. */
class FakeRecords implements IParentLinkRecords
{
    public constructor(private readonly hiveTenant: Map<string, string>, private readonly tenants: Map<string, TenantRecord>)
    {
    }

    public GetHive(id: string): { tenantId: string } | undefined
    {
        const tenantId = this.hiveTenant.get(id)
        return tenantId === undefined ? undefined : { tenantId }
    }

    public GetTenant(id: string): TenantRecord | undefined
    {
        return this.tenants.get(id)
    }
}

const HiveId = 'acme-hive'
const TenantId = 'acme'
const SecretRef = 'broker-clients/acme'
const Secret = 'the-broker-secret'

function Linked(extra: Partial<TenantRecord> = {}): { links: PlatformParentLinks; credentials: FakeCredentials }
{
    const credentials = new FakeCredentials()
    credentials.entries.set(SecretRef, Buffer.from(Secret, 'utf8'))
    const tenant: TenantRecord = {
        id: TenantId, clientId: 'c1', displayName: 'Acme', createdAt: '2026-12-18T00:00:00.000Z',
        parentIssuer: 'https://parent.test/realms/central', brokerClientId: 'broker-acme', brokerSecretRef: SecretRef, operatorGroups: ['/operators'],
        ...extra
    }
    const records = new FakeRecords(new Map([[HiveId, TenantId]]), new Map([[TenantId, tenant]]))
    return { links: new PlatformParentLinks(records, credentials), credentials }
}

describe('PlatformParentLinks', () =>
{
    it('assembles the material from the descriptor and the live sealed secret', async () =>
    {
        const { links } = Linked({ operatorGroupsClaim: 'groups' })
        const material = await links.ForHive(HiveId)
        assert.deepEqual(material, {
            Issuer: 'https://parent.test/realms/central',
            ClientId: 'broker-acme',
            ClientSecret: Secret,
            Groups: ['/operators'],
            GroupsClaim: 'groups'
        })
    })

    it('carries a throwaway parent\'s private CA into the material only when the descriptor holds one', async () =>
    {
        const pem = '-----BEGIN CERTIFICATE-----\nMIIBTESTONLY\n-----END CERTIFICATE-----\n'
        assert.equal((await Linked({ parentCa: pem }).links.ForHive(HiveId))?.Ca, pem)
        const plain = await Linked().links.ForHive(HiveId)
        assert.equal(Object.hasOwn(plain ?? {}, 'Ca'), false)
    })

    it('carries an absent groups claim as undefined', async () =>
    {
        const material = await Linked().links.ForHive(HiveId)
        assert.equal(material?.GroupsClaim, undefined)
    })

    it('is null for an unknown hive or unknown tenant', async () =>
    {
        const { links } = Linked()
        assert.equal(await links.ForHive('no-such-hive'), null)

        const credentials = new FakeCredentials()
        const orphan = new PlatformParentLinks(new FakeRecords(new Map([[HiveId, 'gone']]), new Map()), credentials)
        assert.equal(await orphan.ForHive(HiveId), null)
    })

    it('is null when the descriptor is incomplete (a local-only tenant)', async () =>
    {
        for (const field of ['parentIssuer', 'brokerClientId', 'brokerSecretRef', 'operatorGroups'] as const)
        {
            const { links } = Linked({ [field]: undefined })
            assert.equal(await links.ForHive(HiveId), null, 'missing ' + field + ' is local-only')
        }
    })

    it('is null when the sealed secret the ref names is missing', async () =>
    {
        const { links, credentials } = Linked()
        credentials.entries.delete(SecretRef)
        assert.equal(await links.ForHive(HiveId), null)
    })
})
