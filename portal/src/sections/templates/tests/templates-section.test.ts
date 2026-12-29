import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { OperatorContext } from '../../../operator-context.js'
import { PageState } from '../../../shell/portal-page-view-model.js'
import { FakeControlPlane, PortalTestHost, Tick, type FakeDialogService } from '../../../shell/tests/portal-test-fixtures.js'
import { PortalNameConfirmDialogViewModel } from '../../../shell/portal-name-confirm-dialog-view-model.js'
import type { TemplateDto, TemplateSourceDto } from '../../../portal-types.js'
import { AddSourceDialogViewModel } from '../add-source-dialog-view-model.js'
import { TemplateEditorPageViewModel } from '../template-editor-page-view-model.js'
import { TemplateDetailPageViewModel } from '../template-detail-page-view-model.js'
import { TemplateSourcesPageViewModel } from '../template-sources-page-view-model.js'
import { TemplatesPageViewModel } from '../templates-page-view-model.js'
import { TemplatesSectionService } from '../templates-section-service.js'

function globalTemplate(): TemplateDto
{
    return {
        id: 'pragmatic-env', version: '1.4.0', displayName: 'Pragmatic environment',
        payload: { kind: 'helm', components: [{ name: 'engine', chart: 'oci://ghcr.io/pragmatic/charts/engine' }, { name: 'graph', chart: 'oci://ghcr.io/pragmatic/charts/graph' }] },
        parameters: [{ name: 'tenantId', type: 'string', required: true }],
        placement: { slots: 2, singleton: false }, capabilities: ['identity', 'graph', 'ingress'],
        governance: { defaultTier: 'supervised' }, updatedAt: '2026-12-01T00:00:00.000Z',
        sourceId: 'pragmatic', scope: 'global', readOnly: true,
    }
}

function orgTemplate(): TemplateDto
{
    return {
        id: 'acme-web', version: '1.0.0', displayName: 'Acme Web',
        payload: { kind: 'helm', components: [{ name: 'acme-web', chart: 'oci://ghcr.io/acme/charts/web', digest: 'sha256:abc' }] },
        parameters: [], placement: { slots: 1, singleton: false }, capabilities: ['ingress'],
        governance: { defaultTier: 'autonomous' }, updatedAt: '2026-12-20T00:00:00.000Z',
        sourceId: 'org-catalog', scope: 'org-catalog', readOnly: false,
    }
}

function builtInSources(): TemplateSourceDto[]
{
    return [
        { id: 'pragmatic', displayName: 'Pragmatic', kind: 'oci', endpoint: 'oci://ghcr.io/pragmatic/templates', enabled: true, scope: 'global', builtIn: true, templateCount: 1 },
        { id: 'org-catalog', displayName: 'Org catalog', kind: 'oci', endpoint: 'local', enabled: true, scope: 'org-catalog', builtIn: true, templateCount: 1 },
        { id: 'docker-hub', displayName: 'Docker Hub', kind: 'docker-hub', endpoint: 'docker.io', enabled: true, scope: 'predefined', builtIn: true, templateCount: 0 },
    ]
}

// A Templates section over a fake control plane and fake dialogs.
class TemplatesFixture
{
    public readonly Api = new FakeControlPlane()
    public readonly Host: PortalTestHost
    public readonly Dialogs: FakeDialogService
    public readonly Section: TemplatesSectionService

    public constructor(wireRole: string = OperatorContext.FullWireRole)
    {
        this.Api.Templates = [globalTemplate(), orgTemplate()]
        this.Api.TemplateSources = [...builtInSources(), { id: 'acme-registry', displayName: 'Acme registry', kind: 'oci', endpoint: 'oci://ghcr.io/acme/templates', credentialRef: 'acme-pull', enabled: true, scope: 'configured', builtIn: false, templateCount: 0 }]
        this.Host = new PortalTestHost(this.Api.AsClient(), wireRole)
        this.Dialogs = this.Host.UseDialogs()
        this.Section = new TemplatesSectionService(this.Host.Provider)
    }

    public get Content(): unknown
    {
        return this.Host.Host.Content
    }

    public async Page(): Promise<TemplatesPageViewModel>
    {
        this.Section.OnActivated()
        await Tick.Settle()
        const content = this.Content
        assert.ok(content instanceof TemplatesPageViewModel)
        return content
    }

    public async Sources(): Promise<TemplateSourcesPageViewModel>
    {
        const page = await this.Page()
        page.ManageSourcesCommand.Execute()
        await Tick.Settle()
        assert.ok(this.Content instanceof TemplateSourcesPageViewModel)
        return this.Content
    }

    public async Detail(id: string): Promise<TemplateDetailPageViewModel>
    {
        const page = await this.Page()
        page.Templates.ToArray().find(t => t.Id === id)?.OpenCommand.Execute()
        await Tick.Settle()
        assert.ok(this.Content instanceof TemplateDetailPageViewModel)
        return this.Content
    }

    // The editor opened from the library's New template.
    public async NewEditor(): Promise<TemplateEditorPageViewModel>
    {
        const page = await this.Page()
        page.NewCommand.Execute()
        await Tick.Settle()
        assert.ok(this.Content instanceof TemplateEditorPageViewModel)
        return this.Content
    }

    // The editor opened from a template's detail Edit.
    public async EditEditor(id: string): Promise<TemplateEditorPageViewModel>
    {
        const detail = await this.Detail(id)
        detail.EditCommand.Execute()
        await Tick.Settle()
        assert.ok(this.Content instanceof TemplateEditorPageViewModel)
        return this.Content
    }
}

describe('Templates section', () =>
{
    it('the library loads every template across sources, with source, kind, capability and tier labels', async () =>
    {
        const fx = new TemplatesFixture()
        const page = await fx.Page()
        assert.equal(page.State, PageState.Populated)
        const rows = page.Templates.ToArray()
        assert.deepEqual(rows.map(r => [r.Id, r.SourceLabel, r.KindLabel, r.CapabilitiesLabel, r.TierLabel]), [
            ['pragmatic-env', 'Global · pragmatic', 'Multi-component', 'identity, graph, ingress', 'Supervised'],
            ['acme-web', 'Org catalog', 'Single', 'ingress', 'Autonomous'],
        ])
    })

    it('the text filter narrows rows by id or display name', async () =>
    {
        const fx = new TemplatesFixture()
        const page = await fx.Page()
        page.FilterText = 'acme'
        assert.deepEqual(page.Templates.ToArray().map(r => r.Id), ['acme-web'])
        page.FilterText = ''
        assert.equal(page.Templates.Count, 2)
    })

    it('the source filter narrows rows to one source', async () =>
    {
        const fx = new TemplatesFixture()
        const page = await fx.Page()
        const orgOption = page.SourceFilters.ToArray().find(o => o.Value === 'org-catalog')
        assert.ok(orgOption !== undefined)
        page.SelectedSource = orgOption
        assert.deepEqual(page.Templates.ToArray().map(r => r.Id), ['acme-web'])
    })

    it('a read-only global template offers no Delete; an org-catalog template does', async () =>
    {
        const fx = new TemplatesFixture()
        const page = await fx.Page()
        const rows = page.Templates.ToArray()
        assert.equal(rows.find(r => r.Id === 'pragmatic-env')?.ShowsDelete, false)
        assert.equal(rows.find(r => r.Id === 'acme-web')?.ShowsDelete, true)
    })

    it('deleting an org-catalog template asks for its id, calls DeleteTemplate and reloads', async () =>
    {
        const fx = new TemplatesFixture()
        const page = await fx.Page()
        page.Templates.ToArray().find(r => r.Id === 'acme-web')?.DeleteCommand.Execute()
        await Tick.Settle()
        const confirm = fx.Dialogs.Last
        assert.ok(confirm instanceof PortalNameConfirmDialogViewModel)
        confirm.Typed = 'acme-web'
        confirm.ConfirmCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Api.TemplateCalls.includes('DeleteTemplate acme-web'))
        assert.deepEqual(page.Templates.ToArray().map(r => r.Id), ['pragmatic-env'])
    })

    it('Observer: New template is disabled and opens no editor; a delete is disabled', async () =>
    {
        const fx = new TemplatesFixture(OperatorContext.ReadOnlyWireRole)
        const page = await fx.Page()
        assert.equal(page.NewCommand.CanExecute(), false)
        assert.notEqual(page.DeniedReason, '')
        page.NewCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Content instanceof TemplatesPageViewModel)
        assert.equal(page.Templates.ToArray().find(r => r.Id === 'acme-web')?.DeleteCommand.CanExecute(), false)
    })

    it('New template opens the editor with one empty component and an editable id', async () =>
    {
        const fx = new TemplatesFixture()
        const editor = await fx.NewEditor()
        assert.equal(editor.IsEdit, false)
        assert.equal(editor.IsIdEditable, true)
        assert.equal(editor.Header, 'New template')
        assert.equal(editor.Components.Count, 1)
        assert.equal(editor.Parameters.Count, 0)
        // Every capability starts off.
        assert.deepEqual(editor.Capabilities.ToArray().map(c => c.IsOn), [false, false, false, false, false])
        // The component Source combobox lists the enabled sources (not the org catalog) plus a Custom option.
        const sourceIds = editor.Components.ToArray()[0].Sources.ToArray().map(o => o.Value.Id)
        assert.ok(sourceIds.includes('pragmatic'))
        assert.ok(sourceIds.includes('docker-hub'))
        assert.ok(sourceIds.includes('acme-registry'))
        assert.equal(sourceIds.includes('org-catalog'), false)
        assert.ok(editor.Components.ToArray()[0].Sources.ToArray().some(o => o.Value.IsCustom))
    })

    it('the editor publishes a new multi-component template with parameters, capabilities and placement', async () =>
    {
        const fx = new TemplatesFixture()
        const editor = await fx.NewEditor()
        editor.Id = 'acme-stack'
        editor.DisplayName = 'Acme Stack'
        editor.Version = '0.1.0'
        editor.Description = 'An app and its database.'
        const first = editor.Components.ToArray()[0]
        first.Name = 'web'
        // Custom source: the reference passes through as a full chart reference.
        first.SelectedSource = first.Sources.ToArray().find(o => o.Value.IsCustom)!
        first.Reference = 'oci://ghcr.io/acme/charts/web'
        first.Digest = 'sha256:web'
        editor.AddComponentCommand.Execute()
        const second = editor.Components.ToArray()[1]
        second.Name = 'db'
        // Docker Hub source: the endpoint prefixes the image reference.
        second.SelectedSource = second.Sources.ToArray().find(o => o.Value.Id === 'docker-hub')!
        second.Reference = 'library/postgres:16'
        editor.AddParameterCommand.Execute()
        const param = editor.Parameters.ToArray()[0]
        param.Name = 'size'
        param.SelectedType = param.Types.ToArray().find(t => t.Value === 'enum')!
        param.Required = true
        param.Values = 'small, large'
        editor.Capabilities.ToArray().find(c => c.Capability === 'ingress')!.IsOn = true
        editor.Capabilities.ToArray().find(c => c.Capability === 'persistence')!.IsOn = true
        editor.Slots = '2'
        editor.Memory = '512Mi'
        editor.Singleton = true
        editor.SaveCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Api.TemplateCalls.includes('PublishTemplate acme-stack'))
        const published = fx.Api.Templates.find(t => t.id === 'acme-stack')
        assert.ok(published !== undefined)
        assert.deepEqual(published.payload.components.map(c => [c.name, c.chart, c.digest]), [
            ['web', 'oci://ghcr.io/acme/charts/web', 'sha256:web'],
            ['db', 'docker.io/library/postgres:16', undefined],
        ])
        assert.deepEqual(published.parameters, [{ name: 'size', type: 'enum', required: true, values: ['small', 'large'] }])
        assert.deepEqual(published.capabilities, ['ingress', 'persistence'])
        assert.deepEqual(published.placement, { slots: 2, memory: '512Mi', singleton: true })
        assert.equal(published.governance.defaultTier, 'supervised')
        // Saving returns to the library, reloaded with the new template.
        assert.ok(fx.Content instanceof TemplatesPageViewModel)
        assert.ok(fx.Content.Templates.ToArray().some(r => r.Id === 'acme-stack'))
    })

    it('the editor reports the first validation problem and publishes nothing', async () =>
    {
        const fx = new TemplatesFixture()
        const editor = await fx.NewEditor()
        // No id, version, display name or component reference yet.
        editor.SaveCommand.Execute()
        await Tick.Settle()
        assert.notEqual(editor.CommandErrorText, '')
        assert.equal(fx.Api.TemplateCalls.some(c => c.startsWith('PublishTemplate')), false)
        // An enum parameter with no values is rejected too.
        editor.Id = 'x'
        editor.DisplayName = 'X'
        editor.Version = '1'
        const component = editor.Components.ToArray()[0]
        component.Name = 'x'
        component.SelectedSource = component.Sources.ToArray().find(o => o.Value.IsCustom)!
        component.Reference = 'oci://ghcr.io/acme/charts/x'
        editor.AddParameterCommand.Execute()
        const param = editor.Parameters.ToArray()[0]
        param.Name = 'mode'
        param.SelectedType = param.Types.ToArray().find(t => t.Value === 'enum')!
        editor.SaveCommand.Execute()
        await Tick.Settle()
        assert.notEqual(editor.CommandErrorText, '')
        assert.equal(fx.Api.TemplateCalls.some(c => c.startsWith('PublishTemplate')), false)
    })

    it('editing an org-catalog template prefills the editor and republishes under the same id', async () =>
    {
        const fx = new TemplatesFixture()
        const editor = await fx.EditEditor('acme-web')
        assert.equal(editor.IsEdit, true)
        assert.equal(editor.IsIdEditable, false)
        assert.equal(editor.Id, 'acme-web')
        // No configured source endpoint prefixes this chart, so it prefills as a Custom full reference.
        const component = editor.Components.ToArray()[0]
        assert.equal(component.SelectedSource.Value.IsCustom, true)
        assert.equal(component.Reference, 'oci://ghcr.io/acme/charts/web')
        assert.deepEqual(editor.Capabilities.ToArray().filter(c => c.IsOn).map(c => c.Capability), ['ingress'])
        editor.DisplayName = 'Acme Web 2'
        editor.Version = '1.1.0'
        editor.SaveCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Api.TemplateCalls.includes('PublishTemplate acme-web'))
        const published = fx.Api.Templates.find(t => t.id === 'acme-web')
        assert.equal(published?.displayName, 'Acme Web 2')
        assert.equal(published?.version, '1.1.0')
        // The chart is preserved through the Custom passthrough.
        assert.equal(published?.payload.components[0].chart, 'oci://ghcr.io/acme/charts/web')
    })

    it('a read-only global template offers no Edit', async () =>
    {
        const fx = new TemplatesFixture()
        const detail = await fx.Detail('pragmatic-env')
        assert.equal(detail.ShowsEdit, false)
        assert.equal(detail.EditCommand.CanExecute(), false)
    })

    it('Manage sources opens the sources page; built-in sources show no actions, a configured one does', async () =>
    {
        const fx = new TemplatesFixture()
        const sources = await fx.Sources()
        assert.equal(sources.State, PageState.Populated)
        const rows = sources.Sources.ToArray()
        assert.deepEqual(rows.map(r => [r.Id, r.ShowsActions]), [
            ['pragmatic', false],
            ['org-catalog', false],
            ['docker-hub', false],
            ['acme-registry', true],
        ])
        // The credential is shown by reference name only.
        assert.equal(rows.find(r => r.Id === 'acme-registry')?.CredentialLabel, 'acme-pull')
        // The predefined Docker Hub source is an image catalog, not a template registry.
        const dockerHub = rows.find(r => r.Id === 'docker-hub')
        assert.equal(dockerHub?.KindLabel, 'Docker Hub (images)')
        assert.equal(dockerHub?.TemplateCountLabel, 'Image catalog')
    })

    it('a configured source can be disabled and removed', async () =>
    {
        const fx = new TemplatesFixture()
        const sources = await fx.Sources()
        const row = sources.Sources.ToArray().find(r => r.Id === 'acme-registry')!
        row.ToggleCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Api.TemplateCalls.includes('SetTemplateSourceEnabled acme-registry false'))
        const again = sources.Sources.ToArray().find(r => r.Id === 'acme-registry')!
        assert.deepEqual([again.StatusLabel, again.ToggleText], ['Disabled', 'Enable'])
        again.RemoveCommand.Execute()
        await Tick.Settle()
        const confirm = fx.Dialogs.Last
        assert.ok(confirm instanceof PortalNameConfirmDialogViewModel)
        confirm.Typed = 'acme-registry'
        confirm.ConfirmCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Api.TemplateCalls.includes('RemoveTemplateSource acme-registry'))
        assert.equal(sources.Sources.ToArray().some(r => r.Id === 'acme-registry'), false)
    })

    it('Add source adds a configured OCI source with a credential reference', async () =>
    {
        const fx = new TemplatesFixture()
        const sources = await fx.Sources()
        sources.AddCommand.Execute()
        await Tick.Settle()
        const dialog = fx.Dialogs.Last
        assert.ok(dialog instanceof AddSourceDialogViewModel)
        assert.equal(dialog.ConfirmCommand.CanExecute(), false)
        dialog.Id = 'beta-registry'
        dialog.DisplayName = 'Beta registry'
        dialog.Endpoint = 'oci://ghcr.io/beta/templates'
        dialog.CredentialRef = 'beta-pull'
        assert.equal(dialog.ConfirmCommand.CanExecute(), true)
        dialog.ConfirmCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Api.TemplateCalls.includes('AddTemplateSource beta-registry'))
        assert.ok(sources.Sources.ToArray().some(r => r.Id === 'beta-registry'))
    })

    it('a template row opens a read-only detail with its components and parameters; Back returns', async () =>
    {
        const fx = new TemplatesFixture()
        const detail = await fx.Detail('pragmatic-env')
        assert.equal(detail.State, PageState.Populated)
        assert.equal(detail.DisplayName, 'Pragmatic environment')
        assert.equal(detail.KindLabel, 'Multi-component')
        assert.equal(detail.ShowsDelete, false)
        assert.deepEqual(detail.Components.ToArray().map(c => c.Name), ['engine', 'graph'])
        assert.deepEqual(detail.Parameters.ToArray().map(p => [p.Name, p.RequiredLabel]), [['tenantId', 'Required']])
        detail.BackCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Content instanceof TemplatesPageViewModel)
    })

    it('an org-catalog detail deletes via confirm-by-name and returns to the reloaded list', async () =>
    {
        const fx = new TemplatesFixture()
        const detail = await fx.Detail('acme-web')
        assert.equal(detail.ShowsDelete, true)
        detail.DeleteCommand.Execute()
        await Tick.Settle()
        const confirm = fx.Dialogs.Last
        assert.ok(confirm instanceof PortalNameConfirmDialogViewModel)
        confirm.Typed = 'acme-web'
        confirm.ConfirmCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Api.TemplateCalls.includes('DeleteTemplate acme-web'))
        const list = fx.Content
        assert.ok(list instanceof TemplatesPageViewModel)
        assert.equal(list.Templates.ToArray().some(r => r.Id === 'acme-web'), false)
    })
})
