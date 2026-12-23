import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { HiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { PlatformHiveRecords, type PlatformHiveRecord } from '../platform-records.js'

describe('PlatformHiveRecords.TakesEnvironmentIntents', () =>
{
    const PublicKey = 'ed25519:test-key'
    const LeftAt = '2026-01-01T00:00:00.000Z'

    function Hive(overrides: Partial<PlatformHiveRecord>): PlatformHiveRecord
    {
        return { id: 'h', tenantId: 't', displayName: 'H', ...overrides } as PlatformHiveRecord
    }

    it('is true for an enrolled Enrolled or Delegated hive (every hive that TakesIntents)', () =>
    {
        assert.equal(PlatformHiveRecords.TakesEnvironmentIntents(Hive({ level: HiveLevel.Enrolled, publicKey: PublicKey })), true)
        assert.equal(PlatformHiveRecords.TakesEnvironmentIntents(Hive({ level: HiveLevel.Delegated, publicKey: PublicKey })), true)
    })

    it('is true for an enrolled Hosted hive (its environments stay console-owned) and a level-less one on our machines', () =>
    {
        assert.equal(PlatformHiveRecords.TakesEnvironmentIntents(Hive({ level: HiveLevel.Hosted, publicKey: PublicKey })), true)
        assert.equal(PlatformHiveRecords.TakesEnvironmentIntents(Hive({ publicKey: PublicKey })), true)
    })

    it('is false for a Hosted hive installed by push (no key), a left hive, and a Standalone hive', () =>
    {
        assert.equal(PlatformHiveRecords.TakesEnvironmentIntents(Hive({ level: HiveLevel.Hosted })), false)
        assert.equal(PlatformHiveRecords.TakesEnvironmentIntents(Hive({ level: HiveLevel.Hosted, publicKey: PublicKey, leftAt: LeftAt })), false)
        assert.equal(PlatformHiveRecords.TakesEnvironmentIntents(Hive({ level: HiveLevel.Standalone, publicKey: PublicKey })), false)
    })

    it('does not change TakesIntents: an enrolled Hosted hive still takes no (non-environment) intents', () =>
    {
        assert.equal(PlatformHiveRecords.TakesIntents(Hive({ level: HiveLevel.Hosted, publicKey: PublicKey })), false)
    })
})
