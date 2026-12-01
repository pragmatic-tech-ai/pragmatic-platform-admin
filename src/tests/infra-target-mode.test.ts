import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { InfraTargetMode, InfraTargetModes } from '../infra-target-mode.js'

class ModeFixture
{
    public static readonly Setting = 'PRAGMATIC_ADMIN_INFRA_TARGET'
    public static readonly Local = 'local'
    public static readonly HostAgent = /host agent/
    public static readonly SettingName = /PRAGMATIC_ADMIN_INFRA_TARGET/
}

describe('InfraTargetModes.Parse', () =>
{
    it('defaults to none when unset or blank: no infrastructure backend', () =>
    {
        assert.equal(InfraTargetModes.Parse({}), InfraTargetMode.None)
        assert.equal(InfraTargetModes.Parse({ [ModeFixture.Setting]: '' }), InfraTargetMode.None)
    })

    it('reads none, trimmed and case-insensitive', () =>
    {
        assert.equal(InfraTargetModes.Parse({ [ModeFixture.Setting]: 'none' }), InfraTargetMode.None)
        assert.equal(InfraTargetModes.Parse({ [ModeFixture.Setting]: ' NONE ' }), InfraTargetMode.None)
    })

    it('reads hosted', () =>
    {
        assert.equal(InfraTargetModes.Parse({ [ModeFixture.Setting]: 'hosted' }), InfraTargetMode.Hosted)
        assert.equal(InfraTargetModes.Parse({ [ModeFixture.Setting]: ' Hosted ' }), InfraTargetMode.Hosted)
    })

    it('INFRA_TARGET=local refuses naming the host agent', () =>
    {
        for (const raw of [ModeFixture.Local, ' LOCAL '])
        {
            assert.throws(() => InfraTargetModes.Parse({ [ModeFixture.Setting]: raw }), (e: Error) =>
                ModeFixture.SettingName.test(e.message) && ModeFixture.HostAgent.test(e.message))
        }
    })

    it('has exactly the modes none and hosted', () =>
    {
        assert.deepEqual(Object.values(InfraTargetMode).sort(), ['hosted', 'none'])
    })

    it('refuses any other value, naming the setting', () =>
    {
        assert.throws(() => InfraTargetModes.Parse({ [ModeFixture.Setting]: 'docker' }), ModeFixture.SettingName)
    })
})
