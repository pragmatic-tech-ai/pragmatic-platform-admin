import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import type { IEnvironmentService, IGraphService } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { ControlPlaneHost } from '../control-plane-host.js'
import type { HiveObservationRegistry } from '../hive-observation-record.js'
import type { PlatformDeploymentRegistry } from '../platform-deployment-registry.js'
import type { PlatformDirectory } from '../platform-directory.js'
import type { TenantProvisioningService } from '../tenant-provisioning-service.js'
import { TwoTokenOperator } from './two-operator-fixture.js'

class RemovedRoutes
{
    public static readonly Loopback = '127.0.0.1'
    public static readonly TempPrefix = 'cp-removed-routes-'
    public static readonly NotFound = 404
    public static readonly Paths: readonly string[] = [
        '/api/hives/h1/rollout-registration', '/api/hives/h1/bootstrap', '/api/hives/h1/agent-install', '/api/hives/h1/console-install'
    ]
    public static readonly Methods: readonly string[] = ['GET', 'POST']
    public static readonly Cookie = 'cp_session=' + TwoTokenOperator.FullToken
    public static readonly JsonType = 'application/json'
    public static readonly EmptyJson = '{}'

    public static Send(host: ControlPlaneHost, method: string, path: string): Promise<number>
    {
        const addr = host.Address()
        const headers = { 'content-type': RemovedRoutes.JsonType, cookie: RemovedRoutes.Cookie }
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: addr.address, port: addr.port, method, path, headers }, res =>
            {
                res.resume()
                res.on('end', () => resolve(res.statusCode ?? 0))
            })
            req.on('error', reject)
            req.end(method === 'POST' ? RemovedRoutes.EmptyJson : undefined)
        })
    }
}

describe('removed operator routes', () =>
{
    let root: string
    let host: ControlPlaneHost

    beforeEach(async () =>
    {
        root = mkdtempSync(join(tmpdir(), RemovedRoutes.TempPrefix))
        const sessions = await TwoTokenOperator.Sessions()
        host = new ControlPlaneHost({ Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: root, Operator: new TwoTokenOperator(),
            Sessions: sessions.Sessions, Directory: {} as PlatformDirectory, Deployments: {} as PlatformDeploymentRegistry,
            Provisioning: {} as TenantProvisioningService, Observations: {} as HiveObservationRegistry, TrustedProxy: false })
        await host.Listen(0, RemovedRoutes.Loopback)
    })

    afterEach(async () =>
    {
        await host.Close()
        rmSync(root, { recursive: true, force: true })
    })

    it('the removed operator routes answer 404', async () =>
    {
        for (const path of RemovedRoutes.Paths)
        {
            for (const method of RemovedRoutes.Methods)
            {
                assert.deepEqual([method, path, await RemovedRoutes.Send(host, method, path)], [method, path, RemovedRoutes.NotFound])
            }
        }
    })
})
