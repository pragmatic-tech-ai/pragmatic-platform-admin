import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AutomationCeiling, AutomationGate, HttpMethod, InMemoryApprovalRepository, InMemoryAutomationPolicyRepository, RoleRef, RouteCatalogue, RouteRoleActionCatalogue } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { ActionProbe, CatalogueEntry, Route, RoleActionSet } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { IEnvironmentService, IGraphService } from '../src/tenant-plane/index.js'
import { ControlPlaneHost } from '../src/control-plane-host.js'
import type { ControlPlaneHostOptions } from '../src/control-plane-host.js'
import { HostRoutes } from '../src/hosts/host-routes.js'
import { OperatorIntentRoutes } from '../src/intents/operator-intent-routes.js'
import { RegistryOperatorRoutes } from '../src/registry/registry-operator-routes.js'
import { OperatorRoleClaims } from '../src/operator-sessions.js'
import { TwoTokenOperator } from '../src/tests/two-operator-fixture.js'
import { MemoryRecordMap } from '../src/tenant-plane/index.js'
import { HiveTemplateCatalog, HiveTemplateLibrary, TemplateSourceRegistry, type HiveTemplateRecord, type TemplateSourceRecord } from '../src/hive-template-library.js'

/**
 * Builds the platform-admin console's live route table and the action catalogue over it. The host is composed with all
 * three optional operator route modules (hosts, intents, registry) present, so the table enumerates every mutating
 * route the console can serve: a route added later with no id/ceiling breaks this build.
 */
class Fixture
{
    private static readonly OperatorsMutateId = 'platform.operators.mutate'
    private static readonly OperatorsCreateId = 'platform.operators.create'
    private static readonly ChangePasswordId = 'platform.session.change-password'
    private static readonly ResetOwnerPasswordId = 'platform.tenant.reset-owner-password'
    private static readonly PolicySetId = 'platform.automation.policy-set'
    private static readonly ApprovalApproveId = 'platform.automation.approval-approve'
    private static readonly ApprovalRefuseId = 'platform.automation.approval-refuse'
    private static readonly RegisterLedgerId = 'platform.tenant.register-ledger'
    // Object-tag ceilings (B-tag-2): each of these has a high CODE ceiling (Autonomous, the tag-max) and is tag-governed,
    // so its EFFECTIVE level is clamped back to Supervised on a production (untagged) target and only lifts to Autonomous on
    // a test-tagged one. The catalogue shows the code ceiling, which is what these assertions pin.
    private static readonly TenantSetTagsId = 'platform.tenant.set-tags'
    private static readonly HiveSetTagsId = 'platform.hive.set-tags'
    private static readonly EnvironmentSetTagsId = 'platform.environment.set-tags'
    private static readonly TenantCreateEphemeralId = 'platform.tenant.create-ephemeral'
    private static readonly ProvisionEphemeralId = 'platform.provision.ephemeral'
    private static readonly TenantDeleteId = 'platform.tenant.delete'
    private static readonly TenantTeardownId = 'platform.tenant.teardown'
    private static readonly HiveDeleteId = 'platform.hive.delete'
    private static readonly OrgOperatorsSeedId = 'platform.org-operators.seed'
    private static readonly OrgOperatorsTeardownId = 'platform.org-operators.teardown'
    private static readonly MutationPathPattern = '/api/operators/:mutation'
    private static readonly ProvisionPathPattern = '/api/provision'
    private static readonly ProvisionRunId = 'platform.provision.run'
    private static readonly MutationParam = 'mutation'
    /** Each :mutation value and the per-mutation variant id it resolves to (all None). */
    public static readonly MutationVariants: ReadonlyArray<readonly [string, string]> = [
        ['password-reset', 'platform.operators.password-reset'],
        ['role', 'platform.operators.set-role'],
        ['disabled', 'platform.operators.set-disabled'],
        ['revoke-sessions', 'platform.operators.revoke-sessions'],
    ]

    public static get MutateId(): string { return Fixture.OperatorsMutateId }
    public static get CreateId(): string { return Fixture.OperatorsCreateId }
    public static get ChangePassword(): string { return Fixture.ChangePasswordId }
    public static get ResetOwnerPassword(): string { return Fixture.ResetOwnerPasswordId }
    public static get PolicySet(): string { return Fixture.PolicySetId }
    public static get ApprovalApprove(): string { return Fixture.ApprovalApproveId }
    public static get ApprovalRefuse(): string { return Fixture.ApprovalRefuseId }
    public static get RegisterLedger(): string { return Fixture.RegisterLedgerId }
    public static get TenantSetTags(): string { return Fixture.TenantSetTagsId }
    public static get HiveSetTags(): string { return Fixture.HiveSetTagsId }
    public static get EnvironmentSetTags(): string { return Fixture.EnvironmentSetTagsId }
    public static get TenantCreateEphemeral(): string { return Fixture.TenantCreateEphemeralId }
    public static get ProvisionEphemeral(): string { return Fixture.ProvisionEphemeralId }
    public static get ProvisionRun(): string { return Fixture.ProvisionRunId }
    public static get TenantDelete(): string { return Fixture.TenantDeleteId }
    public static get TenantTeardown(): string { return Fixture.TenantTeardownId }
    public static get HiveDelete(): string { return Fixture.HiveDeleteId }
    public static get OrgOperatorsSeed(): string { return Fixture.OrgOperatorsSeedId }
    public static get OrgOperatorsTeardown(): string { return Fixture.OrgOperatorsTeardownId }

    /** The POST /api/operators/:mutation route, for Resolve over a probe. */
    public static async MutationRoute(): Promise<Route>
    {
        const route = (await Fixture.Host()).Routes().All().find(r => r.Definition.Method === HttpMethod.Post && r.Definition.Pattern === Fixture.MutationPathPattern)
        assert.ok(route !== undefined, 'the operators mutation route is declared')
        return route
    }

    /** The POST /api/provision route, for Resolve over a probe carrying a body. */
    public static async ProvisionRoute(): Promise<Route>
    {
        const route = (await Fixture.Host()).Routes().All().find(r => r.Definition.Method === HttpMethod.Post && r.Definition.Pattern === Fixture.ProvisionPathPattern)
        assert.ok(route !== undefined, 'the provision route is declared')
        return route
    }

    public static BodyProbe(body: Record<string, unknown>): ActionProbe
    {
        return { Params: new Map(), Body: body }
    }

    public static Probe(mutation: string): ActionProbe
    {
        return { Params: new Map([[Fixture.MutationParam, mutation]]), Body: undefined }
    }

    public static async Catalogue(): Promise<readonly CatalogueEntry[]>
    {
        const host = await Fixture.Host()
        return RouteCatalogue.Of(host.Routes().All())
    }

    public static async AssertCompleteDoesNotThrow(): Promise<void>
    {
        const host = await Fixture.Host()
        RouteCatalogue.AssertComplete(host.Routes().All())
    }

    public static async AssertRoleReachabilityDoesNotThrow(): Promise<void>
    {
        const host = await Fixture.Host()
        RouteRoleActionCatalogue.AssertComplete(host.Routes().All())
    }

    public static async RoleActionSets(): Promise<readonly RoleActionSet[]>
    {
        const host = await Fixture.Host()
        return RouteRoleActionCatalogue.Of(host.Routes().All()).All()
    }

    private static async Host(): Promise<ControlPlaneHost>
    {
        const sessions = (await TwoTokenOperator.Sessions()).Sessions
        const hosts = new HostRoutes(
            { List: () => [] },
            { List: () => [], HoldingSlotOn: () => [] },
            { IssueHostCode: async () => ({ Code: 'x', ExpiresAt: new Date() }) })
        const options: ControlPlaneHostOptions = {
            Service: {} as IEnvironmentService,
            Graphs: {} as IGraphService,
            Operator: new TwoTokenOperator(),
            Sessions: sessions,
            Directory: {} as ControlPlaneHostOptions['Directory'],
            Deployments: {} as ControlPlaneHostOptions['Deployments'],
            Provisioning: {} as ControlPlaneHostOptions['Provisioning'],
            Observations: {} as ControlPlaneHostOptions['Observations'],
            EmailDomains: {} as ControlPlaneHostOptions['EmailDomains'],
            Hosts: hosts,
            Intents: new OperatorIntentRoutes({} as never, {} as never, {} as never),
            Registry: new RegistryOperatorRoutes({} as never),
            // The Lane C1 automation gate (C2): its AutomationEndpoint joins the table, so the catalogue the completeness
            // check runs over includes it, and AppHost asserts completeness at boot.
            Automation: new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository()),
            // The ledger link present: its operator reconcile route (POST /api/tenants/:id/ledger-register) joins the table,
            // so the catalogue the completeness check runs over includes it (a route with an id and a ceiling).
            Ledger: { Register: async (): Promise<void> => {} },
            // The environment tag store present, so PUT /api/environments/:env/tags (platform.environment.set-tags) joins the
            // table and the catalogue includes it (object-tag ceilings, B-tag-2).
            EnvironmentTags: { Get: () => undefined, SetTags: async () => ({} as never) },
            // The hive template library present, so its routes (templates + sources, platform.templates.* /
            // platform.template-sources.*) join the table and the completeness/role-reachability checks run over them.
            Templates: new HiveTemplateLibrary(
                new HiveTemplateCatalog(new MemoryRecordMap<HiveTemplateRecord>()),
                new TemplateSourceRegistry(new MemoryRecordMap<TemplateSourceRecord>())),
        }
        return new ControlPlaneHost(options)
    }
}

test('the platform-admin route table is a complete action catalogue', async () =>
{
    await Fixture.AssertCompleteDoesNotThrow()
})

test('the credential and agent-control routes carry the None ceiling (the wall)', async () =>
{
    const catalogue = await Fixture.Catalogue()
    const ceilingOf = (actionId: string): AutomationCeiling | undefined => catalogue.find(entry => entry.ActionId === actionId)?.Ceiling
    assert.equal(ceilingOf(Fixture.MutateId), AutomationCeiling.None)
    assert.equal(ceilingOf(Fixture.CreateId), AutomationCeiling.None)
    assert.equal(ceilingOf(Fixture.ChangePassword), AutomationCeiling.None)
    assert.equal(ceilingOf(Fixture.ResetOwnerPassword), AutomationCeiling.None)
})

test('the automation endpoint catalogues policy-set, approve and refuse as Bucket 2 (None): the leash is never self-certifying', async () =>
{
    const catalogue = await Fixture.Catalogue()
    const ceilingOf = (actionId: string): AutomationCeiling | undefined => catalogue.find(entry => entry.ActionId === actionId)?.Ceiling
    assert.equal(ceilingOf(Fixture.PolicySet), AutomationCeiling.None)
    assert.equal(ceilingOf(Fixture.ApprovalApprove), AutomationCeiling.None)
    assert.equal(ceilingOf(Fixture.ApprovalRefuse), AutomationCeiling.None)
})

test('the object-tag-governed ops carry the Autonomous code ceiling (the tag-max, clamped to Supervised on production at run time)', async () =>
{
    // Object-tag ceilings (B-tag-2): these ops' CODE ceiling is Autonomous so a test tag can lift them; the gate folds the
    // target's tags back down (production/untagged → Supervised) at run time. The catalogue shows the code ceiling. The
    // ledger reconcile is one of the lifted tenant-churn ops (it was Supervised before B-tag-2).
    const catalogue = await Fixture.Catalogue()
    const ceilingOf = (actionId: string): AutomationCeiling | undefined => catalogue.find(entry => entry.ActionId === actionId)?.Ceiling
    for (const id of [
        Fixture.RegisterLedger, Fixture.TenantSetTags, Fixture.HiveSetTags, Fixture.EnvironmentSetTags,
        Fixture.TenantCreateEphemeral, Fixture.ProvisionEphemeral,
        Fixture.TenantDelete, Fixture.TenantTeardown, Fixture.HiveDelete,
    ])
    {
        assert.equal(ceilingOf(id), AutomationCeiling.Autonomous, id)
    }
})

test('the federated-parent operator routes catalogue seed and teardown as Supervised (always mounted; the ParentIdp seam is not set here)', async () =>
{
    // The routes are mounted unconditionally so the reviewed catalogue is stable whether or not the seam is wired; the
    // handler answers 409 when the seam is off. Supervised, never None: a human taps each, but the org-admin group is
    // refused inside ParentIdpProvisioner, so an approved call can never grant org-wide admin.
    const catalogue = await Fixture.Catalogue()
    const ceilingOf = (actionId: string): AutomationCeiling | undefined => catalogue.find(entry => entry.ActionId === actionId)?.Ceiling
    assert.equal(ceilingOf(Fixture.OrgOperatorsSeed), AutomationCeiling.Supervised)
    assert.equal(ceilingOf(Fixture.OrgOperatorsTeardown), AutomationCeiling.Supervised)
})

test('operators.mutate catalogues the fallback plus one per-mutation variant, all None', async () =>
{
    const catalogue = await Fixture.Catalogue()
    const ceilingOf = (actionId: string): AutomationCeiling | undefined => catalogue.find(entry => entry.ActionId === actionId)?.Ceiling
    assert.equal(ceilingOf(Fixture.MutateId), AutomationCeiling.None)
    for (const [, variantId] of Fixture.MutationVariants)
    {
        assert.equal(ceilingOf(variantId), AutomationCeiling.None, variantId)
    }
})

test('Resolve maps each :mutation value to its variant id, and an unknown value to the fallback', async () =>
{
    const route = await Fixture.MutationRoute()
    for (const [mutation, variantId] of Fixture.MutationVariants)
    {
        assert.equal(RouteCatalogue.Resolve(route, Fixture.Probe(mutation)).ActionId, variantId, mutation)
    }
    assert.equal(RouteCatalogue.Resolve(route, Fixture.Probe('frobnicate')).ActionId, Fixture.MutateId)
})

test('every catalogued action is reachable by an enumerated role', async () =>
{
    await Fixture.AssertRoleReachabilityDoesNotThrow()
})

test('the role→action projection names operator.full as a projectable application role', async () =>
{
    const sets = await Fixture.RoleActionSets()
    const operatorFull = RoleRef.ApplicationRole(OperatorRoleClaims.Full)
    const set = sets.find(s => s.Role.Equals(operatorFull))
    assert.ok(set !== undefined, 'operator.full is enumerated as an application role')
    assert.ok(set.Actions.includes(Fixture.MutateId), 'operator.full reaches platform.operators.mutate')
})

test('an ephemeral provision is Autonomous, but one carrying a per-call parent target always resolves to the Supervised provision.run', async () =>
{
    const route = await Fixture.ProvisionRoute()
    const ephemeral = { client: { existing: true, id: 'acme' }, tenant: { id: 't1' }, tags: ['temporary', 'teardown'] }
    assert.equal(RouteCatalogue.Resolve(route, Fixture.BodyProbe(ephemeral)).ActionId, Fixture.ProvisionEphemeral, 'the ephemeral variant applies without a parent target')
    const withTarget = { ...ephemeral, parentTarget: { adminUrl: 'https://p.test', publicIssuerBase: 'https://p.test' }, parentTargetCredential: { adminToken: 't', ca: 'pem' } }
    assert.equal(RouteCatalogue.Resolve(route, Fixture.BodyProbe(withTarget)).ActionId, Fixture.ProvisionRun, 'a parent target never takes the autonomous variant')
    assert.equal(RouteCatalogue.Resolve(route, Fixture.BodyProbe({ ...ephemeral, parentTargetCredential: {} })).ActionId, Fixture.ProvisionRun, 'even a bare credential part keeps it Supervised')
})
