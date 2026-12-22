import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ParentIdpTargets, ParentTarget, ParentTargetPolicy } from '../parent-idp-target.js'
import { ParentIdpSettings } from '../parent-idp-settings.js'

class Samples
{
    public static readonly Pem = '-----BEGIN CERTIFICATE-----\nMIIBdummy\n-----END CERTIFICATE-----\n'
    // A real self-signed root (CN=Test Root CA) and a leaf it signed (issuer ≠ subject), for the CA-anchor preflight.
    public static readonly RootPem = `-----BEGIN CERTIFICATE-----
MIIDDzCCAfegAwIBAgIUbAkB+LGm87vDpcFl+iVyKLdGAT0wDQYJKoZIhvcNAQEL
BQAwFzEVMBMGA1UEAwwMVGVzdCBSb290IENBMB4XDTI2MTIyMjEwMDYwNFoXDTM2
MTIxOTEwMDYwNFowFzEVMBMGA1UEAwwMVGVzdCBSb290IENBMIIBIjANBgkqhkiG
9w0BAQEFAAOCAQ8AMIIBCgKCAQEAx/c+PmFKfz61fnD4oNZJOXJF3A2f8NxtK4Ap
GUaVI8gF2r71SPiVVxpJJutkCzc9SlF6EGYGjgdP7/w7WIuaEp2pt4yXsh7WwBl+
szYcZLG7d+Af+l8/Y8VYj/Vr0eES4rmoafbRtN+CsySi651kQLucgS+vofsFJZi9
3WMmJaCsFXwO7oHPUOpeICDa3rvvtzqs6InMWS6PJuguJ1SETqSb5RGgNiEQ3i6b
M4IFbl8XhF6Q4KpYu8YxkFEYgw+hkR+y74nFxEcqi4XjR6kXqhR6EcL/IrwZ4IQV
4XfcoxsVNAh6IZAahhwG2yWDdHFQGFGwMc7Tn4yXelt+IgAz4QIDAQABo1MwUTAd
BgNVHQ4EFgQUe3/xar+sJ+td1BJDDx0vT9cH8FcwHwYDVR0jBBgwFoAUe3/xar+s
J+td1BJDDx0vT9cH8FcwDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOC
AQEAXGkUor1OcX7lRc1T/1mKmT/RtxwKwTAqSjvTDw/4IDVqt8pjn2bMSNGctfmP
gCj4ZP2H6pSo4wEP3+34F27G7t7NE12ToECcRbV3fygDvIR3MLYcJfwXOr1oFT7a
CNQZDs7PoqErFGw5hDZ3VeqYp0P5ArJEsLAyUCRA+ooM+7YVfuiDIao77STtI7Ag
7ox1yqN1CqtJgXQa7AlgS9Du0rSVE9PTALiB4eArqrh3n34BLc7pXjUx0Y/ABr25
/zoi+leG97MKf5r1ERSqzagTTPZsUeYk4trGMeKU27e+DTJvsSkYcIz6BFukSiB9
XXCwPmQzwKhuiqqlYk94KnQLfg==
-----END CERTIFICATE-----
`
    public static readonly LeafPem = `-----BEGIN CERTIFICATE-----
MIICtTCCAZ0CFBymizWtCiRt2uN0tNUveUSC+APIMA0GCSqGSIb3DQEBCwUAMBcx
FTATBgNVBAMMDFRlc3QgUm9vdCBDQTAeFw0yNjEyMjIxMDA2MDRaFw0zNjEyMTkx
MDA2MDRaMBcxFTATBgNVBAMMDGxlYWYuZXhhbXBsZTCCASIwDQYJKoZIhvcNAQEB
BQADggEPADCCAQoCggEBAJoZEvhDgrT/ew3gEuY6wz3ElVRD/sHGZSTGopIgOfrr
wqJKzXmBPAw805vwfpIrO3Ct1qG+PehM5rF5kwu/mR6tgmBcp8dpPBJJv3BNrbj6
yFwunDt/lCmkAA0nkd2CJB7JxBAusjqNnmOyuz09r+dm+KcxBEpPY+FLLRA/sDpK
fXBOp6NJkOdVGMk0jyjj5994CY14dj65/yBF0BPSdtiLKT4toWCaMVf0pCeftW8p
0W/0bNnJBT5+lGt530SH5xExqQgEKYZ/p+x5SnWRp0Kr6HjhLNBj4VZVDsqPjM3A
IWRlC9idzVjEZhxpRFts2S4IQjwVgUBlnBW5yVRUZS0CAwEAATANBgkqhkiG9w0B
AQsFAAOCAQEALi52gdb5K8zX08Kl1a+wEknoZHot7Iza26upI03hBW3KrxMd4TeJ
1ubkHpLhAlXJDlgXRz5tj93oRXJkMuLj27pzF8/rhVCv2/Vclb18XF3llVD5/b+x
Yijvs+329QE8+4pLjcPY4f0Uy6WWBhcUyM+TynXdkCpdrCLdkURNE3Ccn9pGM5+i
VECt01JZj+S2EryXjBtj0ycf3mb7hw1/mfjlrG7OutHIxg1GO9BGI+vsg+k7Unwx
ABZjuHQ++NSc/ZvrNh1/zTdgwYSdIGjMsbS3l73Xe+fgfZj780jJfIw16AJmEqRV
yS1NJpOnhjdrbaH4OR+2gpDekSE82Cyj7w==
-----END CERTIFICATE-----
`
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

describe('ParentTarget.CaRootIssue', () =>
{
    it('accepts a self-signed root (the one shape Node TLS can anchor)', () =>
    {
        assert.equal((Samples.Target({}, { ca: Samples.RootPem }) as ParentTarget).CaRootIssue(), undefined)
    })

    it('rejects a served chain with no self-signed root, pointing at the public root', () =>
    {
        const issue = (Samples.Target({}, { ca: Samples.LeafPem }) as ParentTarget).CaRootIssue()
        assert.ok(issue !== undefined && issue.includes('self-signed public root'), issue)
    })

    it('accepts a bundle that includes the self-signed root alongside the chain', () =>
    {
        assert.equal((Samples.Target({}, { ca: Samples.LeafPem + Samples.RootPem }) as ParentTarget).CaRootIssue(), undefined)
    })

    it('reports an unreadable CA when the PEM is not a parseable certificate', () =>
    {
        const issue = (Samples.Target({}, { ca: Samples.Pem }) as ParentTarget).CaRootIssue()
        assert.ok(issue !== undefined && issue.includes('could not be parsed'), issue)
    })
})

describe('ParentTargetPolicy', () =>
{
    const policy = new ParentTargetPolicy([Samples.ProductionAdmin, Samples.ProductionIssuer])

    it('permits a churn action (temporary) and a delete action (teardown) per capability, never on production', () =>
    {
        // Churn needs temporary.
        assert.equal(ParentTargetPolicy.AllowsTag([ObjectTag.Temporary], ObjectTag.Temporary), true)
        assert.equal(ParentTargetPolicy.AllowsTag([ObjectTag.Temporary, ObjectTag.Teardown], ObjectTag.Temporary), true)
        assert.equal(ParentTargetPolicy.AllowsTag([ObjectTag.Teardown], ObjectTag.Temporary), false)
        // Delete needs teardown.
        assert.equal(ParentTargetPolicy.AllowsTag([ObjectTag.Teardown], ObjectTag.Teardown), true)
        assert.equal(ParentTargetPolicy.AllowsTag([ObjectTag.Temporary, ObjectTag.Teardown], ObjectTag.Teardown), true)
        assert.equal(ParentTargetPolicy.AllowsTag([ObjectTag.Temporary], ObjectTag.Teardown), false)
        // Production is never disposable, whatever else it carries, for either capability.
        assert.equal(ParentTargetPolicy.AllowsTag([ObjectTag.Production, ObjectTag.Temporary, ObjectTag.Teardown], ObjectTag.Temporary), false)
        assert.equal(ParentTargetPolicy.AllowsTag([ObjectTag.Production, ObjectTag.Temporary, ObjectTag.Teardown], ObjectTag.Teardown), false)
        assert.equal(ParentTargetPolicy.AllowsTag([ObjectTag.Production], ObjectTag.Temporary), false)
        assert.equal(ParentTargetPolicy.AllowsTag([], ObjectTag.Temporary), false)
        assert.equal(ParentTargetPolicy.AllowsTag(undefined, ObjectTag.Teardown), false)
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
