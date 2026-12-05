import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationLevels } from '../automation-levels.js'

describe('AutomationLevels.SettingOptions', () =>
{
    it('offers only Default for a None ceiling', () =>
    {
        assert.deepEqual(AutomationLevels.SettingOptions('none').map(o => o.Value), [''])
    })

    it('offers Default, Supervised and None for a Supervised ceiling', () =>
    {
        assert.deepEqual(AutomationLevels.SettingOptions('supervised').map(o => o.Value), ['', 'supervised', 'none'])
    })

    it('offers Default and every level for an Autonomous ceiling', () =>
    {
        assert.deepEqual(AutomationLevels.SettingOptions('autonomous').map(o => o.Value), ['', 'autonomous', 'supervised', 'none'])
    })

    it("names the Default option as equal to the ceiling", () =>
    {
        assert.match(AutomationLevels.SettingOptions('supervised')[0]!.Label, /Default/)
    })
})

describe('AutomationLevels.PrincipalLevelOptions', () =>
{
    it('offers every level at or below the ceiling, highest first', () =>
    {
        assert.deepEqual(AutomationLevels.PrincipalLevelOptions('supervised').map(o => o.Value), ['supervised', 'none'])
        assert.deepEqual(AutomationLevels.PrincipalLevelOptions('autonomous').map(o => o.Value), ['autonomous', 'supervised', 'none'])
        assert.deepEqual(AutomationLevels.PrincipalLevelOptions('none').map(o => o.Value), ['none'])
    })
})
