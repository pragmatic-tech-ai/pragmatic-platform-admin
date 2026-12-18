import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IdpAdminClient, IdpAdminError, type IdpAdminClientRegistration } from '../tenant-plane/index.js'
import { ParentBrokerRegistrar } from '../parent-broker-registrar.js'

/** An IdpAdminClient that records calls instead of making them: the registrar's composition is the unit under test here,
 *  and the client's own HTTPS wire is covered by its existing tests. The base ctor only builds an https.Agent + URL, so
 *  dummy connection options are harmless. */
class RecordingIdpAdminClient extends IdpAdminClient
{
    public readonly registered: Array<{ realm: string; client: IdpAdminClientRegistration }> = []
    public readonly deregistered: Array<{ realm: string; clientId: string }> = []
    public failRegisterWith?: Error

    public constructor()
    {
        super({ baseUrl: 'https://parent.example', adminToken: 'token', ca: '' })
    }

    public override async RegisterClient(realm: string, client: IdpAdminClientRegistration): Promise<void>
    {
        if (this.failRegisterWith !== undefined)
        {
            throw this.failRegisterWith
        }
        this.registered.push({ realm, client })
    }

    public override async DeregisterClient(realm: string, clientId: string): Promise<void>
    {
        this.deregistered.push({ realm, clientId })
    }
}

const ParentRealm = 'central'
const HiveIdpZone = 'hives.example'
const ExpectedRedirect = 'https://h1-idp.hives.example/realms/t1/broker/parent/callback'

test('registers broker-<tenant> at the parent realm with the hive tenant realm broker callback as its only redirect', async () =>
{
    const client = new RecordingIdpAdminClient()
    const registrar = new ParentBrokerRegistrar(client, ParentRealm, HiveIdpZone)
    const credential = await registrar.Register('t1', 'h1')
    assert.equal(client.registered.length, 1)
    assert.equal(client.registered[0].realm, ParentRealm)
    assert.equal(client.registered[0].client.clientId, 'broker-t1')
    assert.deepEqual([...client.registered[0].client.redirectUris], [ExpectedRedirect])
    assert.equal(client.registered[0].client.secret, credential.secret)
    assert.equal(credential.clientId, 'broker-t1')
    assert.equal(credential.redirectUri, ExpectedRedirect)
})

test('the minted client secret is 32 random bytes, base64url, and fresh on each registration (re-register rotates)', async () =>
{
    const client = new RecordingIdpAdminClient()
    const registrar = new ParentBrokerRegistrar(client, ParentRealm, HiveIdpZone)
    const first = await registrar.Register('t1', 'h1')
    const second = await registrar.Register('t1', 'h1')
    assert.match(first.secret, /^[A-Za-z0-9_-]+$/)
    assert.equal(Buffer.from(first.secret, 'base64url').length, 32)
    assert.notEqual(first.secret, second.secret)
})

test('deregister removes broker-<tenant> at the parent realm', async () =>
{
    const client = new RecordingIdpAdminClient()
    const registrar = new ParentBrokerRegistrar(client, ParentRealm, HiveIdpZone)
    await registrar.Deregister('t1')
    assert.deepEqual(client.deregistered, [{ realm: ParentRealm, clientId: 'broker-t1' }])
})

test('a failure registering the broker client propagates to the caller', async () =>
{
    const client = new RecordingIdpAdminClient()
    client.failRegisterWith = new IdpAdminError(409, 'reserved_client')
    const registrar = new ParentBrokerRegistrar(client, ParentRealm, HiveIdpZone)
    await assert.rejects(() => registrar.Register('t1', 'h1'), (e: unknown) => e instanceof IdpAdminError && e.Status === 409)
})
