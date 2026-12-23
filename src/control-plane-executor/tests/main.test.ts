import { strict as assert } from 'node:assert'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { ControlPlaneExecutorConfigError, ControlPlaneExecutorHost, ControlPlaneHostRuntime, ControlPlaneTargetField } from '../main.js'

describe('ControlPlaneExecutorHost.ReadConfig', () =>
{
    const H = ControlPlaneExecutorHost
    let dir: string
    let secretFile: string
    let trustRootFile: string
    let base: Record<string, string>

    beforeEach(() =>
    {
        dir = mkdtempSync(join(tmpdir(), 'cp-executor-main-'))
        secretFile = join(dir, 'secret')
        trustRootFile = join(dir, 'trust-root.pem')
        writeFileSync(secretFile, 'x'.repeat(40))
        const pair = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
        writeFileSync(trustRootFile, pair.publicKey)
        base = {
            [H.SecretFileEnvVar]: secretFile,
            [H.TrustRootFileEnvVar]: trustRootFile,
            [H.HostIdEnvVar]: 'frontdoor-host',
            [H.QuadletEnvVar]: join(dir, 'platform-admin.container'),
        }
    })

    afterEach(() =>
    {
        rmSync(dir, { recursive: true, force: true })
    })

    it('applies defaults and reads the platform-admin host target', () =>
    {
        const config = H.ReadConfig(base)
        assert.equal(config.AdminUrl, 'http://127.0.0.1:7001')
        assert.equal(config.HostId, 'frontdoor-host')
        assert.deepEqual(config.Components, ['platform-admin'])
        assert.equal(config.PollIntervalMs, 15_000)
        const target = config.Targets.get('platform-admin')
        assert.ok(target !== undefined)
        assert.deepEqual([target.Unit, target.PostgresContainer, target.Database, target.DumpDirectory, target.HealthUrl],
            ['platform-admin', 'platform-admin-postgres', 'platform_admin', '/var/lib/padmin', 'http://127.0.0.1:7000/healthz'])
    })

    it('honours overrides for the admin url, components and host target', () =>
    {
        const config = H.ReadConfig({ ...base, [H.AdminUrlEnvVar]: 'http://127.0.0.1:9001', [H.ComponentsEnvVar]: 'platform-admin', [H.UnitEnvVar]: 'padmin', [H.HealthUrlEnvVar]: 'http://127.0.0.1:7010/healthz' })
        assert.equal(config.AdminUrl, 'http://127.0.0.1:9001')
        assert.equal(config.Targets.get('platform-admin')?.Unit, 'padmin')
        assert.equal(config.Targets.get('platform-admin')?.HealthUrl, 'http://127.0.0.1:7010/healthz')
    })

    it('builds a host target for each owned component from its per-component env vars', () =>
    {
        const F = ControlPlaneTargetField
        const config = H.ReadConfig({
            ...base,
            [H.ComponentsEnvVar]: 'platform-admin,platform-edge,ledger',
            [H.EnvVarFor('platform-edge', F.Quadlet)]: join(dir, 'platform-edge.container'),
            [H.EnvVarFor('ledger', F.Quadlet)]: join(dir, 'ledger.container'),
        })
        assert.deepEqual([...config.Components], ['platform-admin', 'platform-edge', 'ledger'])
        const edge = config.Targets.get('platform-edge')
        assert.ok(edge !== undefined)
        // platform-edge is stateless: its Postgres/database fields stay empty (its roll never dumps) and it has its own port.
        assert.deepEqual([edge.Unit, edge.PostgresContainer, edge.Database, edge.HealthUrl],
            ['platform-edge', '', '', 'http://127.0.0.1:7100/healthz'])
        const ledger = config.Targets.get('ledger')
        assert.deepEqual([ledger?.Unit, ledger?.PostgresContainer, ledger?.Database, ledger?.HealthUrl],
            ['ledger', 'ledger-postgres', 'ledger', 'http://127.0.0.1:8080/healthz'])
    })

    it('requires the quadlet path of each owned component, naming the missing one', () =>
    {
        const env = { ...base, [H.ComponentsEnvVar]: 'platform-admin,ledger' }
        const missing = H.EnvVarFor('ledger', ControlPlaneTargetField.Quadlet)
        assert.throws(() => H.ReadConfig(env), (error: unknown) => error instanceof ControlPlaneExecutorConfigError && error.message.includes(missing))
    })

    it('rejects an owned component that is not a known frontdoor control-plane component', () =>
    {
        const env = { ...base, [H.ComponentsEnvVar]: 'platform-admin,frontdoor-widget' }
        assert.throws(() => H.ReadConfig(env), (error: unknown) => error instanceof ControlPlaneExecutorConfigError && error.message.includes('frontdoor-widget'))
    })

    it('requires the secret, trust-root and host-id settings, naming each', () =>
    {
        for (const missing of [H.SecretFileEnvVar, H.TrustRootFileEnvVar, H.HostIdEnvVar])
        {
            const env = { ...base }
            delete env[missing]
            assert.throws(() => H.ReadConfig(env), (error: unknown) => error instanceof ControlPlaneExecutorConfigError && error.message.includes(missing))
        }
    })

    it('requires the platform-admin quadlet path when platform-admin is owned', () =>
    {
        const env = { ...base }
        delete env[H.QuadletEnvVar]
        assert.throws(() => H.ReadConfig(env), (error: unknown) => error instanceof ControlPlaneExecutorConfigError && error.message.includes(H.QuadletEnvVar))
    })

    it('rejects a poll interval that is not an integer of at least 1000', () =>
    {
        assert.throws(() => H.ReadConfig({ ...base, [H.PollIntervalEnvVar]: '500' }), ControlPlaneExecutorConfigError)
        assert.throws(() => H.ReadConfig({ ...base, [H.PollIntervalEnvVar]: 'soon' }), ControlPlaneExecutorConfigError)
        assert.equal(H.ReadConfig({ ...base, [H.PollIntervalEnvVar]: '30000' }).PollIntervalMs, 30_000)
    })

    it('rejects an unreadable trust-root file, naming the setting', () =>
    {
        assert.throws(() => H.ReadConfig({ ...base, [H.TrustRootFileEnvVar]: join(dir, 'no-such.pem') }),
            (error: unknown) => error instanceof ControlPlaneExecutorConfigError && error.message.includes(H.TrustRootFileEnvVar))
    })

    it('runs on podman with no docker target unless the runtime says docker', () =>
    {
        const config = H.ReadConfig(base)
        assert.equal(config.HostRuntime, ControlPlaneHostRuntime.Podman)
        assert.equal(config.DockerTarget, undefined)
    })

    it('builds the host-agent docker target with the launcher environment, needing no quadlet', () =>
    {
        const env = { ...base, [H.HostRuntimeEnvVar]: 'docker', [H.HostIdEnvVar]: 'hive-laptop', [H.HostAgentMeshAddressEnvVar]: '100.64.0.3', [H.HostAgentHiveSlotsEnvVar]: '3' }
        delete (env as Record<string, string>)[H.QuadletEnvVar]
        const config = H.ReadConfig(env)
        assert.deepEqual([...config.Components], ['host-agent'])
        const target = config.DockerTarget
        assert.ok(target !== undefined)
        assert.equal(target.MarkerPath, '/var/lib/pragmatic-host-agent/.control-plane-previous-image')
        assert.deepEqual([...target.Env], [
            ['PRAGMATIC_HOST_STATE_DIR', '/var/lib/pragmatic-host-agent'],
            ['PRAGMATIC_HOST_MACHINE_NAME', 'hive-laptop'],
            ['PRAGMATIC_HOST_MESH_ADDRESS', '100.64.0.3'],
            ['PRAGMATIC_HOST_HIVE_SLOTS', '3'],
            ['PRAGMATIC_HOST_TRUST_ROOT_FILE', '/etc/pragmatic-host-agent/platform-signing-key.pub'],
        ])
    })

    it('rejects an unknown runtime, and any component but host-agent under docker', () =>
    {
        assert.throws(() => H.ReadConfig({ ...base, [H.HostRuntimeEnvVar]: 'containerd' }), ControlPlaneExecutorConfigError)
        assert.throws(() => H.ReadConfig({ ...base, [H.HostRuntimeEnvVar]: 'docker', [H.ComponentsEnvVar]: 'platform-admin' }),
            (error: unknown) => error instanceof ControlPlaneExecutorConfigError && error.message.includes('platform-admin'))
    })
})
