import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IdpAdminClient, IdpAdminError, type IdpAdminAccount, type IdpAdminClientRegistration } from '../tenant-plane/index.js'
import { OrgParentRealm, ParentIdpProvisioner, ReservedOperatorGroupError } from '../parent-idp-provisioner.js'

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
    public readonly seeded: Array<{ realm: string; account: IdpAdminAccount }> = []
    public readonly addedMembers: Array<{ realm: string; group: string; principalId: string }> = []
    public readonly removedMembers: Array<{ realm: string; group: string; principalId: string }> = []
    public readonly removedGroups: Array<{ realm: string; group: string }> = []
    public readonly disabled: Array<{ realm: string; principalId: string; disabled: boolean }> = []
    public failRegisterWith?: Error
    public failConfigureWith?: Error

    public override async SeedAccount(realm: string, account: IdpAdminAccount): Promise<void>
    {
        this.seeded.push({ realm, account })
    }

    public override async RemoveGroup(realm: string, group: string): Promise<void>
    {
        this.removedGroups.push({ realm, group })
    }

    public override async AddGroupMember(realm: string, group: string, principalId: string): Promise<void>
    {
        this.addedMembers.push({ realm, group, principalId })
    }

    public override async RemoveGroupMember(realm: string, group: string, principalId: string): Promise<void>
    {
        this.removedMembers.push({ realm, group, principalId })
    }

    public override async SetAccountDisabled(realm: string, principalId: string, disabled: boolean): Promise<void>
    {
        this.disabled.push({ realm, principalId, disabled })
    }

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
const TenantGroupPrefix = '/tenant-admins/'
const ExpectedRedirect = 'https://h1-idp.hives.example/realms/t1/broker/parent/callback'
const ExpectedIssuer = 'https://login.example/realms/org-c1'

test('ensures the org parent realm under the reserved org- prefix of its client id, with the org display name', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await provisioner.EnsureOrgRealm('c1', 'Acme Corp')
    assert.deepEqual(client.ensured, [{ realm: 'org-c1', displayName: 'Acme Corp' }])
    // The operator group is created in the org parent realm, so the group the tenant realm maps to `admin` exists.
    assert.deepEqual(client.ensuredGroups, [{ realm: 'org-c1', group: OperatorGroup }])
    assert.equal(OrgParentRealm.RealmIdOf('c1'), 'org-c1')
})

test('registers broker-<tenant> at the org parent realm with the hive tenant realm broker callback as its only redirect', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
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
    // Two-tier: the org-admin group (every tenant maps it) plus this tenant's own per-tenant admin group.
    assert.deepEqual(credential.groups, [OperatorGroup, '/tenant-admins/t1'])
    assert.equal(credential.groupsClaim, undefined)
    // The per-tenant group is created in the org parent realm beside the broker client.
    assert.deepEqual(client.ensuredGroups, [{ realm: 'org-c1', group: '/tenant-admins/t1' }])
})

test('a provisioner built over a per-call parent target returns that parent\'s private CA with the link, and none otherwise', async () =>
{
    const pem = '-----BEGIN CERTIFICATE-----\nMIIBTESTONLY\n-----END CERTIFICATE-----\n'
    const own = await new ParentIdpProvisioner(new RecordingIdpAdminClient(), HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined).Register('c1', 't1', 'h1')
    assert.equal(Object.hasOwn(own, 'ca'), false, 'the control plane\'s own parent chains to a public root: no CA rides the link')
    const supplied = await new ParentIdpProvisioner(new RecordingIdpAdminClient(), HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined, pem).Register('c1', 't1', 'h1')
    assert.equal(supplied.ca, pem)
})

test('the minted client secret is 32 random bytes, base64url, and fresh on each registration (re-register rotates)', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    const first = await provisioner.Register('c1', 't1', 'h1')
    const second = await provisioner.Register('c1', 't1', 'h1')
    assert.match(first.secret, /^[A-Za-z0-9_-]+$/)
    assert.equal(Buffer.from(first.secret, 'base64url').length, 32)
    assert.notEqual(first.secret, second.secret)
})

test('deregister removes broker-<tenant> at the org parent realm', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await provisioner.Deregister('c1', 't1')
    assert.deepEqual(client.deregistered, [{ realm: 'org-c1', clientId: 'broker-t1' }])
})

test('set-broker-redirect re-registers broker-<tenant> at the real serving host, keeping the given secret (no rotation)', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    // The serving label is the placement's console label `<tenant>-<suffix>`; the redirect host is `<label>-idp.<zone>`.
    await provisioner.SetBrokerRedirect('c1', 't1', 't1-7g2k', 'delivered-secret')
    assert.equal(client.registered.length, 1)
    assert.equal(client.registered[0].realm, 'org-c1')
    assert.equal(client.registered[0].client.clientId, 'broker-t1')
    assert.deepEqual([...client.registered[0].client.redirectUris], ['https://t1-7g2k-idp.hives.example/realms/t1/broker/parent/callback'])
    // The already-delivered secret is kept, so the hive's copy still matches — the upsert only changes the redirect.
    assert.equal(client.registered[0].client.secret, 'delivered-secret')
})

test('set-broker-redirect propagates a parent failure to the caller', async () =>
{
    const client = new RecordingIdpAdminClient()
    client.failRegisterWith = new IdpAdminError(502, 'bad_gateway')
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await assert.rejects(() => provisioner.SetBrokerRedirect('c1', 't1', 't1-7g2k', 's'), (e: unknown) => e instanceof IdpAdminError && e.Status === 502)
})

test('a failure registering the broker client propagates to the caller', async () =>
{
    const client = new RecordingIdpAdminClient()
    client.failRegisterWith = new IdpAdminError(409, 'reserved_client')
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await assert.rejects(() => provisioner.Register('c1', 't1', 'h1'), (e: unknown) => e instanceof IdpAdminError && e.Status === 409)
})

test('connect-hyperscaler ensures the org realm, stores the secret, configures the source with a secret ref, and returns the broker callback', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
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
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await assert.rejects(() => provisioner.ConnectHyperscaler('c1', { kind: 'oidc', settings: { issuer: 'https://idp.acme', clientId: 'cid' }, secret: 's' }), (e: unknown) => e instanceof IdpAdminError && e.Status === 400)
})

// ---- Operator-group management (federated-parent IdP operator seed / teardown) --------------------------------------

const TenantGroup = '/tenant-admins/t1'
const Account: IdpAdminAccount = { email: 'op@acme.example', principalId: 'e2e-op', displayName: 'E2E Operator', password: 'pw-abcdefghijkl' }

test('ensure-operator-group creates a per-tenant group in the org parent realm', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await provisioner.EnsureOperatorGroup('c1', TenantGroup)
    assert.deepEqual(client.ensuredGroups, [{ realm: 'org-c1', group: TenantGroup }])
})

test('ensure-operator-group REFUSES the org-admin group (never created/touched through the operator seam)', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await assert.rejects(() => provisioner.EnsureOperatorGroup('c1', OperatorGroup), (e: unknown) => e instanceof ReservedOperatorGroupError)
    assert.deepEqual(client.ensuredGroups, [])
})

test('operator-group guard is an allow-list: a case-variant of the org-admin group is refused, not accepted as a new group', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    // `/Operators` is !== `/operators`, so an exact-string deny would let it through; an IdP that folds case could then
    // resolve it to the org-admin group every tenant maps to `admin`. The prefix allow-list refuses it outright.
    await assert.rejects(() => provisioner.EnsureOperatorGroup('c1', '/Operators'), (e: unknown) => e instanceof ReservedOperatorGroupError)
    await assert.rejects(() => provisioner.AddOperatorToGroup('c1', 'e2e-op', '/OPERATORS'), (e: unknown) => e instanceof ReservedOperatorGroupError)
    assert.deepEqual(client.ensuredGroups, [])
    assert.deepEqual(client.addedMembers, [])
})

test('operator-group guard refuses any group outside the per-tenant prefix (only genuine per-tenant groups are manageable)', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await assert.rejects(() => provisioner.EnsureOperatorGroup('c1', '/some-shared-group'), (e: unknown) => e instanceof ReservedOperatorGroupError)
    // the bare prefix with no tenant id is not a per-tenant group either
    await assert.rejects(() => provisioner.EnsureOperatorGroup('c1', TenantGroupPrefix), (e: unknown) => e instanceof ReservedOperatorGroupError)
    assert.deepEqual(client.ensuredGroups, [])
})

test('seed-operator seeds the account into the org parent realm (no group touched)', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await provisioner.SeedOperator('c1', Account)
    assert.deepEqual(client.seeded, [{ realm: 'org-c1', account: Account }])
})

test('add-operator-to-group adds membership in the org parent realm', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await provisioner.AddOperatorToGroup('c1', 'e2e-op', TenantGroup)
    assert.deepEqual(client.addedMembers, [{ realm: 'org-c1', group: TenantGroup, principalId: 'e2e-op' }])
})

test('add-operator-to-group REFUSES the org-admin group (no agent-driven org-wide admin)', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await assert.rejects(() => provisioner.AddOperatorToGroup('c1', 'e2e-op', OperatorGroup), (e: unknown) => e instanceof ReservedOperatorGroupError)
    assert.deepEqual(client.addedMembers, [])
})

test('remove-operator-from-group and remove-operator-group act on the org parent realm, both refusing the org-admin group', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await provisioner.RemoveOperatorFromGroup('c1', 'e2e-op', TenantGroup)
    await provisioner.RemoveOperatorGroup('c1', TenantGroup)
    assert.deepEqual(client.removedMembers, [{ realm: 'org-c1', group: TenantGroup, principalId: 'e2e-op' }])
    assert.deepEqual(client.removedGroups, [{ realm: 'org-c1', group: TenantGroup }])
    await assert.rejects(() => provisioner.RemoveOperatorFromGroup('c1', 'e2e-op', OperatorGroup), (e: unknown) => e instanceof ReservedOperatorGroupError)
    await assert.rejects(() => provisioner.RemoveOperatorGroup('c1', OperatorGroup), (e: unknown) => e instanceof ReservedOperatorGroupError)
})

test('set-operator-disabled disables / enables the account in the org parent realm', async () =>
{
    const client = new RecordingIdpAdminClient()
    const provisioner = new ParentIdpProvisioner(client, HiveIdpZone, PublicIssuerBase, OperatorGroup, TenantGroupPrefix, undefined)
    await provisioner.SetOperatorDisabled('c1', 'e2e-op', true)
    assert.deepEqual(client.disabled, [{ realm: 'org-c1', principalId: 'e2e-op', disabled: true }])
})
