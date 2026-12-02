import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HostedClusterRefMissingError, HostedHiveOrchestratorFactory, LegacyKubeconfigContextRetiredError } from '../hosted-hive-orchestrator-factory.js'
import { HostedKubeconfig } from '../hosted-kubeconfig.js'
import { UnsupportedBackendError, HiveBackend, InfraMode, type HiveRecord } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { NoInfraTargetBackendError } from '../no-infra-target.js'
import { RegistryRefImageDigest } from '../image-digest.js'
import { ControlPlaneServer } from '../server.js'
import { InfraTargetMode } from '../infra-target-mode.js'
import { InfraTargetModes } from '../infra-target-mode.js'

class HostedFixture
{
    public static readonly Context = 'pragmatic-hive'
    public static readonly Setting = 'PRAGMATIC_ADMIN_KUBECONFIG_FILE'
    public static readonly BadFileCopy = 'PRAGMATIC_ADMIN_KUBECONFIG_FILE must name a readable kubeconfig file'
    public static readonly MissingRefCopy = "a hosted hive must name its cluster's kubeconfig context (configRef)"
    public static readonly Kubeconfig = 'apiVersion: v1\nkind: Config\nclusters:\n- name: pragmatic-hive\n  cluster:\n    server: https://100.64.0.3:16443\ncontexts: []\nusers: []\n'
    public static readonly NotKubeconfig = 'secret-looking-text: do-not-echo-me\n'
    public static readonly SecretText = 'do-not-echo-me'
    public static readonly JsonKubeconfig = JSON.stringify({ apiVersion: 'v1', kind: 'Config', clusters: [], contexts: [], users: [] })
    public static readonly HiveId = 'pragmatic'
    public static readonly DataDir = 'hosted-mode-data'
    public static readonly FileDirPrefix = 'hosted-kubeconfig-'
    public static readonly FileName = 'hosted_kubeconfig'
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

    public static WithFile(content: string | undefined, body: (path: string) => void): void
    {
        const dir = mkdtempSync(join(tmpdir(), HostedFixture.FileDirPrefix))
        try
        {
            const path = join(dir, HostedFixture.FileName)
            if (content !== undefined)
            {
                writeFileSync(path, content)
            }
            body(path)
        }
        finally
        {
            rmSync(dir, { recursive: true, force: true })
        }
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

describe('HostedKubeconfig.Apply', () =>
{
    it('sets KUBECONFIG to a valid kubeconfig file', () =>
    {
        HostedFixture.WithFile(HostedFixture.Kubeconfig, path =>
        {
            const env: NodeJS.ProcessEnv = { [HostedFixture.Setting]: path }
            HostedKubeconfig.Apply(env)
            assert.equal(env.KUBECONFIG, path)
        })
    })

    it('takes an unset setting as no shared kubeconfig; refuses a missing file and a non-kubeconfig file with the copy, never the content', () =>
    {
        const unset: NodeJS.ProcessEnv = {}
        HostedKubeconfig.Apply(unset)
        assert.equal(unset.KUBECONFIG, undefined, 'unset: no shared kubeconfig (placed hives carry their own credential)')
        HostedFixture.WithFile(undefined, path =>
        {
            assert.throws(() => HostedKubeconfig.Apply({ [HostedFixture.Setting]: path }), { message: HostedFixture.BadFileCopy })
        })
        HostedFixture.WithFile(HostedFixture.NotKubeconfig, path =>
        {
            const env: NodeJS.ProcessEnv = { [HostedFixture.Setting]: path }
            assert.throws(() => HostedKubeconfig.Apply(env), (err: unknown) =>
                err instanceof Error && err.message === HostedFixture.BadFileCopy && !err.message.includes(HostedFixture.SecretText))
            assert.equal(env.KUBECONFIG, undefined)
        })
    })

    it('accepts a JSON kubeconfig, which kubectl reads too', () =>
    {
        HostedFixture.WithFile(HostedFixture.JsonKubeconfig, path =>
        {
            const env: NodeJS.ProcessEnv = { [HostedFixture.Setting]: path }
            HostedKubeconfig.Apply(env)
            assert.equal(env.KUBECONFIG, path)
        })
    })

    it('refuses a directory (unreadable as a file) with the copy', () =>
    {
        const dir = mkdtempSync(join(tmpdir(), 'hosted-kubeconfig-dir-'))
        try
        {
            assert.throws(() => HostedKubeconfig.Apply({ [HostedFixture.Setting]: dir }), { message: HostedFixture.BadFileCopy })
        }
        finally
        {
            chmodSync(dir, 0o755)
            rmSync(dir, { recursive: true, force: true })
        }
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
