import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ConnectorCredentialsProtocol } from '../connector-credentials-wire.js'

/** Reads the environment server's declaration (a sibling checkout) so a drifted method string fails here, not on the hive. */
class EnvServerContract
{
    public static readonly SourceUrl = new URL('../../../../pragmatic-env-server/server/src/host/connector-credentials-protocol.ts', import.meta.url)
    public static readonly SetPattern = /Set = new RequestType<[^>]*>\('([^']+)'\)/
    public static readonly GetPattern = /Get = new RequestType<[^>]*>\('([^']+)'\)/
}

test('the method strings are pinned', () =>
{
    assert.equal(ConnectorCredentialsProtocol.Set.method, 'admin/connector-credentials/set')
    assert.equal(ConnectorCredentialsProtocol.Get.method, 'admin/connector-credentials/get')
})

test('the method strings equal the environment server\'s literals', { skip: !existsSync(fileURLToPath(EnvServerContract.SourceUrl)) && 'pragmatic-env-server is not checked out beside this repo' }, () =>
{
    const source = readFileSync(fileURLToPath(EnvServerContract.SourceUrl), 'utf-8')
    assert.equal(EnvServerContract.SetPattern.exec(source)?.[1], ConnectorCredentialsProtocol.Set.method)
    assert.equal(EnvServerContract.GetPattern.exec(source)?.[1], ConnectorCredentialsProtocol.Get.method)
})
