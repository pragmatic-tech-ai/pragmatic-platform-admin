import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { AppHost, AppHostConfig, InternalApiCredential, InternalApiGuard, ProblemMapper, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { HostHealth } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { HttpUpgradeChannel, UpgradeChannelUnavailableError } from '../../control-plane-executor/http-upgrade-channel.js'
import type { HostRecord } from '../../hosts/host-record.js'
import { ControlPlaneExecutorLink } from '../control-plane-executor-link.js'
import { ControlPlaneExecutorRoutes, type IControlPlaneHostDirectory, type IControlPlaneOrderService } from '../control-plane-executor-routes.js'

/** Hands out the host records it is given. */
class FakeHosts implements IControlPlaneHostDirectory
{
    public Records: HostRecord[] = []

    public List(): readonly HostRecord[]
    {
        return this.Records
    }

    /** A record of `machine` that last reported `ageMs` before `now`. */
    public static Record(machine: string, now: Date, ageMs: number): HostRecord
    {
        return {
            machine,
            agentVersion: '0.1.0',
            lastReportAt: new Date(now.getTime() - ageMs).toISOString(),
            lastReport: { Health: HostHealth.Healthy },
        } as unknown as HostRecord
    }
}

describe('control-plane host-health route', () =>
{
    const Now = new Date('2026-12-23T12:00:00.000Z')
    const Machine = 'hive-laptop'
    const Orders: IControlPlaneOrderService = { PendingOrders: () => [], Report: async () => undefined }
    let dir: string
    let hosts: FakeHosts
    let app: AppHost
    let url: string
    let channel: HttpUpgradeChannel

    beforeEach(async () =>
    {
        dir = mkdtempSync(join(tmpdir(), 'cp-host-health-'))
        const secretFile = join(dir, 'executor-secret')
        writeFileSync(secretFile, 'x'.repeat(40))
        const credential = InternalApiCredential.FromFile(secretFile, ControlPlaneExecutorLink.CredentialLabel)
        hosts = new FakeHosts()
        const routes = new RouteTable()
        new ControlPlaneExecutorRoutes(Orders, hosts, () => Now).MountOn(routes, new InternalApiGuard(credential))
        app = new AppHost(new AppHostConfig({ ApiPrefix: '/internal/', AllowedHosts: [] }), { Routes: routes, Problems: new ProblemMapper(() => undefined) })
        await app.Listen(0, '127.0.0.1')
        url = 'http://' + app.Address().address + ':' + String(app.Address().port)
        channel = new HttpUpgradeChannel(url, credential)
    })

    afterEach(async () =>
    {
        await app.Close()
        rmSync(dir, { recursive: true, force: true })
    })

    it('answers fresh for a machine that reported just now, preferring its newest record', async () =>
    {
        hosts.Records = [FakeHosts.Record(Machine, Now, 3_600_000), FakeHosts.Record(Machine, Now, 1_000)]
        assert.deepEqual(await channel.HostHealth(Machine), { fresh: true, lastReportAt: '2026-12-23T11:59:59.000Z', agentVersion: '0.1.0' })
    })

    it('answers not fresh for a machine whose report is old', async () =>
    {
        hosts.Records = [FakeHosts.Record(Machine, Now, 3_600_000)]
        assert.equal((await channel.HostHealth(Machine)).fresh, false)
    })

    it('answers 404 for a machine no host is enrolled under', async () =>
    {
        hosts.Records = [FakeHosts.Record('another', Now, 1_000)]
        await assert.rejects(channel.HostHealth(Machine), (error: unknown) => error instanceof UpgradeChannelUnavailableError && error.message.includes('404'))
    })

    it('refuses a request with no executor bearer', async () =>
    {
        const response = await fetch(url + ControlPlaneExecutorLink.HostHealthPath + '?' + ControlPlaneExecutorLink.MachineParam + '=' + Machine)
        assert.equal(response.status, 401)
    })
})
