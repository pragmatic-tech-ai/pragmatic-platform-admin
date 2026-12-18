import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IdpAdminClient, IdpAdminError, type IdpAdminClientRegistration } from '../tenant-plane/index.js'
import { OrgParentRealm, ParentIdpProvisioner } from '../parent-idp-provisioner.js'

/** An IdpAdminClient that records calls instead of making them: the provisioner's composition is the unit under test here,
 *  and the client's own HTTPS wire is covered by its existing tests. The base ctor only builds an https.Agent + URL, so
 *  dummy connection options are harmless. */
class RecordingIdpAdminClient extends IdpAdminClient
{
    public readonly ensured: Array<{ realm: string; displayName: string }> = []
    public readonly ensuredGroups: Array<{ realm: string; group: string }> = []
    public readonly registered: Array<{ realm: string; client: IdpAdminClientRegistration }> = []
    public readonly deregistered: Array<{ realm: string; clientId: string }> = []
    public readonly configured: Array<{ realm: string; kind: string; settings: Record<string, unknown> }> = []
    public readonly secrets: Array<{ realm: string; name: string; value: string }> = []
    public failRegisterWith?: Error
    public failConfigureWith?: Error

    public constructor()
    {
        super({ baseUrl: 'https://parent.example', adminToken: 'token', ca: '' })
    }

    public override async EnsureRealm(realm: string, displayName: string): Promise<void>
    {
        this.ensured.push({ realm, displayName })
    }

    public override async EnsureGroup(realm: string, group: string): Promise<void>
    {
        this.ensuredGroups.push({ realm, group })
    }

    public override async ConfigureSource(realm: string, kind: string, settings: Record<string, unknown>): Promise<void>
    {
        if (this.failConfigureWith !== undefined)
        {
            throw this.failConfigureWith
        }
        this.configured.push({ realm, kind, settings })
    }

    public override async PutSecret(realm: string, name: string, value: string): Promise<void>
    {
        this.secrets.push({ realm, name, value })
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

const HiveIdpZone = 'hives.example'
const PublicIssuerBase = 'https://login.example'
const OperatorGroup = '/operators'
const ExpectedRedirect = 'https://h1-idp.hives.example/realms/t1/broker/parent/callback'
const ExpectedIssuer = 'https://login.example/realms/org-c1'

test('ensures the org parent realm under the reserved org- prefix of its client id, with the org display name', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, undefined)
    await provisioner.EnsureOrgRealm('c1', 'Acme Corp')
    assert.deepEqual(client.ensured, [{ realm: 'org-c1', displayName: 'Acme Corp' }])
    // The operator group is created in the org parent realm, so the group the tenant realm maps to `admin` exists.
    assert.deepEqual(client.ensuredGroups, [{ realm: 'org-c1', group: OperatorGroup }])
    assert.equal(OrgParentRealm.RealmIdOf('c1'), 'org-c1')
})

test('registers broker-<tenant> at the org parent realm with the hive tenant realm broker callback as its only redirect', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, undefined)
    const credential = await provisioner.Register('c1', 't1', 'h1')
    assert.equal(client.registered.length, 1)
    assert.equal(client.registered[0].realm, 'org-c1')
    assert.equal(client.registered[0].client.clientId, 'broker-t1')
    assert.deepEqual([...client.registered[0].client.redirectUris], [ExpectedRedirect])
    assert.equal(client.registered[0].client.secret, credential.secret)
    assert.equal(credential.clientId, 'broker-t1')
    assert.equal(credential.redirectUri, ExpectedRedirect)
    // The issuer always names the org parent realm the client was registered in, so the two can never drift.
    assert.equal(credential.issuer, ExpectedIssuer)
    assert.equal(credential.group, OperatorGroup)
    assert.equal(credential.groupsClaim, undefined)
})

test('the minted client secret is 32 random bytes, base64url, and fresh on each registration (re-register rotates)', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, undefined)
    const first = await provisioner.Register('c1', 't1', 'h1')
    const second = await provisioner.Register('c1', 't1', 'h1')
    assert.match(first.secret, /^[A-Za-z0-9_-]+$/)
    assert.equal(Buffer.from(first.secret, 'base64url').length, 32)
    assert.notEqual(first.secret, second.secret)
})

test('deregister removes broker-<tenant> at the org parent realm', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, undefined)
    await provisioner.Deregister('c1', 't1')
    assert.deepEqual(client.deregistered, [{ realm: 'org-c1', clientId: 'broker-t1' }])
})

test('a failure registering the broker client propagates to the caller', async () =>
{
    const client = new RecordingIdpAdminClient()
    client.failRegisterWith = new IdpAdminError(409, 'reserved_client')
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, undefined)
    await assert.rejects(() => provisioner.Register('c1', 't1', 'h1'), (e: unknown) => e instanceof IdpAdminError && e.Status === 409)
})

test('connect-hyperscaler ensures the org realm, stores the secret, configures the source with a secret ref, and returns the broker callback', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, undefined)
    const connection = await provisioner.ConnectHyperscaler('c1', { kind: 'oidc', settings: { issuer: 'https://idp.acme', clientId: 'cid' }, secret: 'topsecret' })
    // Ensures the org parent realm (idempotent), not central; the hyperscaler upstream never touches central.
    assert.deepEqual(client.ensured, [{ realm: 'org-c1', displayName: 'c1' }])
    // The secret is stored before the source is configured, so the `secret:realm/<name>` reference resolves.
    assert.deepEqual(client.secrets, [{ realm: 'org-c1', name: 'oidc-client', value: 'topsecret' }])
    assert.deepEqual(client.configured, [{ realm: 'org-c1', kind: 'oidc', settings: { issuer: 'https://idp.acme', clientId: 'cid', clientSecret: 'secret:realm/oidc-client' } }])
    assert.equal(connection.realmId, 'org-c1')
    assert.equal(connection.callbackUrl, 'https://login.example/realms/org-c1/broker/oidc/callback')
})

test('connect-hyperscaler surfaces a rejected configuration (the IdP admin error) to the caller', async () =>
{
    const client = new RecordingIdpAdminClient()
    client.failConfigureWith = new IdpAdminError(400, 'invalid_source')
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, undefined)
    await assert.rejects(() => provisioner.ConnectHyperscaler('c1', { kind: 'oidc', settings: { issuer: 'https://idp.acme', clientId: 'cid' }, secret: 's' }), (e: unknown) => e instanceof IdpAdminError && e.Status === 400)
})
