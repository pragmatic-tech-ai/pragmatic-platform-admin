import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SyncedGroupsProtocol } from '../synced-groups-wire.js'

/** Reads the environment server's declaration (a sibling checkout) so a drifted method string fails here, not on the hive. */
class EnvServerContract
{
    public static readonly SourceUrl = new URL('../../../../pragmatic-env-server/server/src/host/synced-groups-protocol.ts', import.meta.url)
    public static readonly InjectPattern = /Inject = new RequestType<[^>]*>\('([^']+)'\)/
}

test('the method string is pinned', () =>
{
    assert.equal(SyncedGroupsProtocol.Inject.method, 'admin/synced-groups/inject')
})

test('the method string equals the environment server\'s literal', { skip: !existsSync(fileURLToPath(EnvServerContract.SourceUrl)) && 'pragmatic-env-server is not checked out beside this repo' }, () =>
{
    const source = readFileSync(fileURLToPath(EnvServerContract.SourceUrl), 'utf-8')
    assert.equal(EnvServerContract.InjectPattern.exec(source)?.[1], SyncedGroupsProtocol.Inject.method)
})
