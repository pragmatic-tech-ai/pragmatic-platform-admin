import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { AppHost, AppHostConfig, InternalApiCredential, InternalApiGuard, ProblemMapper, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { SignedEnvelopeJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { ControlPlaneExecutorLink, type ControlPlaneOrderWire } from '../../control-plane/control-plane-executor-link.js'
import { ControlPlaneExecutorRoutes, type IControlPlaneOrderService } from '../../control-plane/control-plane-executor-routes.js'
import { ControlPlaneIntentStatus, ControlPlaneUpgradeRefusal, ControlPlaneUpgradeRefusedError } from '../../control-plane/control-plane-upgrade-intent.js'
import { HttpUpgradeChannel, UpgradeChannelUnavailableError } from '../http-upgrade-channel.js'

/** A stand-in order service: hands out the orders it holds for the asked components and records every report. */
class FakeOrders implements IControlPlaneOrderService
{
    public Pending: ControlPlaneOrderWire[] = []
    public readonly Reports: { id: string; status: ControlPlaneIntentStatus; runningDigest?: string; reason?: string }[] = []
    public readonly Unknown = new Set<string>()

    public PendingOrders(components: readonly string[]): readonly ControlPlaneOrderWire[]
    {
        return this.Pending.filter(order => components.includes(order.component))
    }

    public async Report(id: string, status: ControlPlaneIntentStatus, runningDigest?: string, reason?: string): Promise<unknown>
    {
        if (this.Unknown.has(id))
        {
            throw new ControlPlaneUpgradeRefusedError(ControlPlaneUpgradeRefusal.UnknownIntent)
        }
        this.Reports.push({ id, status, ...(runningDigest === undefined ? {} : { runningDigest }), ...(reason === undefined ? {} : { reason }) })
        return undefined
    }
}

const PlatformAdmin = 'platform-admin'
const Envelope = (nonce: string): SignedEnvelopeJson => ({ Nonce: nonce } as unknown as SignedEnvelopeJson)

describe('ControlPlaneExecutorRoutes + HttpUpgradeChannel', () =>
{
    let dir: string
    let secretFile: string
    let service: FakeOrders
    let app: AppHost
    let channel: HttpUpgradeChannel

    beforeEach(async () =>
    {
        dir = mkdtempSync(join(tmpdir(), 'cp-executor-'))
        secretFile = join(dir, 'executor-secret')
        writeFileSync(secretFile, 'x'.repeat(40))
        service = new FakeOrders()
        const credential = InternalApiCredential.FromFile(secretFile, ControlPlaneExecutorLink.CredentialLabel)
        const routes = new RouteTable()
        new ControlPlaneExecutorRoutes(service).MountOn(routes, new InternalApiGuard(credential))
        app = new AppHost(new AppHostConfig({ ApiPrefix: '/internal/', AllowedHosts: [] }), { Routes: routes, Problems: new ProblemMapper(() => undefined) })
        await app.Listen(0, '127.0.0.1')
        const addr = app.Address()
        channel = new HttpUpgradeChannel('http://' + addr.address + ':' + String(addr.port), credential)
    })

    afterEach(async () =>
    {
        await app.Close()
        rmSync(dir, { recursive: true, force: true })
    })

    it('pulls the pending orders for the asked components, preserving id, component and envelope', async () =>
    {
        service.Pending = [
            { id: 'cpu-1', component: PlatformAdmin, envelope: Envelope('n1') },
            { id: 'cpu-2', component: 'platform-edge', envelope: Envelope('n2') },
        ]
        const pulled = await channel.PullPending([PlatformAdmin])
        assert.deepEqual(pulled, [{ Id: 'cpu-1', Component: PlatformAdmin, Envelope: { Nonce: 'n1' } }])
    })

    it('reports a transition with the running digest, which the service records', async () =>
    {
        await channel.Report('cpu-1', ControlPlaneIntentStatus.Done, 'sha256:' + 'a'.repeat(64))
        assert.deepEqual(service.Reports, [{ id: 'cpu-1', status: ControlPlaneIntentStatus.Done, runningDigest: 'sha256:' + 'a'.repeat(64) }])
    })

    it('reports a transition without a running digest (the never-verified failure)', async () =>
    {
        await channel.Report('cpu-1', ControlPlaneIntentStatus.Failed)
        assert.deepEqual(service.Reports, [{ id: 'cpu-1', status: ControlPlaneIntentStatus.Failed }])
    })

    it('carries a terminal failure reason across the wire to the service', async () =>
    {
        const why = 'image swap or restart failed: swap:platform-admin exited 125'
        await channel.Report('cpu-1', ControlPlaneIntentStatus.RolledBack, 'sha256:' + 'a'.repeat(64), why)
        assert.deepEqual(service.Reports, [{ id: 'cpu-1', status: ControlPlaneIntentStatus.RolledBack, runningDigest: 'sha256:' + 'a'.repeat(64), reason: why }])
    })

    it('refuses a report whose reason exceeds the limit with 400, before the service is touched', async () =>
    {
        const addr = app.Address()
        const response = await fetch('http://' + addr.address + ':' + String(addr.port) + ControlPlaneExecutorLink.ReportPath, {
            method: 'POST',
            headers: { authorization: InternalApiCredential.FromFile(secretFile, ControlPlaneExecutorLink.CredentialLabel).AuthorizationValue(), 'content-type': 'application/json' },
            body: JSON.stringify({ id: 'cpu-1', status: ControlPlaneIntentStatus.Failed, reason: 'x'.repeat(1025) }),
        })
        assert.equal(response.status, 400)
        assert.deepEqual(service.Reports, [])
    })

    it('throws when the admin refuses an unknown-intent report (404), so the executor retries then drops it', async () =>
    {
        service.Unknown.add('cpu-x')
        await assert.rejects(() => channel.Report('cpu-x', ControlPlaneIntentStatus.Done, 'sha256:' + 'b'.repeat(64)), UpgradeChannelUnavailableError)
        assert.deepEqual(service.Reports, [])
    })

    it('a wrong bearer is refused 401 and reaches neither pull nor report', async () =>
    {
        const addr = app.Address()
        const wrong = new HttpUpgradeChannel('http://' + addr.address + ':' + String(addr.port), InternalApiCredential.FromSecret(Buffer.from('y'.repeat(40)), ControlPlaneExecutorLink.CredentialLabel))
        service.Pending = [{ id: 'cpu-1', component: PlatformAdmin, envelope: Envelope('n1') }]
        await assert.rejects(() => wrong.PullPending([PlatformAdmin]), UpgradeChannelUnavailableError)
        await assert.rejects(() => wrong.Report('cpu-1', ControlPlaneIntentStatus.Done, 'sha256:' + 'a'.repeat(64)), UpgradeChannelUnavailableError)
        assert.deepEqual(service.Reports, [])
    })

    it('refuses a malformed report body (unknown status) with 400 before the service is touched', async () =>
    {
        const addr = app.Address()
        const response = await fetch('http://' + addr.address + ':' + String(addr.port) + ControlPlaneExecutorLink.ReportPath, {
            method: 'POST',
            headers: { authorization: InternalApiCredential.FromFile(secretFile, ControlPlaneExecutorLink.CredentialLabel).AuthorizationValue(), 'content-type': 'application/json' },
            body: JSON.stringify({ id: 'cpu-1', status: 'nonsense' }),
        })
        assert.equal(response.status, 400)
        assert.deepEqual(service.Reports, [])
    })
})
