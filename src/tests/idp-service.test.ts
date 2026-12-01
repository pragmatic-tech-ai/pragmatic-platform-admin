import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { IdpService } from '../idp-service.js'
import { type IIdpWorkloadDriver, type IdpWorkloadRequest, type IdpWorkloadResult, IdpStatus, type IdpRecord, type PortAllocator } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { IdpRegistry } from '../idp-registry.js'

class FakeDriver implements IIdpWorkloadDriver
{
    public static readonly SecretToken = 'tok-SECRET-123'
    public static readonly SecretCa = 'CA-SECRET-BYTES'
    public Requests: IdpWorkloadRequest[] = []
    public Fail = false
    public Discarded: string[] = []
    public Reuse = false

    public async Discard(record: { tenantId: string }): Promise<void>
    {
        this.Discarded.push(record.tenantId)
    }

    public async EnsureRunning(request: IdpWorkloadRequest): Promise<IdpWorkloadResult>
    {
        this.Requests.push(request)
        if (this.Fail)
        {
            throw new Error('driver exploded')
        }
        if (this.Reuse && request.existing !== undefined)
        {
            return { record: request.existing, connection: { baseUrl: request.existing.baseUrl, browserBaseUrl: request.existing.baseUrl, ca: Buffer.from(FakeDriver.SecretCa), adminToken: FakeDriver.SecretToken, adminTokenRef: request.existing.adminTokenRef, caDir: request.existing.caDir } }
        }
        const record = {
            tenantId: request.tenantId, port: 8443, baseUrl: 'https://idp.svc:8443', containerName: 'c', volumeName: 'v',
            caDir: 'ca-ref', adminTokenRef: 'admin-ref', createdAt: '2026-01-01T00:00:00.000Z', status: IdpStatus.Running
        }
        return {
            record,
            connection: { baseUrl: record.baseUrl, browserBaseUrl: record.baseUrl, ca: Buffer.from(FakeDriver.SecretCa), adminToken: FakeDriver.SecretToken, adminTokenRef: 'admin-ref', caDir: 'ca-ref' }
        }
    }
}

test('EnsureForTenant delegates to the injected driver and persists the driver record', async () =>
{
    const root = mkdtempSync(join(tmpdir(), 'idpsvc-drv-'))
    try
    {
        const registry = new IdpRegistry(join(root, 'idps.json'))
        const driver = new FakeDriver()
        const service = new IdpService(registry, driver)
        const conn = await service.EnsureForTenant('t9', 'Tenant Nine')
        assert.equal(driver.Requests.length, 1)
        assert.equal(driver.Requests[0]!.tenantId, 't9')
        assert.equal(driver.Requests[0]!.displayName, 'Tenant Nine')
        assert.equal(driver.Requests[0]!.existing, undefined)
        assert.equal(conn.baseUrl, 'https://idp.svc:8443')
        const rec = registry.Get('t9')
        assert.equal(rec?.baseUrl, 'https://idp.svc:8443')
        assert.equal(rec?.adminTokenRef, 'admin-ref')
        assert.equal(rec?.status, IdpStatus.Running)
        // Second call hands the persisted record back to the driver.
        await service.EnsureForTenant('t9', 'Tenant Nine')
        assert.equal(driver.Requests[1]!.existing?.port, 8443)
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

test('driver failure persists nothing, propagates, and no secret material reaches the registry file or error', async () =>
{
    const root = mkdtempSync(join(tmpdir(), 'idpsvc-drv-'))
    try
    {
        const registry = new IdpRegistry(join(root, 'idps.json'))
        const driver = new FakeDriver()
        driver.Fail = true
        const service = new IdpService(registry, driver)
        await assert.rejects(() => service.EnsureForTenant('t9', 'T'), (e: Error) => !e.message.includes(FakeDriver.SecretToken) && !e.message.includes(FakeDriver.SecretCa))
        assert.equal(registry.Get('t9'), undefined)
        driver.Fail = false
        await service.EnsureForTenant('t9', 'T')
        const persisted = readFileSync(join(root, 'idps.json'), 'utf8')
        assert.ok(!persisted.includes(FakeDriver.SecretToken))
        assert.ok(!persisted.includes(FakeDriver.SecretCa))
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

class ThrowingRegistry extends IdpRegistry
{
    public PutCalls = 0
    public FailPut = false

    public override async Put(record: IdpRecord): Promise<void>
    {
        this.PutCalls++
        if (this.FailPut)
        {
            throw new Error('disk full')
        }
        await super.Put(record)
    }
}

test('Put failure after a create discards the new record via the driver, then rethrows', async () =>
{
    const root = mkdtempSync(join(tmpdir(), 'idpsvc-drv-'))
    try
    {
        const registry = new ThrowingRegistry(join(root, 'idps.json'))
        registry.FailPut = true
        const driver = new FakeDriver()
        const service = new IdpService(registry, driver)
        await assert.rejects(() => service.EnsureForTenant('t9', 'T'), /disk full/)
        assert.deepEqual(driver.Discarded, ['t9'])
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

test('reuse of an existing record neither re-Puts nor Discards', async () =>
{
    const root = mkdtempSync(join(tmpdir(), 'idpsvc-drv-'))
    try
    {
        const registry = new ThrowingRegistry(join(root, 'idps.json'))
        const driver = new FakeDriver()
        driver.Reuse = true
        const service = new IdpService(registry, driver)
        await service.EnsureForTenant('t9', 'T')
        assert.equal(registry.PutCalls, 1)
        registry.FailPut = true
        await service.EnsureForTenant('t9', 'T')
        assert.equal(registry.PutCalls, 1)
        assert.deepEqual(driver.Discarded, [])
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

class TeardownCase
{
    public static readonly TenantId = 't9'
    public static readonly Absent = 'nobody'
    public static readonly DriverFailure = 'discard failed'
    public static readonly DbFile = 'idps.json'
    public static readonly Prefix = 'idpsvc-td-'
}

class FailingDiscardDriver extends FakeDriver
{
    public override async Discard(): Promise<void>
    {
        throw new Error(TeardownCase.DriverFailure)
    }
}

test('TeardownForTenant discards the tenant IdP via the driver and forgets its record', async () =>
{
    const root = mkdtempSync(join(tmpdir(), TeardownCase.Prefix))
    try
    {
        const registry = new IdpRegistry(join(root, TeardownCase.DbFile))
        const driver = new FakeDriver()
        const service = new IdpService(registry, driver)
        await service.EnsureForTenant(TeardownCase.TenantId, 'T')
        await service.TeardownForTenant(TeardownCase.TenantId)
        assert.deepEqual(driver.Discarded, [TeardownCase.TenantId])
        await registry.Load()
        assert.equal(registry.Get(TeardownCase.TenantId), undefined)
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

test('TeardownForTenant with no IdP record is a safe no-op', async () =>
{
    const root = mkdtempSync(join(tmpdir(), TeardownCase.Prefix))
    try
    {
        const driver = new FakeDriver()
        const service = new IdpService(new IdpRegistry(join(root, TeardownCase.DbFile)), driver)
        await service.TeardownForTenant(TeardownCase.Absent)
        assert.deepEqual(driver.Discarded, [])
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

test('TeardownForTenant keeps the record when the driver Discard fails (retryable)', async () =>
{
    const root = mkdtempSync(join(tmpdir(), TeardownCase.Prefix))
    try
    {
        const registry = new IdpRegistry(join(root, TeardownCase.DbFile))
        await new IdpService(registry, new FakeDriver()).EnsureForTenant(TeardownCase.TenantId, 'T')
        const failing = new IdpService(registry, new FailingDiscardDriver())
        await assert.rejects(() => failing.TeardownForTenant(TeardownCase.TenantId), new RegExp(TeardownCase.DriverFailure))
        await registry.Load()
        assert.notEqual(registry.Get(TeardownCase.TenantId), undefined)
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

test('ConnectForTenant returns undefined for a tenant with no record and never creates or allocates', async () =>
{
    const root = mkdtempSync(join(tmpdir(), 'idpsvc-conn-'))
    try
    {
        const registry = new IdpRegistry(join(root, 'idps.json'))
        const driver = new FakeDriver()
        const service = new IdpService(registry, driver)
        assert.equal(await service.ConnectForTenant('ghost'), undefined)
        assert.equal(driver.Requests.length, 0)
        assert.equal(registry.Get('ghost'), undefined)
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

test('ConnectForTenant returns a connection to an existing Running record via the reuse path', async () =>
{
    const root = mkdtempSync(join(tmpdir(), 'idpsvc-conn-'))
    try
    {
        const registry = new IdpRegistry(join(root, 'idps.json'))
        await registry.Put({
            tenantId: 't7', port: 8443, baseUrl: 'https://idp.svc:8443', containerName: 'c', volumeName: 'v',
            caDir: 'ca-ref', adminTokenRef: 'admin-ref', createdAt: '2026-01-01T00:00:00.000Z', status: IdpStatus.Running
        })
        const driver = new FakeDriver()
        driver.Reuse = true
        const service = new IdpService(registry, driver)
        const conn = await service.ConnectForTenant('t7')
        assert.equal(conn?.baseUrl, 'https://idp.svc:8443')
        assert.equal(driver.Requests.length, 1)
        assert.deepEqual(driver.Requests[0]!.takenPorts, [])
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

test('ConnectForTenant relaunches an existing non-Running record via the launch path', async () =>
{
    const root = mkdtempSync(join(tmpdir(), 'idpsvc-conn-'))
    try
    {
        const registry = new IdpRegistry(join(root, 'idps.json'))
        await registry.Put({
            tenantId: 't8', port: 8444, baseUrl: 'https://idp.svc:8444', containerName: 'c8', volumeName: 'v8',
            caDir: 'ca-ref', adminTokenRef: 'admin-ref', createdAt: '2026-01-01T00:00:00.000Z', status: IdpStatus.Failed
        })
        await registry.Put({
            tenantId: 'other', port: 8445, baseUrl: 'https://idp.svc:8445', containerName: 'c9', volumeName: 'v9',
            caDir: 'ca-ref', adminTokenRef: 'admin-ref', createdAt: '2026-01-01T00:00:00.000Z', status: IdpStatus.Running
        })
        const driver = new FakeDriver()
        const service = new IdpService(registry, driver)
        const conn = await service.ConnectForTenant('t8')
        assert.ok(conn !== undefined)
        assert.equal(driver.Requests.length, 1)
        assert.equal(driver.Requests[0]!.existing?.status, IdpStatus.Failed)
        assert.ok(driver.Requests[0]!.takenPorts.includes(8445))
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

test('ConnectForTenant racing a TeardownForTenant never recreates the torn-down tenant', async () =>
{
    const root = mkdtempSync(join(tmpdir(), 'idpsvc-conn-'))
    try
    {
        const registry = new IdpRegistry(join(root, 'idps.json'))
        await registry.Put({
            tenantId: 't6', port: 8446, baseUrl: 'https://idp.svc:8446', containerName: 'c6', volumeName: 'v6',
            caDir: 'ca-ref', adminTokenRef: 'admin-ref', createdAt: '2026-01-01T00:00:00.000Z', status: IdpStatus.Running
        })
        const driver = new FakeDriver()
        const service = new IdpService(registry, driver)
        const teardown = service.TeardownForTenant('t6')
        const connect = service.ConnectForTenant('t6')
        await teardown
        assert.equal(await connect, undefined)
        assert.equal(driver.Requests.length, 0)
        assert.equal(registry.Get('t6'), undefined)
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})

test('invalid tenantId is rejected before the driver is asked', async () =>
{
    const root = mkdtempSync(join(tmpdir(), 'idpsvc-bad-'))
    try
    {
        const driver = new FakeDriver()
        const service = new IdpService(new IdpRegistry(join(root, 'idps.json')), driver)
        for (const bad of ['a/b', 'a:b', '', '..'])
        {
            await assert.rejects(service.EnsureForTenant(bad, 'T'), /invalid tenantId/)
        }
        assert.deepEqual(driver.Requests, [])
    }
    finally
    {
        rmSync(root, { recursive: true, force: true })
    }
})
