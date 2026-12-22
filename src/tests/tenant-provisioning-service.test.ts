import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { ClientRegistry } from '../client-registry.js'
import { HiveRegistry } from '../hive-registry.js'
import { IdpRoleMemberKind, type IdpAdminClient, type IdpConnection, type IIdpService } from '../tenant-plane/index.js'
import { TenantRoles } from '../tenant-plane/tenant-auth/tenant-roles.js'
import { PlatformDirectory } from '../platform-directory.js'
import { TenantProvisioningService } from '../tenant-provisioning-service.js'
import { TenantRegistry } from '../tenant-registry.js'

/** A recording stand-in for the tenant-idp admin client; only the methods the non-hive provision path uses. */
class RecordingAdminClient
{
    public readonly Calls: string[] = []

    public async EnsureRealm(tenantId: string, displayName: string): Promise<void>
    {
        this.Calls.push(`ensure-realm:${tenantId}:${displayName}`)
    }

    public async SeedAccount(tenantId: string, account: { principalId: string }): Promise<void>
    {
        this.Calls.push(`seed-account:${tenantId}:${account.principalId}`)
    }

    public async AddRoleMapping(tenantId: string, mapping: { role: string; member: { kind: string; value: string } }): Promise<void>
    {
        this.Calls.push(`map:${tenantId}:${mapping.role}:${mapping.member.kind}:${mapping.member.value}`)
    }
}

/** An IdP service that hands back a fixed connection and is never asked to connect or tear down here. */
class StubIdpService implements IIdpService
{
    public async EnsureForTenant(): Promise<IdpConnection>
    {
        return { baseUrl: 'https://idp.test', browserBaseUrl: 'https://idp.test', ca: Buffer.from('ca'), adminToken: 'token', adminTokenRef: 'ref', caDir: 'ca-dir' }
    }

    public async ConnectForTenant(): Promise<IdpConnection | undefined>
    {
        return undefined
    }

    public async TeardownForTenant(): Promise<void>
    {
    }
}

describe('TenantProvisioningService.Provision (platform-seeded, non-hive)', () =>
{
    let root: string

    beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'tenant-provision-')) })

    afterEach(() => rmSync(root, { recursive: true, force: true }))

    it('seeds the realm and Owner, then maps the Owner account to the admin role so the realm issues admin in the token', async () =>
    {
        const directory = new PlatformDirectory(new ClientRegistry(join(root, 'clients.json')), new TenantRegistry(join(root, 'tenants.json')),
            new HiveRegistry(join(root, 'hives.json')), { List: () => [] })
        await directory.Load()
        await directory.RecordClient({ id: 'acme', displayName: 'Acme' })
        const recorder = new RecordingAdminClient()
        const provisioning = new TenantProvisioningService(new StubIdpService(), directory, () => recorder as unknown as IdpAdminClient)

        const result = await provisioning.Provision({ id: 't1', clientId: 'acme', displayName: 'T', ownerEmail: 'owner@t1.test' })

        assert.ok(result.ownerPassword, 'the one-time Owner password is returned')
        // The owner→admin mapping is applied after the realm and the Owner account exist.
        assert.deepEqual(recorder.Calls, [
            'ensure-realm:t1:T',
            'seed-account:t1:owner',
            `map:t1:${TenantRoles.Admin}:${IdpRoleMemberKind.Account}:owner`,
        ])
        assert.equal(directory.GetTenant('t1')?.ownerPrincipalId, 'owner')
    })
})
