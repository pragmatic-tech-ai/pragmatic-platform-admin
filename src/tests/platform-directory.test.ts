import { HiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { ConsoleAddressOption, SigningKeyPair } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import type { PlatformHiveRecord } from '../platform-records.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ClientRegistry } from '../client-registry.js'
import { TenantRegistry } from '../tenant-registry.js'
import { HiveRegistry } from '../hive-registry.js'
import { HiveBackend, InfraMode, InvalidRecordIdError, type ClusterSpec, type RegistrySpec, EnvStatus, EnvType, Template, type EnvironmentRecord, IngressTlsSource, type HiveConsoleSpec, HivePlacementError, InvalidEmailDomainError } from '../tenant-plane/index.js'
import { PlatformDirectory, RecordExistsError, UnknownClientError, UnknownTenantError, TenantHasHivesError, HiveHasEnvironmentsError, InHiveConsoleTakenError, type IEnvironmentLookup } from '../platform-directory.js'
import { UnknownHiveError } from '@pragmatic-tech-ai/pragmatic-platform-link'
import { ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import { InvalidHiveConsoleError } from '../hive-console-spec.js'

class FakeEnvironments implements IEnvironmentLookup
{
    public constructor(private readonly records: readonly EnvironmentRecord[])
    {
    }

    public List(): readonly EnvironmentRecord[]
    {
        return this.records
    }
}

class DirectoryFixture
{
    public static readonly Prefix = 'platdir-'
    public static readonly Encoding = 'utf8'
    public static readonly Now = '2026-10-22T12:00:00.000Z'
    public static readonly ConfigRef = 'kube-config-ref'
    public static readonly CredentialRef = 'registry-cred-ref'
    public static readonly SecretValue = 'super-secret-value'

    public dir = ''
    public hivesPath = ''
    public directory!: PlatformDirectory

    public static async Create(envs: readonly EnvironmentRecord[] = []): Promise<DirectoryFixture>
    {
        const f = new DirectoryFixture()
        f.dir = await mkdtemp(join(tmpdir(), DirectoryFixture.Prefix))
        f.hivesPath = join(f.dir, 'hives.json')
        f.directory = new PlatformDirectory(
            new ClientRegistry(join(f.dir, 'clients.json')),
            new TenantRegistry(join(f.dir, 'tenants.json')),
            new HiveRegistry(f.hivesPath),
            new FakeEnvironments(envs),
            () => new Date(DirectoryFixture.Now))
        await f.directory.Load()
        return f
    }

    public static Cluster(): ClusterSpec
    {
        return { backend: HiveBackend.Local, mode: InfraMode.Attach, configRef: DirectoryFixture.ConfigRef }
    }

    public static Registry(): RegistrySpec
    {
        return { mode: InfraMode.Attach, endpoint: 'reg.local', credentialRef: DirectoryFixture.CredentialRef }
    }

    public static Env(hiveId: string): EnvironmentRecord
    {
        return {
            name: 'e1', type: EnvType.Runtime, template: Template.RuntimePostgres, environmentId: 't1',
            hostPort: 1, containerName: 'c', volumeName: 'v', bundleDir: 'b', createdAt: DirectoryFixture.Now,
            status: EnvStatus.Running, hiveId
        }
    }

    public async Seed(): Promise<void>
    {
        await this.directory.RecordClient({ id: 'c1', displayName: 'C1' })
        await this.directory.CreateTenant({ id: 't1', clientId: 'c1', displayName: 'T1' })
        await this.directory.CreateHive({ id: 'h1', tenantId: 't1', displayName: 'H1', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry() })
    }

    /** A hive that enrolled itself at `option`, its console address stored as enrolment records it. */
    public async EnrolHive(id: string, option: ConsoleAddressOption, ingress: string | null): Promise<void>
    {
        const key = SigningKeyPair.Generate().PublicKey
        await this.directory.EnrolHive({
            id, tenantId: 't1', level: HiveLevel.Enrolled, publicKey: key.ToJson(), keyId: key.KeyId, engineVersion: '0.1.0',
            consoleAddress: { Option: option, Host: id + '.hives.pragmatic-tech.ai', IngressAddress: ingress }, enrolledBy: 'admin',
        })
    }

    public async Dispose(): Promise<void>
    {
        await rm(this.dir, { recursive: true, force: true })
    }
}

test('CreateClient then CreateTenant then CreateHive persists the chain', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await f.directory.RecordClient({ id: 'c2', displayName: 'C2' })
        await f.directory.CreateTenant({ id: 't2', clientId: 'c2', displayName: 'T2' })
        assert.equal(f.directory.GetClient('c1')?.createdAt, DirectoryFixture.Now)
        assert.equal(f.directory.GetTenant('t1')?.clientId, 'c1')
        assert.equal(f.directory.GetHive('h1')?.tenantId, 't1')
        assert.equal(f.directory.ListClients().length, 2)
        assert.equal(f.directory.ListTenants().length, 2)
        assert.deepEqual(f.directory.ListTenants('c1').map(t => t.id), ['t1'])
        assert.deepEqual(f.directory.ListHives('t1').map(h => h.id), ['h1'])
        assert.equal(f.directory.ListHives('t2').length, 0)
    }
    finally
    {
        await f.Dispose()
    }
})

test('CreateHive writes the hive\'s level: Hosted unless given, as every operator-created hive is', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        assert.equal((f.directory.GetHive('h1') as PlatformHiveRecord).level, HiveLevel.Hosted)
        const enrolled = await f.directory.CreateHive({ id: 'h2', tenantId: 't1', displayName: 'H2', cluster: { backend: HiveBackend.Local, mode: InfraMode.Attach }, registry: { mode: InfraMode.Attach }, level: HiveLevel.Enrolled })
        assert.equal(enrolled.level, HiveLevel.Enrolled)
    }
    finally
    {
        await f.Dispose()
    }
})

test('RecordClient upserts the derived record and keeps its creation time', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        const first = await f.directory.RecordClient({ id: 'c1', displayName: 'C1' })
        const again = await f.directory.RecordClient({ id: 'c1', displayName: 'again', entitlementVersion: 2 })
        assert.equal(again.createdAt, first.createdAt)
        assert.deepEqual(f.directory.GetClient('c1'), { id: 'c1', displayName: 'again', createdAt: first.createdAt, entitlementVersion: 2 })
        await assert.rejects(f.directory.RecordClient({ id: '../x', displayName: 'bad' }), InvalidRecordIdError)
    }
    finally
    {
        await f.Dispose()
    }
})

test('CreateTenant for a missing client throws UnknownClientError', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await assert.rejects(f.directory.CreateTenant({ id: 't1', clientId: 'nope', displayName: 'T' }), UnknownClientError)
    }
    finally
    {
        await f.Dispose()
    }
})

test('CreateHive refuses an id that is not a lowercase RFC 1123 label (=b, "b "), with a clear message and no write', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.directory.RecordClient({ id: 'c1', displayName: 'C' })
        await f.directory.CreateTenant({ id: 't1', clientId: 'c1', displayName: 'T' })
        for (const id of ['=b', 'b ', 'B'])
        {
            await assert.rejects(
                f.directory.CreateHive({ id, tenantId: 't1', displayName: 'H', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry() }),
                (e: unknown) => e instanceof InvalidRecordIdError && /hive id must be/.test(e.message))
        }
        assert.equal(f.directory.ListHives().length, 0)
    }
    finally
    {
        await f.Dispose()
    }
})

test('CreateHive for a missing tenant throws UnknownTenantError', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await assert.rejects(
            f.directory.CreateHive({ id: 'h1', tenantId: 'nope', displayName: 'H', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry() }),
            UnknownTenantError)
    }
    finally
    {
        await f.Dispose()
    }
})

test('DeleteTenant with a hive throws TenantHasHivesError', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await assert.rejects(f.directory.DeleteTenant('t1'), TenantHasHivesError)
        await f.directory.DeleteHive('h1')
        await f.directory.DeleteTenant('t1')
        assert.equal(f.directory.ListTenants().length, 0)
        assert.ok(f.directory.GetClient('c1'), 'a client is never deleted with its tenants')
    }
    finally
    {
        await f.Dispose()
    }
})

test('DeleteHive bound by an environment throws HiveHasEnvironmentsError', async () =>
{
    const f = await DirectoryFixture.Create([DirectoryFixture.Env('h1')])
    try
    {
        await f.Seed()
        await assert.rejects(f.directory.DeleteHive('h1'), HiveHasEnvironmentsError)
        assert.ok(f.directory.GetHive('h1'))
    }
    finally
    {
        await f.Dispose()
    }
})

test('ValidateHivePlacement rejects a hive under a different tenant with HivePlacementError', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await f.directory.CreateTenant({ id: 't2', clientId: 'c1', displayName: 'T2' })
        f.directory.ValidateHivePlacement('t1', 'h1')
        assert.throws(() => f.directory.ValidateHivePlacement('t2', 'h1'), HivePlacementError)
        assert.throws(() => f.directory.ValidateHivePlacement('t1', 'missing'), HivePlacementError)
    }
    finally
    {
        await f.Dispose()
    }
})

test('CreateHive validates id and stores only ref names (no secret values)', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.directory.RecordClient({ id: 'c1', displayName: 'C1' })
        await f.directory.CreateTenant({ id: 't1', clientId: 'c1', displayName: 'T1' })
        await assert.rejects(
            f.directory.CreateHive({ id: '../x', tenantId: 't1', displayName: 'H', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry() }))
        const hive = await f.directory.CreateHive({ id: 'h1', tenantId: 't1', displayName: 'H', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry() })
        assert.equal(hive.cluster.configRef, DirectoryFixture.ConfigRef)
        const json = await readFile(f.hivesPath, DirectoryFixture.Encoding)
        assert.ok(json.includes(DirectoryFixture.ConfigRef))
        assert.ok(!json.includes(DirectoryFixture.SecretValue))
    }
    finally
    {
        await f.Dispose()
    }
})

test('UseDefaultTrustRoot gives every hive without a trust root the platform key, keeps an own one, and defaults new hives', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await f.directory.CreateHive({ id: 'h2', tenantId: 't1', displayName: 'H2', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry(), trustRootRef: 'own-key' })
        assert.deepEqual(await f.directory.UseDefaultTrustRoot('platform-signing'), ['h1'])
        assert.equal(f.directory.GetHive('h1')?.trustRootRef, 'platform-signing')
        assert.equal(f.directory.GetHive('h2')?.trustRootRef, 'own-key')
        const persisted = JSON.parse(await readFile(f.hivesPath, DirectoryFixture.Encoding)) as { hives: Record<string, { trustRootRef?: string }> }
        assert.equal(persisted.hives['h1']?.trustRootRef, 'platform-signing')
        await f.directory.CreateHive({ id: 'h3', tenantId: 't1', displayName: 'H3', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry() })
        await f.directory.CreateHive({ id: 'h4', tenantId: 't1', displayName: 'H4', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry(), trustRootRef: '' })
        assert.equal(f.directory.GetHive('h3')?.trustRootRef, 'platform-signing')
        assert.equal(f.directory.GetHive('h4')?.trustRootRef, 'platform-signing')
        assert.deepEqual(await f.directory.UseDefaultTrustRoot('platform-signing'), [])
    }
    finally
    {
        await f.Dispose()
    }
})

class ConsoleFixture
{
    public static readonly Spec: HiveConsoleSpec = { baseDomain: 'localtest.me', tls: { source: IngressTlsSource.Development } }

    public static async SeedSecondHive(f: DirectoryFixture): Promise<void>
    {
        await f.directory.CreateHive({ id: 'h2', tenantId: 't1', displayName: 'H2', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry() })
    }
}

test('SetHiveConsole stores the setting and an unknown hive is refused', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        const updated = await f.directory.SetHiveConsole('h1', ConsoleFixture.Spec)
        assert.deepEqual(updated.console, ConsoleFixture.Spec)
        assert.deepEqual(f.directory.GetHive('h1')?.console, ConsoleFixture.Spec)
        await assert.rejects(() => f.directory.SetHiveConsole('nope', ConsoleFixture.Spec), UnknownHiveError)
    }
    finally
    {
        await f.Dispose()
    }
})

test('a second hive of the same tenant cannot also run the console', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await ConsoleFixture.SeedSecondHive(f)
        await f.directory.SetHiveConsole('h1', ConsoleFixture.Spec)
        await assert.rejects(() => f.directory.SetHiveConsole('h2', ConsoleFixture.Spec), InHiveConsoleTakenError)
        // Re-setting on the hive that owns it is an update, not a conflict.
        await f.directory.SetHiveConsole('h1', { ...ConsoleFixture.Spec, baseDomain: 'other.me' })
    }
    finally
    {
        await f.Dispose()
    }
})

test('clearing the setting frees the tenant', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await ConsoleFixture.SeedSecondHive(f)
        await f.directory.SetHiveConsole('h1', ConsoleFixture.Spec)
        const cleared = await f.directory.SetHiveConsole('h1', undefined)
        assert.equal(cleared.console, undefined)
        assert.ok(!('console' in (f.directory.GetHive('h1') as object)))
        await f.directory.SetHiveConsole('h2', ConsoleFixture.Spec)
        assert.deepEqual(f.directory.GetHive('h2')?.console, ConsoleFixture.Spec)
    }
    finally
    {
        await f.Dispose()
    }
})

test('the console setting survives a reload', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await f.directory.SetHiveConsole('h1', ConsoleFixture.Spec)
        const reloaded = new PlatformDirectory(
            new ClientRegistry(join(f.dir, 'clients.json')),
            new TenantRegistry(join(f.dir, 'tenants.json')),
            new HiveRegistry(f.hivesPath),
            new FakeEnvironments([]))
        await reloaded.Load()
        assert.deepEqual(reloaded.GetHive('h1')?.console, ConsoleFixture.Spec)
    }
    finally
    {
        await f.Dispose()
    }
})

test('SetHiveConsole refuses a tenant whose effective console host is not a valid DNS name', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        for (const tenantId of ['Acme_1', 'a'.repeat(64)])
        {
            await f.directory.RecordClient({ id: 'c' + tenantId.length, displayName: 'C' })
            await f.directory.CreateTenant({ id: tenantId, clientId: 'c' + tenantId.length, displayName: 'T' })
            await f.directory.CreateHive({ id: 'hx' + tenantId.length, tenantId, displayName: 'H', cluster: DirectoryFixture.Cluster(), registry: DirectoryFixture.Registry() })
            await assert.rejects(() => f.directory.SetHiveConsole('hx' + tenantId.length, ConsoleFixture.Spec), InvalidHiveConsoleError)
            assert.equal(f.directory.GetHive('hx' + tenantId.length)?.console, undefined)
        }
    }
    finally
    {
        await f.Dispose()
    }
})

test('two concurrent SetHiveConsole calls for two hives of one tenant: exactly one succeeds', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await ConsoleFixture.SeedSecondHive(f)
        const results = await Promise.allSettled([f.directory.SetHiveConsole('h1', ConsoleFixture.Spec), f.directory.SetHiveConsole('h2', ConsoleFixture.Spec)])
        assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
        const failed = results.find(r => r.status === 'rejected') as PromiseRejectedResult
        assert.ok(failed.reason instanceof InHiveConsoleTakenError)
        assert.equal(f.directory.ListHives('t1').filter(h => h.console !== undefined).length, 1)
    }
    finally
    {
        await f.Dispose()
    }
})

test('Load fails with a plain error when two hives of one tenant both carry a console', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await ConsoleFixture.SeedSecondHive(f)
        await f.directory.SetHiveConsole('h1', ConsoleFixture.Spec)
        const file = JSON.parse(await readFile(f.hivesPath, 'utf8')) as { hives: Record<string, Record<string, unknown>> }
        file.hives['h2']!.console = ConsoleFixture.Spec
        await writeFile(f.hivesPath, JSON.stringify(file))
        const reloaded = new PlatformDirectory(
            new ClientRegistry(join(f.dir, 'clients.json')),
            new TenantRegistry(join(f.dir, 'tenants.json')),
            new HiveRegistry(f.hivesPath),
            new FakeEnvironments([]))
        await assert.rejects(() => reloaded.Load(), /already runs its console in hive/)
    }
    finally
    {
        await f.Dispose()
    }
})

test('SetTenantEmailDomains stores normalised domains and survives a reload', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        const updated = await f.directory.SetTenantEmailDomains('t1', ['B.test', 'a.test', 'A.test.'])
        assert.deepEqual(updated.emailDomains, ['a.test', 'b.test'])
        const again = new PlatformDirectory(
            new ClientRegistry(join(f.dir, 'clients.json')),
            new TenantRegistry(join(f.dir, 'tenants.json')),
            new HiveRegistry(f.hivesPath),
            new FakeEnvironments([]),
            () => new Date(DirectoryFixture.Now))
        await again.Load()
        assert.deepEqual(again.GetTenant('t1')?.emailDomains, ['a.test', 'b.test'])
    }
    finally
    {
        await f.Dispose()
    }
})

test('an empty email-domain list removes the field', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await f.directory.SetTenantEmailDomains('t1', ['a.test'])
        const cleared = await f.directory.SetTenantEmailDomains('t1', [])
        assert.equal(cleared.emailDomains, undefined)
        assert.equal('emailDomains' in cleared, false)
        assert.equal(f.directory.GetTenant('t1')?.emailDomains, undefined)
    }
    finally
    {
        await f.Dispose()
    }
})

test('an invalid email domain is InvalidEmailDomainError and changes nothing', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await f.directory.SetTenantEmailDomains('t1', ['a.test'])
        await assert.rejects(f.directory.SetTenantEmailDomains('t1', ['b.test', 'gmail.com']), InvalidEmailDomainError)
        assert.deepEqual(f.directory.GetTenant('t1')?.emailDomains, ['a.test'])
    }
    finally
    {
        await f.Dispose()
    }
})

test('SetTenantEmailDomains for an unknown tenant is UnknownTenantError', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await assert.rejects(f.directory.SetTenantEmailDomains('nope', ['a.test']), UnknownTenantError)
    }
    finally
    {
        await f.Dispose()
    }
})

test('SetHiveIngressAddress updates the stored ingress address of a hive-subdomain hive', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await f.EnrolHive('hdirect', ConsoleAddressOption.HiveSubdomain, '198.51.100.9')
        const updated = await f.directory.SetHiveIngressAddress('hdirect', '203.0.113.7')
        assert.equal(updated?.Changed, true)
        assert.equal(updated?.Record.consoleAddress?.IngressAddress, '203.0.113.7')
        assert.equal((f.directory.GetHive('hdirect') as PlatformHiveRecord | undefined)?.consoleAddress?.IngressAddress, '203.0.113.7')
        assert.equal((f.directory.GetHive('hdirect') as PlatformHiveRecord | undefined)?.consoleAddress?.Host, 'hdirect.hives.pragmatic-tech.ai')
        const again = await f.directory.SetHiveIngressAddress('hdirect', '203.0.113.7')
        assert.equal(again?.Changed, false)
        assert.equal(again?.Record.consoleAddress?.IngressAddress, '203.0.113.7')
    }
    finally
    {
        await f.Dispose()
    }
})

test('SetHiveIngressAddress leaves a relayed or own-domain hive unchanged', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        await f.EnrolHive('hrelayed', ConsoleAddressOption.RelayedHiveSubdomain, null)
        await f.EnrolHive('hown', ConsoleAddressOption.OwnDomain, null)
        for (const id of ['hrelayed', 'hown'])
        {
            const result = await f.directory.SetHiveIngressAddress(id, '203.0.113.7')
            assert.equal(result?.Changed, false)
            assert.equal(result?.Record.consoleAddress?.IngressAddress, null)
            assert.equal((f.directory.GetHive(id) as PlatformHiveRecord | undefined)?.consoleAddress?.IngressAddress, null)
        }
    }
    finally
    {
        await f.Dispose()
    }
})

test('SetHiveIngressAddress returns undefined for an unknown or left hive', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.Seed()
        assert.equal(await f.directory.SetHiveIngressAddress('hvnope', '203.0.113.7'), undefined)
        await f.EnrolHive('hgone', ConsoleAddressOption.HiveSubdomain, '198.51.100.9')
        await f.directory.MarkHiveLeft('hgone')
        assert.equal(await f.directory.SetHiveIngressAddress('hgone', '203.0.113.7'), undefined)
    }
    finally
    {
        await f.Dispose()
    }
})

test('EnrolHive inherits the tenant\'s automation tags, so a disposable tenant\'s placed hive is disposable too (production stays untagged)', async () =>
{
    const f = await DirectoryFixture.Create()
    try
    {
        await f.directory.RecordClient({ id: 'c1', displayName: 'C1' })
        await f.directory.CreateTenant({ id: 'tdisp', clientId: 'c1', displayName: 'Disposable', tags: [ObjectTag.Temporary, ObjectTag.Teardown] })
        await f.directory.CreateTenant({ id: 'tprod', clientId: 'c1', displayName: 'Production' })
        const dispKey = SigningKeyPair.Generate().PublicKey
        const prodKey = SigningKeyPair.Generate().PublicKey
        const disposable = await f.directory.EnrolHive({ id: 'hdisp', tenantId: 'tdisp', level: HiveLevel.Enrolled, publicKey: dispKey.ToJson(), keyId: dispKey.KeyId, engineVersion: '0.1.0', consoleAddress: { Option: ConsoleAddressOption.HiveSubdomain, Host: 'hdisp.hives.pragmatic-tech.ai', IngressAddress: null }, enrolledBy: 'agent' })
        const production = await f.directory.EnrolHive({ id: 'hprod', tenantId: 'tprod', level: HiveLevel.Enrolled, publicKey: prodKey.ToJson(), keyId: prodKey.KeyId, engineVersion: '0.1.0', consoleAddress: { Option: ConsoleAddressOption.HiveSubdomain, Host: 'hprod.hives.pragmatic-tech.ai', IngressAddress: null }, enrolledBy: 'agent' })
        assert.deepEqual([...(disposable.tags ?? [])].sort(), [ObjectTag.Teardown, ObjectTag.Temporary])
        assert.equal((f.directory.GetHive('hdisp') as PlatformHiveRecord).tags?.includes(ObjectTag.Teardown), true)
        assert.equal(production.tags, undefined)
    }
    finally
    {
        await f.Dispose()
    }
})
