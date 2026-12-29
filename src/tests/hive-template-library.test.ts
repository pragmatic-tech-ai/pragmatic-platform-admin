import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MemoryRecordMap } from '../tenant-plane/index.js'
import {
    HiveTemplateCatalog,
    HiveTemplateLibrary,
    TemplateSourceRegistry,
    TemplateCapability,
    GovernanceTier,
    TemplatePayloadKind,
    TemplateParameterType,
    TemplateSourceKind,
    TemplateLibraryConflictError,
    type HiveTemplateRecord,
    type TemplateSourceRecord,
} from '../hive-template-library.js'

function library(): HiveTemplateLibrary
{
    return new HiveTemplateLibrary(
        new HiveTemplateCatalog(new MemoryRecordMap<HiveTemplateRecord>()),
        new TemplateSourceRegistry(new MemoryRecordMap<TemplateSourceRecord>()))
}

function template(id: string): HiveTemplateRecord
{
    return {
        id,
        version: '1.0.0',
        displayName: id,
        payload: { kind: TemplatePayloadKind.Helm, components: [{ name: 'app', chart: 'oci://example/app' }] },
        parameters: [{ name: 'host', type: TemplateParameterType.String, required: true }],
        placement: { slots: 1, singleton: false },
        capabilities: [TemplateCapability.Ingress],
        governance: { defaultTier: GovernanceTier.Autonomous },
        updatedAt: '1970-01-01T00:00:00.000Z',
    }
}

function source(id: string): TemplateSourceRecord
{
    return { id, displayName: id, kind: TemplateSourceKind.Oci, endpoint: 'oci://registry.example/templates', enabled: true }
}

test('the catalog always lists the built-in global pragmatic-env template, read-only', async () =>
{
    const lib = library()
    await lib.Load()
    const templates = lib.ListTemplates()
    const env = templates.find(t => t.id === 'pragmatic-env')
    assert.ok(env !== undefined, 'pragmatic-env is present')
    assert.equal(env.scope, 'global')
    assert.equal(env.readOnly, true)
})

test('publishing a template adds it to the org catalog, editable', async () =>
{
    const lib = library()
    await lib.Load()
    const dto = await lib.PublishTemplate(template('acme-web'))
    assert.equal(dto.scope, 'org-catalog')
    assert.equal(dto.readOnly, false)
    assert.notEqual(dto.updatedAt, '1970-01-01T00:00:00.000Z', 'publish stamps a fresh update time')
    const got = lib.GetTemplate('acme-web')
    assert.ok(got !== undefined && got.displayName === 'acme-web')
})

test('deleting an org-catalog template removes it; deleting a global template is refused', async () =>
{
    const lib = library()
    await lib.Load()
    await lib.PublishTemplate(template('acme-web'))
    await lib.DeleteTemplate('acme-web')
    assert.equal(lib.GetTemplate('acme-web'), undefined)
    await assert.rejects(() => lib.DeleteTemplate('pragmatic-env'), TemplateLibraryConflictError)
})

test('sources list the built-ins and the Docker Hub predefined source plus configured sources; counts resolve', async () =>
{
    const lib = library()
    await lib.Load()
    await lib.PublishTemplate(template('acme-web'))
    await lib.AddSource(source('mirror'))
    const sources = lib.ListSources()
    const ids = sources.map(s => s.id)
    assert.deepEqual(ids, ['pragmatic', 'org-catalog', 'docker-hub', 'mirror'])
    assert.equal(sources.find(s => s.id === 'org-catalog')?.templateCount, 1)
    assert.equal(sources.find(s => s.id === 'pragmatic')?.builtIn, true)
    assert.equal(sources.find(s => s.id === 'mirror')?.builtIn, false)
    // The predefined Docker Hub source: a built-in image catalog (kind docker-hub), always on, no templates enumerated.
    const dockerHub = sources.find(s => s.id === 'docker-hub')
    assert.equal(dockerHub?.kind, 'docker-hub')
    assert.equal(dockerHub?.scope, 'predefined')
    assert.equal(dockerHub?.builtIn, true)
    assert.equal(dockerHub?.enabled, true)
    assert.equal(dockerHub?.endpoint, 'docker.io')
})

test('the Docker Hub predefined source cannot be removed or added over', async () =>
{
    const lib = library()
    await lib.Load()
    await assert.rejects(() => lib.RemoveSource('docker-hub'), TemplateLibraryConflictError)
    await assert.rejects(() => lib.AddSource(source('docker-hub')), TemplateLibraryConflictError)
})

test('a configured source can be disabled; a built-in source cannot be removed or added over', async () =>
{
    const lib = library()
    await lib.Load()
    await lib.AddSource(source('mirror'))
    const disabled = await lib.SetSourceEnabled('mirror', false)
    assert.equal(disabled?.enabled, false)
    await lib.RemoveSource('mirror')
    assert.equal(lib.ListSources().find(s => s.id === 'mirror'), undefined)
    await assert.rejects(() => lib.RemoveSource('pragmatic'), TemplateLibraryConflictError)
    await assert.rejects(() => lib.AddSource(source('org-catalog')), TemplateLibraryConflictError)
})

test('setting enabled on an unknown configured source returns undefined (not found)', async () =>
{
    const lib = library()
    await lib.Load()
    assert.equal(await lib.SetSourceEnabled('nope', true), undefined)
})
