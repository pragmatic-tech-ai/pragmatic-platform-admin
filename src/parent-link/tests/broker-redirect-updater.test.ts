import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BrokerRedirectUpdater, BrokerRedirectResult, type IBrokerRedirectRecords } from '../broker-redirect-updater.js'
import type { IParentIdpProvisioner } from '../../parent-idp-provisioner.js'
import type { ISealedSecrets, TenantRecord } from '../../tenant-plane/index.js'

/** Records SetBrokerRedirect calls; only that method is exercised, so the rest of the provisioner surface is cast away. */
class RecordingParent
{
    public readonly calls: Array<{ clientId: string; tenantId: string; label: string; secret: string }> = []
    public failWith?: Error

    public async SetBrokerRedirect(clientId: string, tenantId: string, servingLabel: string, secret: string): Promise<void>
    {
        if (this.failWith !== undefined)
        {
            throw this.failWith
        }
        this.calls.push({ clientId, tenantId, label: servingLabel, secret })
    }
}

class FakeSealed implements ISealedSecrets
{
    public constructor(private readonly map: Record<string, Buffer | undefined>)
    {
    }

    public async Get(ref: string): Promise<Buffer | undefined>
    {
        return this.map[ref]
    }

    public async Put(): Promise<void>
    {
    }

    public async Delete(): Promise<void>
    {
    }
}

class FakeRecords implements IBrokerRedirectRecords
{
    public constructor(private readonly tenants: Record<string, TenantRecord | undefined>)
    {
    }

    public GetTenant(id: string): TenantRecord | undefined
    {
        return this.tenants[id]
    }
}

/** A tenant record with exactly the fields the updater reads (the rest of TenantRecord is irrelevant here). */
function tenant(fields: { clientId: string; brokerClientId?: string; brokerSecretRef?: string }): TenantRecord
{
    return fields as unknown as TenantRecord
}

function updater(records: IBrokerRedirectRecords, sealed: ISealedSecrets, parent: RecordingParent, log?: (t: string, e: unknown) => void): BrokerRedirectUpdater
{
    return new BrokerRedirectUpdater(records, sealed, parent as unknown as IParentIdpProvisioner, log)
}

test('Set returns NotFederated and touches no parent when the tenant has no broker link', async () =>
{
    const parent = new RecordingParent()
    const u = updater(new FakeRecords({ t1: tenant({ clientId: 'c1' }) }), new FakeSealed({}), parent)
    assert.equal(await u.Set('t1', 't1-7g2k', parent as unknown as IParentIdpProvisioner), BrokerRedirectResult.NotFederated)
    assert.equal(parent.calls.length, 0)
})

test('Set returns NotFederated for an unknown tenant', async () =>
{
    const parent = new RecordingParent()
    const u = updater(new FakeRecords({}), new FakeSealed({}), parent)
    assert.equal(await u.Set('nope', 't1-7g2k', parent as unknown as IParentIdpProvisioner), BrokerRedirectResult.NotFederated)
    assert.equal(parent.calls.length, 0)
})

test('Set returns SecretMissing (and touches no parent) when the delivered secret cannot be read back', async () =>
{
    const parent = new RecordingParent()
    const u = updater(new FakeRecords({ t1: tenant({ clientId: 'c1', brokerClientId: 'broker-t1', brokerSecretRef: 'broker-clients/t1' }) }), new FakeSealed({}), parent)
    assert.equal(await u.Set('t1', 't1-7g2k', parent as unknown as IParentIdpProvisioner), BrokerRedirectResult.SecretMissing)
    assert.equal(parent.calls.length, 0)
})

test('Set updates the redirect at the supplied parent with the tenant client id, serving label and read-back secret', async () =>
{
    const parent = new RecordingParent()
    const records = new FakeRecords({ t1: tenant({ clientId: 'c1', brokerClientId: 'broker-t1', brokerSecretRef: 'broker-clients/t1' }) })
    const u = updater(records, new FakeSealed({ 'broker-clients/t1': Buffer.from('delivered-secret', 'utf8') }), parent)
    assert.equal(await u.Set('t1', 't1-7g2k', parent as unknown as IParentIdpProvisioner), BrokerRedirectResult.Updated)
    assert.deepEqual(parent.calls, [{ clientId: 'c1', tenantId: 't1', label: 't1-7g2k', secret: 'delivered-secret' }])
})

test('OnServingHost drives the configured parent once per (tenant, serving label): a repeat is deduped', async () =>
{
    const parent = new RecordingParent()
    const records = new FakeRecords({ t1: tenant({ clientId: 'c1', brokerClientId: 'broker-t1', brokerSecretRef: 'broker-clients/t1' }) })
    const u = updater(records, new FakeSealed({ 'broker-clients/t1': Buffer.from('s', 'utf8') }), parent)
    await u.OnServingHost('t1', 't1-7g2k')
    await u.OnServingHost('t1', 't1-7g2k')
    assert.equal(parent.calls.length, 1)
    // A different serving label (a re-placement) writes again.
    await u.OnServingHost('t1', 't1-9h4m')
    assert.equal(parent.calls.length, 2)
})

test('OnServingHost swallows a parent failure (never throws) and re-attempts on the next offer until it succeeds', async () =>
{
    const parent = new RecordingParent()
    parent.failWith = new Error('parent unreachable')
    const records = new FakeRecords({ t1: tenant({ clientId: 'c1', brokerClientId: 'broker-t1', brokerSecretRef: 'broker-clients/t1' }) })
    const logged: string[] = []
    const u = updater(records, new FakeSealed({ 'broker-clients/t1': Buffer.from('s', 'utf8') }), parent, t => logged.push(t))
    await assert.doesNotReject(() => u.OnServingHost('t1', 't1-7g2k'))
    assert.deepEqual(logged, ['t1'])
    // Not marked done: when the parent recovers, the next offer writes.
    parent.failWith = undefined
    await u.OnServingHost('t1', 't1-7g2k')
    assert.equal(parent.calls.length, 1)
})

test('OnServingHost on a non-federated tenant neither throws nor calls the parent', async () =>
{
    const parent = new RecordingParent()
    const u = updater(new FakeRecords({ t1: tenant({ clientId: 'c1' }) }), new FakeSealed({}), parent)
    await assert.doesNotReject(() => u.OnServingHost('t1', 't1-7g2k'))
    assert.equal(parent.calls.length, 0)
})
