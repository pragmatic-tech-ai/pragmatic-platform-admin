import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HostedClusterRefMissingError, HostedHiveOrchestratorFactory, LegacyKubeconfigContextRetiredError } from '../hosted-hive-orchestrator-factory.js'
import { UnsupportedBackendError, HiveBackend, InfraMode, type HiveRecord } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { NoInfraTargetBackendError } from '../no-infra-target.js'
import { RegistryRefImageDigest } from '../image-digest.js'
import { ControlPlaneServer } from '../server.js'
import { InfraTargetMode } from '../infra-target-mode.js'
import { InfraTargetModes } from '../infra-target-mode.js'

class HostedFixture
{
    public static readonly Context = 'pragmatic-hive'
    public static readonly MissingRefCopy = "a hosted hive must name its cluster's kubeconfig context (configRef)"
    public static readonly HiveId = 'pragmatic'
    public static readonly DataDir = 'hosted-mode-data'
    public static readonly CreatedAt = '2026-11-19T00:00:00.000Z'

    public static Hive(backend: HiveBackend, mode: InfraMode, configRef?: string): HiveRecord
    {
        const id = HostedFixture.HiveId
        return { id, tenantId: id, displayName: id, cluster: { backend, mode, configRef }, registry: { mode: InfraMode.Attach, endpoint: '' }, createdAt: HostedFixture.CreatedAt }
    }

    public static Factory(): HostedHiveOrchestratorFactory
    {
        return new HostedHiveOrchestratorFactory(undefined, join(tmpdir(), HostedFixture.DataDir), new RegistryRefImageDigest())
    }
}

describe('HostedHiveOrchestratorFactory', () =>
{
    it('a legacy kubeconfig-context hive refuses (hosted push needs a placed-cluster credential)', () =>
    {
        assert.throws(() => HostedFixture.Factory().For(HostedFixture.Hive(HiveBackend.Local, InfraMode.Attach, HostedFixture.Context)), (err: unknown) =>
            err instanceof LegacyKubeconfigContextRetiredError && err instanceof UnsupportedBackendError && /retired/.test(err.message) && /own cluster credential/.test(err.message))
    })

    it('refuses an attached Local hive without a configRef, with the copy, as a 400-class backend error', () =>
    {
        assert.throws(() => HostedFixture.Factory().For(HostedFixture.Hive(HiveBackend.Local, InfraMode.Attach)), (err: unknown) =>
            err instanceof HostedClusterRefMissingError && err instanceof UnsupportedBackendError && err.message === HostedFixture.MissingRefCopy)
    })

    it('never provisions: Provision is NoInfraTargetBackendError', () =>
    {
        assert.throws(() => HostedFixture.Factory().For(HostedFixture.Hive(HiveBackend.Local, InfraMode.Provision)), NoInfraTargetBackendError)
    })

    it('keeps other backends unsupported', () =>
    {
        assert.throws(() => HostedFixture.Factory().For(HostedFixture.Hive(HiveBackend.Gke, InfraMode.Attach, HostedFixture.Context)), (err: unknown) =>
            err instanceof UnsupportedBackendError && !(err instanceof HostedClusterRefMissingError) && !(err instanceof NoInfraTargetBackendError))
    })
})

describe('ControlPlaneServer.OrchestratorsOf', () =>
{
    it('none drives no hive: every hive is refused with the no-target sentence before kubectl is spawned', () =>
    {
        const factory = ControlPlaneServer.OrchestratorsOf(InfraTargetMode.None, join(tmpdir(), HostedFixture.DataDir), new RegistryRefImageDigest(), undefined as never)
        for (const [backend, mode] of [[HiveBackend.Local, InfraMode.Attach], [HiveBackend.Local, InfraMode.Provision], [HiveBackend.Gke, InfraMode.Attach]] as const)
        {
            assert.throws(() => factory.For(HostedFixture.Hive(backend, mode, HostedFixture.Context)), NoInfraTargetBackendError)
        }
    })

    it('hosted drives registered clusters, and is the only driving mode', () =>
    {
        const factory = ControlPlaneServer.OrchestratorsOf(InfraTargetMode.Hosted, join(tmpdir(), HostedFixture.DataDir), new RegistryRefImageDigest(), undefined as never)
        assert.ok(factory instanceof HostedHiveOrchestratorFactory)
        assert.throws(() => factory.For(HostedFixture.Hive(HiveBackend.Local, InfraMode.Attach, HostedFixture.Context)), LegacyKubeconfigContextRetiredError)
    })

    it('an unset setting is none, so a stale deployment never drives a hive', () =>
    {
        const factory = ControlPlaneServer.OrchestratorsOf(InfraTargetModes.Parse({}), join(tmpdir(), HostedFixture.DataDir), new RegistryRefImageDigest(), undefined as never)
        assert.throws(() => factory.For(HostedFixture.Hive(HiveBackend.Local, InfraMode.Attach, HostedFixture.Context)), NoInfraTargetBackendError)
    })
})
