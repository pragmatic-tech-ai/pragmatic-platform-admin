import { TestEntitlements } from './test-entitlements.js'
import { strict as assert } from 'node:assert'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { ObjectTag, ObjectKind, ObjectImpact, AutomationCeiling } from '@pragmatic-tech-ai/pragmatic-app-host'
import { HiveLevel } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { HiveLevel as CustomerHiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { FakeProvisioning } from './fake-provisioning.js'
import { RolloutFixture } from './rollout-fixture.js'
import { HostSessions } from './host-sessions.js'
import { ControlPlaneHost } from '../control-plane-host.js'
import { HiveTemplateLibrary, HiveTemplateCatalog, TemplateSourceRegistry, GovernanceTier, TemplatePayloadKind, TemplateParameterType, TemplateCapability, type HiveTemplateRecord, type TemplateSourceRecord } from '../hive-template-library.js'
import { MemoryRecordMap, type IEnvironmentService, type IGraphService } from '../tenant-plane/index.js'
import { OperatorRole, type IOperatorIdentity, type OperatorPrincipal, type OperatorSummary } from '../operator-identity.js'
import { HiveChannelWorld } from '../hive-channel/tests/hive-channel-world.js'
import { OperatorIntentRoutes } from '../intents/operator-intent-routes.js'
import { RolloutIntents } from '../intents/rollout-intents.js'
import { PlatformHiveOrchestratorFactory } from '../platform-hive-orchestrator-factory.js'

type Reply = { status: number; body: string }

/** A minimal operator identity: every request runs as one operator.full human session (ceilings do not gate a human). */
class Operator implements IOperatorIdentity
{
    public static readonly Token = 'valid-token'
    public static readonly Email = 'op@example.com'

    public static Principal(): OperatorPrincipal
    {
        return { email: Operator.Email, principalId: 'p1', role: OperatorRole.Full }
    }

    public async Verify(): Promise<OperatorPrincipal | null> { return null }
    public async PrincipalOf(principalId: string): Promise<OperatorPrincipal | null> { return { email: Operator.Email, principalId, role: OperatorRole.Full } }
    public async ListOperators(): Promise<readonly OperatorSummary[]> { return [] }
    public async SetOperatorRole(): Promise<void> {}
    public async ChangeOwnPassword(): Promise<boolean> { return false }
    public async ResetOperatorPassword(): Promise<string> { return '' }
    public async SetOperatorDisabled(): Promise<void> {}
    public async RevokeOperatorSessions(): Promise<void> {}
    public async CreateOperator(): Promise<void> {}
}

class Harness
{
    public static Send(host: ControlPlaneHost, method: string, path: string, body?: unknown): Promise<Reply>
    {
        const headers: Record<string, string> = { 'content-type': 'application/json', cookie: 'cp_session=' + Operator.Token }
        const addr = host.Address()
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: addr.address, port: addr.port, method, path, headers }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', c => chunks.push(c as Buffer))
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
            })
            req.on('error', reject)
            req.end(body === undefined ? undefined : JSON.stringify(body))
        })
    }
}

/** A minimal non-engine template an operator has published into the org catalog, tier Supervised. */
function CustomTemplate(tier: GovernanceTier): HiveTemplateRecord
{
    return {
        id: 'acme-web', version: '1.0.0', displayName: 'Acme web', description: 'a plain web app',
        payload: { kind: TemplatePayloadKind.Helm, components: [{ name: 'web', chart: 'oci://ghcr.io/acme/charts/web' }] },
        parameters: [{ name: 'host', type: TemplateParameterType.String, required: true, help: 'the host' }],
        placement: { slots: 1, singleton: false },
        capabilities: [TemplateCapability.Ingress],
        governance: { defaultTier: tier },
        updatedAt: '1970-01-01T00:00:00.000Z',
    }
}

/** A multi-component template with a varied parameter schema: a required enum, a defaulted number, an optional boolean,
 *  and a digest-pinned component — enough to exercise default-fill, enum membership and per-type value encoding. */
function RichTemplate(): HiveTemplateRecord
{
    return {
        id: 'acme-svc', version: '1.0.0', displayName: 'Acme svc',
        payload: { kind: TemplatePayloadKind.Helm, components: [
            { name: 'svc', chart: 'docker.io/acme/svc', digest: 'sha256:' + 'a'.repeat(64) },
            { name: 'cache', chart: 'oci://ghcr.io/acme/charts/cache' },
        ] },
        parameters: [
            { name: 'tier', type: TemplateParameterType.Enum, required: true, values: ['free', 'pro'], help: 'service tier' },
            { name: 'replicas', type: TemplateParameterType.Number, required: false, default: '1', help: 'replica count' },
            { name: 'tls', type: TemplateParameterType.Boolean, required: false, help: 'terminate TLS' },
        ],
        placement: { slots: 1, singleton: false },
        capabilities: [TemplateCapability.Ingress],
        governance: { defaultTier: GovernanceTier.Supervised },
        updatedAt: '1970-01-01T00:00:00.000Z',
    }
}

/** A non-engine-id template that nonetheless DECLARES an in-engine-carve capability (Identity) — proof the
 *  carve-vs-install fork is driven by a template's declared capabilities, not a hardcoded 'pragmatic-env' id. */
function CarveTemplate(): HiveTemplateRecord
{
    return {
        id: 'acme-realm', version: '1.0.0', displayName: 'Acme realm', description: 'a template needing the in-engine carve',
        payload: { kind: TemplatePayloadKind.Helm, components: [{ name: 'realm', chart: 'oci://ghcr.io/acme/charts/realm' }] },
        parameters: [],
        placement: { slots: 1, singleton: false },
        capabilities: [TemplateCapability.Identity, TemplateCapability.Ingress],
        governance: { defaultTier: GovernanceTier.Autonomous },
        updatedAt: '1970-01-01T00:00:00.000Z',
    }
}

describe('ControlPlaneHost platform.hive.deploy-template (templatized hives, phase 3a)', () =>
{
    const EnvName = 'graph-demo'
    const EnginePath = (hiveId: string) => `/api/hives/${hiveId}/deploy-template`
    let host: ControlPlaneHost
    let parent: string
    let world: HiveChannelWorld
    let hiveId: string
    let library: HiveTemplateLibrary

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-deploy-template-'))
        const root = join(parent, 'static')
        mkdirSync(root)
        writeFileSync(join(root, 'index.html'), '<h1>portal</h1>')
        world = await HiveChannelWorld.Create()
        const agent = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await agent.Enrol(await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Enrolled), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        hiveId = agent.Self.Id
        // TenantA ('acme') is the disposable test tenant that owns the enrolled hive.
        await world.Directory.SetTenantTags(HiveChannelWorld.TenantA, [ObjectTag.Temporary, ObjectTag.Teardown])
        const factory = new PlatformHiveOrchestratorFactory(undefined, parent)
        const deployments = await RolloutFixture.Create(parent, world.Directory, factory, new RolloutIntents(world.Publisher, world.Intents))
        const sessions = await HostSessions.With(Operator.Token, Operator.Principal())
        library = new HiveTemplateLibrary(new HiveTemplateCatalog(new MemoryRecordMap<HiveTemplateRecord>()), new TemplateSourceRegistry(new MemoryRecordMap<TemplateSourceRecord>()))
        await library.Load()
        host = new ControlPlaneHost({
            Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: root, Operator: new Operator(), Sessions: sessions.Sessions,
            Directory: world.Directory, Entitlements: TestEntitlements.Gate(world.Directory), Deployments: deployments,
            Provisioning: new FakeProvisioning(world.Directory).AsService(), Observations: RolloutFixture.Observations(parent),
            Intents: new OperatorIntentRoutes(world.Publisher, world.Intents, deployments), Templates: library,
        })
        await host.Listen(0, '127.0.0.1')
    })

    afterEach(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    it('deploys the pragmatic-env template onto a hive by publishing a create-environment intent (env-create parity), and dedupes a repeat', async () =>
    {
        const r = await Harness.Send(host, 'POST', EnginePath(hiveId), { templateId: 'pragmatic-env', environment: EnvName })
        assert.equal(r.status, 201, r.body)
        const parsed = JSON.parse(r.body) as { hiveId: string; templateId: string; environment: string; intentId: string }
        assert.equal(parsed.hiveId, hiveId)
        assert.equal(parsed.templateId, 'pragmatic-env')
        assert.equal(parsed.environment, EnvName)
        assert.ok(parsed.intentId.length > 0, 'an intent id is returned')
        // The hive now holds exactly one signed create-environment intent for a DEVELOPMENT environment of that name —
        // identical to what platform.environment.create would have published.
        const open = world.Intents.ForHive(hiveId)
        assert.equal(open.length, 1)
        assert.equal(open[0]?.action.Kind, 'create-environment')
        assert.equal(open[0]?.action.Environment, EnvName)
        assert.equal(open[0]?.action.Purpose, 'development')
        // A repeat answers the same open intent (idempotent), publishing nothing new.
        const again = await Harness.Send(host, 'POST', EnginePath(hiveId), { templateId: 'pragmatic-env', environment: EnvName })
        assert.equal(again.status, 201, again.body)
        assert.equal((JSON.parse(again.body) as { intentId: string }).intentId, parsed.intentId)
        assert.equal(world.Intents.ForHive(hiveId).length, 1)
    })

    it('honours an explicit runtime purpose and rejects a missing or empty environment (400), publishing nothing for the bad bodies', async () =>
    {
        const rt = await Harness.Send(host, 'POST', EnginePath(hiveId), { templateId: 'pragmatic-env', environment: 'rt-env', purpose: 'runtime' })
        assert.equal(rt.status, 201, rt.body)
        assert.equal(world.Intents.ForHive(hiveId)[0]?.action.Purpose, 'runtime')
        for (const body of [{ templateId: 'pragmatic-env' }, { templateId: 'pragmatic-env', environment: '' }])
        {
            assert.equal((await Harness.Send(host, 'POST', EnginePath(hiveId), body)).status, 400, JSON.stringify(body))
        }
        assert.equal(world.Intents.ForHive(hiveId).length, 1)
    })

    it('deploys a non-engine template by publishing a deploy-template intent the agent installs (components + validated parameters)', async () =>
    {
        await library.PublishTemplate(CustomTemplate(GovernanceTier.Supervised))
        const r = await Harness.Send(host, 'POST', EnginePath(hiveId), { templateId: 'acme-web', environment: EnvName, parameters: { host: 'acme.example.com' } })
        assert.equal(r.status, 201, r.body)
        const parsed = JSON.parse(r.body) as { hiveId: string; templateId: string; environment: string; intentId: string }
        assert.equal(parsed.templateId, 'acme-web')
        assert.ok(parsed.intentId.length > 0, 'an intent id is returned')
        const open = world.Intents.ForHive(hiveId)
        assert.equal(open.length, 1)
        assert.equal(open[0]?.action.Kind, 'deploy-template')
        assert.equal(open[0]?.action.Template, 'acme-web')
        assert.equal(open[0]?.action.Environment, EnvName)
        // Components come straight from the payload (a chart with no digest carries null), parameters are the validated values.
        assert.deepEqual(open[0]?.action.Components, [{ Name: 'web', Chart: 'oci://ghcr.io/acme/charts/web', Digest: null }])
        assert.deepEqual(open[0]?.action.Parameters, [{ Name: 'host', Value: 'acme.example.com' }])
    })

    it('fills defaults and encodes each parameter by its declared type for a multi-component template', async () =>
    {
        await library.PublishTemplate(RichTemplate())
        const r = await Harness.Send(host, 'POST', EnginePath(hiveId), { templateId: 'acme-svc', environment: EnvName, parameters: { tier: 'pro', tls: true } })
        assert.equal(r.status, 201, r.body)
        const open = world.Intents.ForHive(hiveId)
        assert.equal(open.length, 1)
        assert.deepEqual(open[0]?.action.Components, [
            { Name: 'svc', Chart: 'docker.io/acme/svc', Digest: 'sha256:' + 'a'.repeat(64) },
            { Name: 'cache', Chart: 'oci://ghcr.io/acme/charts/cache', Digest: null },
        ])
        // `replicas` fills from its default; `tier` and `tls` encode to their wire strings; an unsupplied optional is omitted.
        assert.deepEqual(open[0]?.action.Parameters, [
            { Name: 'tier', Value: 'pro' },
            { Name: 'replicas', Value: '1' },
            { Name: 'tls', Value: 'true' },
        ])
    })

    it('refuses a deploy with a bad parameter body (400) and publishes nothing: missing required, unknown name, or a value of the wrong type', async () =>
    {
        await library.PublishTemplate(CustomTemplate(GovernanceTier.Supervised))
        await library.PublishTemplate(RichTemplate())
        const bad: unknown[] = [
            { templateId: 'acme-web', environment: EnvName },                                   // host is required, no default
            { templateId: 'acme-web', environment: EnvName, parameters: { host: 123 } },          // host must be a string
            { templateId: 'acme-web', environment: EnvName, parameters: { host: 'h', extra: 1 } },// unknown parameter
            { templateId: 'acme-web', environment: EnvName, parameters: [] },                      // parameters must be an object
            { templateId: 'acme-svc', environment: EnvName, parameters: { tier: 'enterprise' } },  // not an enum member
            { templateId: 'acme-svc', environment: EnvName, parameters: { tier: 'free', replicas: 'two' } }, // number expected
            { templateId: 'acme-svc', environment: EnvName, parameters: { tier: 'free', tls: 'yes' } },      // boolean expected
        ]
        for (const body of bad)
        {
            assert.equal((await Harness.Send(host, 'POST', EnginePath(hiveId), body)).status, 400, JSON.stringify(body))
        }
        assert.equal(world.Intents.ForHive(hiveId).length, 0, 'nothing was published for any bad body')
    })

    it('404s an unknown template, a missing templateId is 400, and an unknown hive is 404', async () =>
    {
        assert.equal((await Harness.Send(host, 'POST', EnginePath(hiveId), { templateId: 'ghost', environment: EnvName })).status, 404)
        assert.equal((await Harness.Send(host, 'POST', EnginePath(hiveId), { environment: EnvName })).status, 400)
        assert.equal((await Harness.Send(host, 'POST', EnginePath('no-such-hive'), { templateId: 'pragmatic-env', environment: EnvName })).status, 404)
    })

    it('governs the deploy by the TARGET hive tags, not the template tier: Autonomous ceiling + hiveMutate, no variant (disposable autonomous, production supervised — exactly like env-create)', async () =>
    {
        const route = host.Routes().Match('POST', EnginePath('h1')).Route
        assert.ok(route !== undefined, 'the deploy-template route is declared')
        // Code ceiling Autonomous; the target hive's tags fold it (Min) via hiveMutate — Autonomous onto a disposable
        // hive, Supervised onto an untagged/production one. No tier-keyed variant: the target's disposability governs, so
        // even a Supervised-tier template (proof-app) deploys autonomously onto a disposable hive.
        assert.equal(route.Ceiling, AutomationCeiling.Autonomous)
        assert.deepEqual(route.TagGovernance, { Kind: ObjectKind.Hive, Param: 'id', Impact: ObjectImpact.Mutate })
        assert.equal((route.Definition.Variants ?? []).length, 0, 'no tier-keyed variant — the target tags alone govern')
    })

    it('routes by declared capabilities, not template id — a non-engine template declaring a carve capability (identity) takes the console-carve path', async () =>
    {
        await library.PublishTemplate(CarveTemplate())
        const r = await Harness.Send(host, 'POST', EnginePath(hiveId), { templateId: 'acme-realm', environment: EnvName })
        assert.equal(r.status, 201, r.body)
        // Despite a non-engine id, it carves inside the engine (a create-environment intent) exactly as pragmatic-env
        // does — NOT a deploy-template install — because it declares the Identity (in-engine) capability.
        const open = world.Intents.ForHive(hiveId)
        assert.equal(open.length, 1)
        assert.equal(open[0]?.action.Kind, 'create-environment')
        assert.equal(open[0]?.action.Environment, EnvName)
    })

    it('ships a capability-light non-engine proof template (proof-app) that an agent deploys onto a disposable hive — a single image, no parameters', async () =>
    {
        // proof-app is a built-in GLOBAL template, present without any publish (authoring stays operator.full/None).
        const listed = library.ListTemplates().find(t => t.id === 'proof-app')
        assert.ok(listed !== undefined, 'proof-app is in the catalogue')
        assert.equal(listed?.readOnly, true, 'it is read-only (shipped, not org-authored)')
        assert.deepEqual(listed?.payload.components, [{ name: 'app', chart: 'docker.io/library/nginx' }])
        // Deploying it emits one deploy-template intent: its single image component, no parameters.
        const r = await Harness.Send(host, 'POST', EnginePath(hiveId), { templateId: 'proof-app', environment: EnvName })
        assert.equal(r.status, 201, r.body)
        const open = world.Intents.ForHive(hiveId)
        assert.equal(open.length, 1)
        assert.equal(open[0]?.action.Kind, 'deploy-template')
        assert.equal(open[0]?.action.Template, 'proof-app')
        assert.deepEqual(open[0]?.action.Components, [{ Name: 'app', Chart: 'docker.io/library/nginx', Digest: null }])
        assert.deepEqual(open[0]?.action.Parameters, [])
    })

    it('exposes a governed, agent-callable catalogue list (platform.templates.list, Autonomous) so an agent can discover a deployable template', async () =>
    {
        const route = host.Routes().Match('POST', '/api/templates/catalogue').Route
        assert.ok(route !== undefined, 'the catalogue list action route is declared')
        assert.equal(route.ActionId, 'platform.templates.list')
        assert.equal(route.Ceiling, AutomationCeiling.Autonomous)
        const r = await Harness.Send(host, 'POST', '/api/templates/catalogue', {})
        assert.equal(r.status, 200, r.body)
        const ids = (JSON.parse(r.body) as { id: string }[]).map(t => t.id)
        assert.ok(ids.includes('pragmatic-env') && ids.includes('proof-app'), 'the catalogue lists the shipped templates')
    })
})

describe('ControlPlaneHost platform.instance.delete (templatized hives, phase 3d)', () =>
{
    const EnvName = 'graph-demo'
    const DeletePath = (hiveId: string) => `/api/hives/${hiveId}/undeploy-template`
    let host: ControlPlaneHost
    let parent: string
    let world: HiveChannelWorld
    let hiveId: string
    let library: HiveTemplateLibrary

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'cp-undeploy-template-'))
        const root = join(parent, 'static')
        mkdirSync(root)
        writeFileSync(join(root, 'index.html'), '<h1>portal</h1>')
        world = await HiveChannelWorld.Create()
        const agent = new FakeHiveAgent(world.Channel, world.Clock, world.TrustRoot.PublicKey)
        await agent.Enrol(await world.IssueCode(HiveChannelWorld.TenantA, CustomerHiveLevel.Enrolled), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        hiveId = agent.Self.Id
        await world.Directory.SetTenantTags(HiveChannelWorld.TenantA, [ObjectTag.Temporary, ObjectTag.Teardown])
        const factory = new PlatformHiveOrchestratorFactory(undefined, parent)
        const deployments = await RolloutFixture.Create(parent, world.Directory, factory, new RolloutIntents(world.Publisher, world.Intents))
        const sessions = await HostSessions.With(Operator.Token, Operator.Principal())
        library = new HiveTemplateLibrary(new HiveTemplateCatalog(new MemoryRecordMap<HiveTemplateRecord>()), new TemplateSourceRegistry(new MemoryRecordMap<TemplateSourceRecord>()))
        await library.Load()
        host = new ControlPlaneHost({
            Service: {} as IEnvironmentService, Graphs: {} as IGraphService, PortalRoot: root, Operator: new Operator(), Sessions: sessions.Sessions,
            Directory: world.Directory, Entitlements: TestEntitlements.Gate(world.Directory), Deployments: deployments,
            Provisioning: new FakeProvisioning(world.Directory).AsService(), Observations: RolloutFixture.Observations(parent),
            Intents: new OperatorIntentRoutes(world.Publisher, world.Intents, deployments), Templates: library,
        })
        await host.Listen(0, '127.0.0.1')
    })

    afterEach(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    it('deletes a non-engine instance by publishing an undeploy-template intent naming the template components in the environment', async () =>
    {
        await library.PublishTemplate(CustomTemplate(GovernanceTier.Supervised))
        const r = await Harness.Send(host, 'POST', DeletePath(hiveId), { templateId: 'acme-web', environment: EnvName })
        assert.equal(r.status, 201, r.body)
        const parsed = JSON.parse(r.body) as { hiveId: string; templateId: string; environment: string; intentId: string }
        assert.equal(parsed.hiveId, hiveId)
        assert.equal(parsed.templateId, 'acme-web')
        assert.equal(parsed.environment, EnvName)
        assert.ok(parsed.intentId.length > 0, 'an intent id is returned')
        const open = world.Intents.ForHive(hiveId)
        assert.equal(open.length, 1)
        assert.equal(open[0]?.action.Kind, 'undeploy-template')
        assert.equal(open[0]?.action.Environment, EnvName)
        // Components are the template payload's component NAMES (strings), not chart refs — the agent uninstalls each release.
        assert.deepEqual(open[0]?.action.Components, ['web'])
    })

    it('names every component of a multi-component template', async () =>
    {
        await library.PublishTemplate(RichTemplate())
        const r = await Harness.Send(host, 'POST', DeletePath(hiveId), { templateId: 'acme-svc', environment: EnvName })
        assert.equal(r.status, 201, r.body)
        const open = world.Intents.ForHive(hiveId)
        assert.equal(open.length, 1)
        assert.equal(open[0]?.action.Kind, 'undeploy-template')
        assert.deepEqual(open[0]?.action.Components, ['svc', 'cache'])
    })

    it('refuses a non-engine template that declares a carve capability with 409 too — capability-driven, not id-bound', async () =>
    {
        await library.PublishTemplate(CarveTemplate())
        const r = await Harness.Send(host, 'POST', DeletePath(hiveId), { templateId: 'acme-realm', environment: EnvName })
        assert.equal(r.status, 409, r.body)
        assert.equal(world.Intents.ForHive(hiveId).length, 0, 'nothing was published for a carve template')
    })

    it('refuses the engine template with 409 (torn down through the tenant/hive teardown cascade, not undeploy-template), publishing nothing', async () =>
    {
        const r = await Harness.Send(host, 'POST', DeletePath(hiveId), { templateId: 'pragmatic-env', environment: EnvName })
        assert.equal(r.status, 409, r.body)
        assert.equal(world.Intents.ForHive(hiveId).length, 0, 'nothing was published for the engine template')
    })

    it('404s an unknown template, a missing templateId is 400, a missing environment is 400, and an unknown hive is 404', async () =>
    {
        await library.PublishTemplate(CustomTemplate(GovernanceTier.Supervised))
        assert.equal((await Harness.Send(host, 'POST', DeletePath(hiveId), { templateId: 'ghost', environment: EnvName })).status, 404)
        assert.equal((await Harness.Send(host, 'POST', DeletePath(hiveId), { environment: EnvName })).status, 400)
        assert.equal((await Harness.Send(host, 'POST', DeletePath(hiveId), { templateId: 'acme-web' })).status, 400)
        assert.equal((await Harness.Send(host, 'POST', DeletePath('no-such-hive'), { templateId: 'acme-web', environment: EnvName })).status, 404)
        assert.equal(world.Intents.ForHive(hiveId).length, 0, 'nothing was published for any bad body')
    })

    it('governs the delete by the TARGET hive tags: Autonomous ceiling + hiveDelete, no variant (disposable autonomous, production supervised)', async () =>
    {
        const route = host.Routes().Match('POST', DeletePath('h1')).Route
        assert.ok(route !== undefined, 'the undeploy-template route is declared')
        assert.equal(route.ActionId, 'platform.instance.delete')
        // Code ceiling Autonomous; the target hive's tags fold it (Min) via hiveDelete — an agent tears a workload off a
        // disposable hive autonomously, a production (untagged) one is supervised. No tier-keyed variant.
        assert.equal(route.Ceiling, AutomationCeiling.Autonomous)
        assert.deepEqual(route.TagGovernance, { Kind: ObjectKind.Hive, Param: 'id', Impact: ObjectImpact.Delete })
        assert.equal((route.Definition.Variants ?? []).length, 0, 'no tier-keyed variant — the target tags alone govern')
    })
})
