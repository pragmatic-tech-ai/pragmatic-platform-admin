import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ConsoleEnv } from '../console-env.js'

describe('ConsoleEnv', () =>
{
    it('reads a flag as true only for the exact text true or 1', () =>
    {
        assert.equal(ConsoleEnv.ReadsTrue('true'), true)
        assert.equal(ConsoleEnv.ReadsTrue('1'), true)
        for (const other of [undefined, '', 'TRUE', 'yes', '0', 'false'])
        {
            assert.equal(ConsoleEnv.ReadsTrue(other), false, String(other))
        }
    })

    it('keeps the conventions the console composes with', () =>
    {
        assert.deepEqual([ConsoleEnv.EnvPortFloor, ConsoleEnv.MasterKeyFileName, ConsoleEnv.ParentSegment, ConsoleEnv.DistSegment, ConsoleEnv.MaxPort], [8100, 'master.key', '..', 'dist', 65535])
    })
})
