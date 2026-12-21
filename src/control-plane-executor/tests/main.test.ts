import { strict as assert } from 'node:assert'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { ControlPlaneExecutorConfigError, ControlPlaneExecutorHost } from '../main.js'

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
})
