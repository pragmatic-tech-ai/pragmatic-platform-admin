import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ParentIdpTargets, ParentTarget, ParentTargetPolicy } from '../parent-idp-target.js'
import { ParentIdpSettings } from '../parent-idp-settings.js'

class Samples
{
    public static readonly Pem = '-----BEGIN CERTIFICATE-----\nMIIBdummy\n-----END CERTIFICATE-----\n'
    public static readonly Token = 'throwaway-admin-token'
    public static readonly ThrowawayAdmin = 'https://parent.e2e.test:9443'
    public static readonly ThrowawayIssuer = 'https://parent.e2e.test/'
    public static readonly ProductionAdmin = 'https://100.64.0.2:9443'
    public static readonly ProductionIssuer = 'https://login.pragmatic-tech.ai'

    public static Target(over: Record<string, unknown> = {}, credential: Record<string, unknown> = {}): ParentTarget | undefined
    {
        return ParentTarget.Parse(
            { adminUrl: Samples.ThrowawayAdmin, publicIssuerBase: Samples.ThrowawayIssuer, ...over },
            { adminToken: Samples.Token, ca: Samples.Pem, ...credential })
    }
}

describe('ParentTarget.Parse', () =>
{
    it('accepts a well-formed target and normalises the issuer base (no trailing slash)', () =>
    {
        const target = Samples.Target()
        assert.ok(target !== undefined)
        assert.equal(target.AdminUrl, 'https://parent.e2e.test:9443')
        assert.equal(target.PublicIssuerBase, 'https://parent.e2e.test')
        assert.equal(target.AdminToken, Samples.Token)
        assert.equal(target.Ca, Samples.Pem)
        assert.deepEqual([...target.Hosts()], ['parent.e2e.test', 'parent.e2e.test'])
    })

    it('rejects a non-https URL, embedded credentials, a query or a fragment', () =>
    {
        assert.equal(Samples.Target({ adminUrl: 'http://parent.e2e.test' }), undefined)
        assert.equal(Samples.Target({ publicIssuerBase: 'http://parent.e2e.test' }), undefined)
        assert.equal(Samples.Target({ adminUrl: 'https://user:pw@parent.e2e.test' }), undefined)
        assert.equal(Samples.Target({ adminUrl: 'https://parent.e2e.test/?x=1' }), undefined)
        assert.equal(Samples.Target({ publicIssuerBase: 'https://parent.e2e.test/#frag' }), undefined)
        assert.equal(Samples.Target({ adminUrl: 'not a url' }), undefined)
        assert.equal(Samples.Target({ adminUrl: 42 }), undefined)
    })

    it('rejects a missing or malformed credential: empty token, non-PEM CA, absent parts', () =>
    {
        assert.equal(Samples.Target({}, { adminToken: '' }), undefined)
        assert.equal(Samples.Target({}, { adminToken: 7 }), undefined)
        assert.equal(Samples.Target({}, { ca: 'not a certificate' }), undefined)
        assert.equal(ParentTarget.Parse({ adminUrl: Samples.ThrowawayAdmin, publicIssuerBase: Samples.ThrowawayIssuer }, undefined), undefined)
        assert.equal(ParentTarget.Parse(undefined, { adminToken: Samples.Token, ca: Samples.Pem }), undefined)
        assert.equal(ParentTarget.Parse([], {}), undefined)
    })
})

describe('ParentTargetPolicy', () =>
{
    const policy = new ParentTargetPolicy([Samples.ProductionAdmin, Samples.ProductionIssuer])

    it('permits only a tenant tagged both temporary and teardown, never production', () =>
    {
        assert.equal(ParentTargetPolicy.AllowsTags([ObjectTag.Temporary, ObjectTag.Teardown]), true)
        assert.equal(ParentTargetPolicy.AllowsTags([ObjectTag.Teardown, ObjectTag.Temporary]), true)
        assert.equal(ParentTargetPolicy.AllowsTags([ObjectTag.Temporary]), false)
        assert.equal(ParentTargetPolicy.AllowsTags([ObjectTag.Teardown]), false)
        assert.equal(ParentTargetPolicy.AllowsTags([ObjectTag.Production]), false)
        assert.equal(ParentTargetPolicy.AllowsTags([ObjectTag.Production, ObjectTag.Temporary, ObjectTag.Teardown]), false)
        assert.equal(ParentTargetPolicy.AllowsTags([]), false)
        assert.equal(ParentTargetPolicy.AllowsTags(undefined), false)
    })

    it('bars a target on the production admin host or the production issuer host (any port, path or case)', () =>
    {
        assert.equal(policy.IsProduction(Samples.Target() as ParentTarget), false)
        assert.equal(policy.IsProduction(Samples.Target({ adminUrl: Samples.ProductionAdmin }) as ParentTarget), true)
        assert.equal(policy.IsProduction(Samples.Target({ adminUrl: 'https://100.64.0.2:1234/other' }) as ParentTarget), true)
        assert.equal(policy.IsProduction(Samples.Target({ publicIssuerBase: Samples.ProductionIssuer }) as ParentTarget), true)
        assert.equal(policy.IsProduction(Samples.Target({ publicIssuerBase: 'https://LOGIN.Pragmatic-Tech.AI:8443/x' }) as ParentTarget), true)
        assert.equal(policy.IsProduction(Samples.Target({ publicIssuerBase: 'https://login.pragmatic-tech.ai./' }) as ParentTarget), true)
    })

    it('bars the production host when only one of the two URLs is production', () =>
    {
        // A mixed target (throwaway admin, production issuer) is still a production target.
        assert.equal(policy.IsProduction(Samples.Target({ publicIssuerBase: Samples.ProductionIssuer }) as ParentTarget), true)
        assert.equal(policy.IsProduction(Samples.Target({ adminUrl: Samples.ProductionAdmin }) as ParentTarget), true)
    })
})

describe('ParentIdpTargets.FromEnvironment', () =>
{
    it('bars the built-in production issuer host even when the seam is unconfigured', () =>
    {
        const targets = ParentIdpTargets.FromEnvironment({})
        assert.equal(targets.Policy.IsProduction(Samples.Target({ publicIssuerBase: Samples.ProductionIssuer }) as ParentTarget), true)
        assert.equal(targets.Policy.IsProduction(Samples.Target() as ParentTarget), false)
    })

    it('bars the configured admin URL and issuer base, even a partial configuration', () =>
    {
        const env: NodeJS.ProcessEnv = {
            [ParentIdpSettings.AdminUrlEnvVar]: 'https://mesh.internal:9443',
            [ParentIdpSettings.PublicIssuerBaseEnvVar]: 'https://idp.corp.example',
        }
        const targets = ParentIdpTargets.FromEnvironment(env)
        assert.equal(targets.Policy.IsProduction(Samples.Target({ adminUrl: 'https://mesh.internal:1' }) as ParentTarget), true)
        assert.equal(targets.Policy.IsProduction(Samples.Target({ publicIssuerBase: 'https://idp.corp.example/realms' }) as ParentTarget), true)
        assert.equal(targets.Policy.IsProduction(Samples.Target() as ParentTarget), false)
    })

    it('builds a provisioner over the supplied parent without reading any configured token or CA file', () =>
    {
        const provisioner = ParentIdpTargets.FromEnvironment({}).Provisioner(Samples.Target() as ParentTarget)
        assert.equal(typeof provisioner.EnsureOrgRealm, 'function')
        assert.equal(typeof provisioner.Register, 'function')
    })
})

describe('ParentIdpSettings.SharedOf / ProductionUrlsOf', () =>
{
    it('reads the group naming and hive zone with defaults, independent of the admin URL', () =>
    {
        const shared = ParentIdpSettings.SharedOf({})
        assert.equal(shared.HiveIdpZone, ParentIdpSettings.DefaultHiveIdpZone)
        assert.equal(shared.OperatorGroup, ParentIdpSettings.DefaultOperatorGroup)
        assert.equal(shared.TenantGroupPrefix, ParentIdpSettings.DefaultTenantGroupPrefix)
        assert.equal(shared.GroupsClaim, undefined)
        assert.equal(ParentIdpSettings.SharedOf({ [ParentIdpSettings.GroupsClaimEnvVar]: 'grp' }).GroupsClaim, 'grp')
    })

    it('Of(env) is unchanged: undefined without an admin URL, populated with one', () =>
    {
        assert.equal(ParentIdpSettings.Of({}), undefined)
        const settings = ParentIdpSettings.Of({
            [ParentIdpSettings.AdminUrlEnvVar]: 'https://a.test',
            [ParentIdpSettings.AdminTokenFileEnvVar]: '/t',
            [ParentIdpSettings.CaFileEnvVar]: '/ca',
        })
        assert.ok(settings !== undefined)
        assert.equal(settings.PublicIssuerBase, ParentIdpSettings.DefaultPublicIssuerBase)
        assert.equal(settings.OperatorGroup, ParentIdpSettings.DefaultOperatorGroup)
    })

    it('lists the default issuer base plus whatever is configured as production', () =>
    {
        assert.deepEqual([...ParentIdpSettings.ProductionUrlsOf({})], [ParentIdpSettings.DefaultPublicIssuerBase, ParentIdpSettings.DefaultPublicIssuerBase])
        const configured = ParentIdpSettings.ProductionUrlsOf({ [ParentIdpSettings.AdminUrlEnvVar]: 'https://a.test', [ParentIdpSettings.PublicIssuerBaseEnvVar]: 'https://b.test' })
        assert.ok(configured.includes('https://a.test') && configured.includes('https://b.test') && configured.includes(ParentIdpSettings.DefaultPublicIssuerBase))
    })
})
