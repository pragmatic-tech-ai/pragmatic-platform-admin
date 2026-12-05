import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { HiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { EngineInstallCommand, InvalidInstallLabelError, InvalidInstallReleaseError, InvalidInstallTenantError } from '../engine-install-command.js'

class CommandCases
{
    public static readonly Release = '0.1.0-early.7'
    public static readonly Tenant = 'acme-001'
    public static readonly Expected = 'helm install pragmatic-engine oci://ghcr.io/pragmatic-tech-ai/charts/pragmatic-engine --version 0.1.0-early.7 --namespace pragmatic-system --create-namespace --set tenant.id=acme-001 --set console.host=YOUR-CONSOLE-HOST --set tls.secretName=YOUR-TLS-SECRET'
    public static readonly StandaloneSuffix = ' --set level=standalone'
    public static readonly Unsafe = '0.1.0; rm -rf /'
    public static readonly CodePrefix = 'pe1-'
    public static readonly Label = 'acme-7x2'
    public static readonly RelayedExpected = 'helm install pragmatic-engine oci://ghcr.io/pragmatic-tech-ai/charts/pragmatic-engine --version 0.1.0-early.7 --namespace pragmatic-system --create-namespace --set level=connected --set hosted=false --set tenant.id=acme-001 --set console.host=acme-7x2.hives.pragmatic-tech.ai --set console.address=relayed-hive-subdomain --set tls.mode=self-signed'
}

describe('EngineInstallCommand', () =>
{
    const C = CommandCases
    it('enrolled and delegated install the chart at the release, no level flag', () =>
    {
        assert.equal(EngineInstallCommand.For(HiveLevel.Enrolled, C.Release, C.Tenant), C.Expected)
        assert.equal(EngineInstallCommand.For(HiveLevel.Delegated, C.Release, C.Tenant), C.Expected)
    })

    it('install command for standalone carries --set level=standalone and no code', () =>
    {
        const command = EngineInstallCommand.For(HiveLevel.Standalone, C.Release, C.Tenant)
        assert.equal(command, C.Expected + C.StandaloneSuffix)
        assert.ok(!command.includes(C.CodePrefix))
    })

    it('the command carries the tenant id, console host and TLS Secret placeholders and nothing secret', () =>
    {
        const command = EngineInstallCommand.For(HiveLevel.Enrolled, C.Release, C.Tenant)
        assert.ok(command.includes(' --set tenant.id=acme-001'))
        assert.ok(command.includes(' --set console.host=YOUR-CONSOLE-HOST'))
        assert.ok(command.includes(' --set tls.secretName=YOUR-TLS-SECRET'))
        assert.ok(!/[<>|;&$`]/.test(command), 'pasted unedited, no shell metacharacter')
        assert.ok(!/password|token|pe1-|secrets\./i.test(command), 'nothing secret: no password, token, code or secrets.* value')
        assert.throws(() => EngineInstallCommand.For(HiveLevel.Enrolled, C.Release, 'acme; rm -rf /'), InvalidInstallTenantError)
        assert.throws(() => EngineInstallCommand.For(HiveLevel.Enrolled, C.Release, 'Acme'), InvalidInstallTenantError)
    })

    it('a release that is not a version is refused', () =>
    {
        assert.throws(() => EngineInstallCommand.For(HiveLevel.Enrolled, C.Unsafe, C.Tenant), InvalidInstallReleaseError)
    })

    it('renders the own-domain command unchanged when no console address is chosen', () =>
    {
        assert.equal(EngineInstallCommand.For(HiveLevel.Enrolled, C.Release, C.Tenant), C.Expected)
    })

    it('renders the relayed command with self-signed TLS and no TLS secret', () =>
    {
        const command = EngineInstallCommand.Relayed(HiveLevel.Enrolled, C.Release, C.Tenant, C.Label)
        assert.equal(command, C.RelayedExpected)
        assert.doesNotMatch(command, /tls\.secretName|YOUR-|acme\.?directory/i)
        assert.equal(EngineInstallCommand.Relayed(HiveLevel.Delegated, C.Release, C.Tenant, C.Label), C.RelayedExpected)
    })

    it('refuses a label that is not a valid subdomain label', () =>
    {
        for (const bad of ['Not A Label', 'a.b', 'acme; rm -rf /', '-lead', 'trail-', ''])
        {
            assert.throws(() => EngineInstallCommand.Relayed(HiveLevel.Enrolled, C.Release, C.Tenant, bad), InvalidInstallLabelError, bad)
        }
        assert.throws(() => EngineInstallCommand.Relayed(HiveLevel.Enrolled, C.Unsafe, C.Tenant, C.Label), InvalidInstallReleaseError)
        assert.throws(() => EngineInstallCommand.Relayed(HiveLevel.Enrolled, C.Release, 'Acme', C.Label), InvalidInstallTenantError)
    })
})
