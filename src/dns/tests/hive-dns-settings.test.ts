import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HiveDnsSettingError, HiveDnsSettings } from '../hive-dns-settings.js'

class SettingCases
{
    public static readonly Root = mkdtempSync(join(tmpdir(), 'hive-dns-settings-'))
    public static readonly Zone = 'f'.repeat(32)

    public static Env(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv
    {
        const file = join(SettingCases.Root, 'token')
        writeFileSync(file, 'cf-token')
        const env: NodeJS.ProcessEnv = {
            [HiveDnsSettings.TokenFileEnvVar]: file, [HiveDnsSettings.ZoneIdEnvVar]: SettingCases.Zone, [HiveDnsSettings.RelayAddressEnvVar]: '198.51.100.7',
        }
        for (const [key, value] of Object.entries(overrides))
        {
            if (value === undefined)
            {
                delete env[key]
            }
            else
            {
                env[key] = value
            }
        }
        return env
    }
}

describe('HiveDnsSettings', () =>
{
    after(() => rmSync(SettingCases.Root, { recursive: true, force: true }))

    it('none of the three leaves hive DNS off; all three turn it on', () =>
    {
        assert.equal(HiveDnsSettings.Of({}), undefined)
        const settings = HiveDnsSettings.Of(SettingCases.Env())
        assert.equal(settings?.ZoneId, SettingCases.Zone)
        assert.equal(settings?.RelayAddress, '198.51.100.7')
    })

    it('a part of them, a missing token file, a bad zone id or a bad address refuses the start, naming the setting', () =>
    {
        const refused = (overrides: Record<string, string | undefined>, setting: string): void =>
        {
            assert.throws(() => HiveDnsSettings.Of(SettingCases.Env(overrides)), (error: unknown) => error instanceof HiveDnsSettingError && error.message.startsWith(setting) && !error.message.includes('cf-token'))
        }
        refused({ [HiveDnsSettings.ZoneIdEnvVar]: undefined }, HiveDnsSettings.ZoneIdEnvVar)
        refused({ [HiveDnsSettings.RelayAddressEnvVar]: undefined }, HiveDnsSettings.RelayAddressEnvVar)
        refused({ [HiveDnsSettings.TokenFileEnvVar]: join(SettingCases.Root, 'nope') }, HiveDnsSettings.TokenFileEnvVar)
        refused({ [HiveDnsSettings.ZoneIdEnvVar]: 'zone' }, HiveDnsSettings.ZoneIdEnvVar)
        refused({ [HiveDnsSettings.RelayAddressEnvVar]: 'frontdoor.example' }, HiveDnsSettings.RelayAddressEnvVar)
    })
})
