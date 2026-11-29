import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HiveLevel as CustomerHiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { ComponentReport, ComponentState, HiveLevel, HiveReport } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { Channel, ReleaseApp } from '@pragmatic-tech-ai/pragmatic-release-toolkit'
import { ReleaseState, type ManifestRecord } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { HiveChannelWorld } from '../../hive-channel/tests/hive-channel-world.js'
import { PlatformHiveOrchestratorFactory } from '../../platform-hive-orchestrator-factory.js'
import type { PlatformDeploymentRegistry } from '../../platform-deployment-registry.js'
import { RolloutFixture } from '../../tests/rollout-fixture.js'
import { RegistryAuthorizer, RegistryRefusal } from '../registry-authorizer.js'

class AuthorizerCases
{
    public static readonly First = '0.1.0-early.20'
    public static readonly Second = '0.1.0-early.21'
    public static readonly Server = 'pragmatic-tech-ai/' + ReleaseApp.EnvServer
    public static readonly Agent = 'pragmatic-tech-ai/' + ReleaseApp.HiveAgent

    public static Digest(seed: string): string
    {
        return 'sha256:' + seed.repeat(64).slice(0, 64)
    }

    public static Release(version: string, seeds: Partial<Record<ReleaseApp, string>>, channel?: Channel): ManifestRecord
    {
        const images: Partial<Record<ReleaseApp, { repository: string; digest: string }>> = {}
        for (const [app, seed] of Object.entries(seeds) as [ReleaseApp, string][])
        {
            images[app] = { repository: 'ghcr.io/pragmatic-tech-ai/' + app, digest: AuthorizerCases.Digest(seed) }
        }
        return { id: version, image: 'ghcr.io/pragmatic-tech-ai/pragmatic-env-server@' + AuthorizerCases.Digest('e'), publishedAt: '2026-11-24T00:00:00.000Z', ...(channel === undefined ? {} : { channel }), release: { state: ReleaseState.Verified, images } }
    }

    public static async World(): Promise<{ world: HiveChannelWorld, hive: FakeHiveAgent, deployments: PlatformDeploymentRegistry, authorizer: RegistryAuthorizer }>
    {
        const world = await HiveChannelWorld.Create()
        const hive = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await hive.Enrol(await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Enrolled), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        const dir = mkdtempSync(join(tmpdir(), 'registry-authorizer-'))
        const deployments = await RolloutFixture.Create(dir, world.Directory, new PlatformHiveOrchestratorFactory(undefined, dir))
        return { world, hive, deployments, authorizer: new RegistryAuthorizer(world.Directory, deployments, world.Observations) }
    }

    public static Report(version: string): HiveReport
    {
        return HiveReport.Create({ EngineVersion: version, Components: [new ComponentReport(ReleaseApp.HiveAgent, ComponentState.Ready, version)], Environments: [], Intents: [] })
    }
}

describe('RegistryAuthorizer', () =>
{
    const C = AuthorizerCases

    it('an admitted release\'s digest is allowed', async () =>
    {
        const { hive, deployments, authorizer } = await C.World()
        await deployments.ImportRelease(C.Release(C.First, { [ReleaseApp.EnvServer]: '1', [ReleaseApp.HiveAgent]: 'a' }))
        await deployments.Gate(HiveChannelWorld.TenantA, C.First)
        assert.deepEqual((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).ToJson(), { Allowed: true })
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Agent, C.Digest('a'))).Allowed, true)
    })

    it('a digest the platform never released, or asked under another repository, is not-admitted', async () =>
    {
        const { hive, deployments, authorizer } = await C.World()
        await deployments.ImportRelease(C.Release(C.First, { [ReleaseApp.EnvServer]: '1' }))
        await deployments.Gate(HiveChannelWorld.TenantA, C.First)
        assert.deepEqual((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('9'))).ToJson(), { Allowed: false, Reason: RegistryRefusal.NotAdmitted })
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Agent, C.Digest('1'))).Reason, RegistryRefusal.NotAdmitted)
    })

    it('a digest of a release outside the hive\'s channels is not-admitted', async () =>
    {
        const { hive, deployments, authorizer } = await C.World()
        await deployments.ImportRelease(C.Release(C.Second, { [ReleaseApp.EnvServer]: '2' }, Channel.EarlyAccess))
        await deployments.Gate(HiveChannelWorld.TenantA, C.Second)
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('2'))).Allowed, true)
        await deployments.SetChannels(HiveChannelWorld.TenantA, [Channel.Stable])
        assert.deepEqual((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('2'))).ToJson(), { Allowed: false, Reason: RegistryRefusal.NotAdmitted })
        await deployments.ImportRelease(C.Release(C.First, { [ReleaseApp.EnvServer]: '3' }))
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('3'))).Reason, RegistryRefusal.NotAdmitted, 'not gated for the tenant')
    })

    it('the release the hive reports running is allowed without a gate', async () =>
    {
        const { world, hive, deployments, authorizer } = await C.World()
        await deployments.ImportRelease(C.Release(C.First, { [ReleaseApp.EnvServer]: '1' }))
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).Reason, RegistryRefusal.NotAdmitted)
        await world.Observations.RecordReport(hive.Self.Id, C.Report(C.First))
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).Allowed, true)
        await world.Observations.RecordReport(hive.Self.Id, C.Report(C.Second))
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).Reason, RegistryRefusal.NotAdmitted, 'the newer report supersedes the older release')
    })

    it('a withdrawn release is withdrawn even if running', async () =>
    {
        const { world, hive, deployments, authorizer } = await C.World()
        await deployments.ImportRelease(C.Release(C.First, { [ReleaseApp.EnvServer]: '1' }))
        await deployments.Gate(HiveChannelWorld.TenantA, C.First)
        await world.Observations.RecordReport(hive.Self.Id, C.Report(C.First))
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).Allowed, true)
        await deployments.SetWithdrawn(C.First, true, 'bad build', 'op')
        assert.deepEqual((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).ToJson(), { Allowed: false, Reason: RegistryRefusal.Withdrawn })
        await deployments.SetWithdrawn(C.First, false)
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).Allowed, true)
    })

    it('a digest shared by a withdrawn and an admitted release is allowed', async () =>
    {
        const { hive, deployments, authorizer } = await C.World()
        await deployments.ImportRelease(C.Release(C.First, { [ReleaseApp.EnvServer]: '1' }))
        await deployments.ImportRelease(C.Release(C.Second, { [ReleaseApp.EnvServer]: '1' }))
        await deployments.Gate(HiveChannelWorld.TenantA, C.First)
        await deployments.Gate(HiveChannelWorld.TenantA, C.Second)
        await deployments.SetWithdrawn(C.First, true, 'bad build', 'op')
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).Allowed, true)
    })

    it('a revoked hive is refused until restored', async () =>
    {
        const { world, hive, deployments, authorizer } = await C.World()
        await deployments.ImportRelease(C.Release(C.First, { [ReleaseApp.EnvServer]: '1' }))
        await deployments.Gate(HiveChannelWorld.TenantA, C.First)
        await world.Directory.SetRegistryRevoked(hive.Self.Id, true)
        assert.deepEqual((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).ToJson(), { Allowed: false, Reason: RegistryRefusal.Revoked })
        await world.Directory.SetRegistryRevoked(hive.Self.Id, false)
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).Allowed, true)
    })

    it('an unknown hive and a hive that left are unknown-hive', async () =>
    {
        const { world, hive, deployments, authorizer } = await C.World()
        await deployments.ImportRelease(C.Release(C.First, { [ReleaseApp.EnvServer]: '1' }))
        await deployments.Gate(HiveChannelWorld.TenantA, C.First)
        assert.equal((await authorizer.Authorize('nobody', C.Server, C.Digest('1'))).Reason, RegistryRefusal.UnknownHive)
        await world.Directory.MarkHiveLeft(hive.Self.Id)
        assert.equal((await authorizer.Authorize(hive.Self.Id, C.Server, C.Digest('1'))).Reason, RegistryRefusal.UnknownHive)
    })
})
