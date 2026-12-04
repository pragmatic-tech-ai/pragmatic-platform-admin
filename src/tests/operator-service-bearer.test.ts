import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { IncomingMessage } from 'node:http'
import { AutomationPrincipal } from '@pragmatic-tech-ai/pragmatic-app-host'
import { FakeOidcHttpClient, FakeOidcIdp } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc/testing'
import { OperatorRoleClaims } from '../operator-sessions.js'
import { OperatorServiceBearer, OperatorServiceBearerSettings } from '../operator-service-bearer.js'

class Fixture
{
    public static readonly Issuer = 'https://login.dev.test/realms/staff'
    public static readonly Resource = 'pragmatic-platform-admin'
    public static readonly OtherResource = 'pragmatic-ledger'
    public static readonly ClientId = 'coordinator'

    public static Request(authorization: string | undefined): IncomingMessage
    {
        return { headers: authorization === undefined ? {} : { authorization } } as unknown as IncomingMessage
    }

    public static async Bearer(idp: FakeOidcIdp): Promise<OperatorServiceBearer>
    {
        const settings = new OperatorServiceBearerSettings(idp.Issuer, idp.DiscoveryUrl, Fixture.Resource, undefined, new FakeOidcHttpClient(idp))
        return new OperatorServiceBearer(settings)
    }

    public static ServiceClaims(audience: string = Fixture.Resource): Record<string, unknown>
    {
        return {
            sub: 'service:' + Fixture.ClientId,
            aud: audience,
            azp: Fixture.ClientId,
            pragmatic_principal: 'service',
            app_roles: { [Fixture.Resource]: [OperatorRoleClaims.Full] },
        }
    }
}

describe('OperatorServiceBearer', () =>
{
    it('turns a valid service token into an automation session: agent:<id>, service-marked, with the operator app_roles', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = await Fixture.Bearer(idp)
        const token = await idp.MintIdToken(Fixture.ServiceClaims(), { typ: 'at+jwt' })
        const session = await bearer.Authenticate(Fixture.Request('Bearer ' + token))
        assert.notEqual(session, null)
        assert.equal(session?.Subject, 'agent:coordinator')
        assert.equal(AutomationPrincipal.IsService(session), true)
        assert.deepEqual(session?.Claims.Values(OperatorRoleClaims.RoleClaim), [OperatorRoleClaims.Full])
        assert.equal(session?.Claims.First(OperatorRoleClaims.EmailClaim), undefined)
    })

    it('returns null when there is no Authorization header, or it is not a Bearer', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = await Fixture.Bearer(idp)
        assert.equal(await bearer.Authenticate(Fixture.Request(undefined)), null)
        assert.equal(await bearer.Authenticate(Fixture.Request('Basic abc')), null)
    })

    it('returns null for an expired service token', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = await Fixture.Bearer(idp)
        const token = await idp.MintIdToken(Fixture.ServiceClaims(), { typ: 'at+jwt', expSecondsFromNow: -3600 })
        assert.equal(await bearer.Authenticate(Fixture.Request('Bearer ' + token)), null)
    })

    it('returns null for a token minted for another console resource (wrong aud)', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = await Fixture.Bearer(idp)
        const token = await idp.MintIdToken(Fixture.ServiceClaims(Fixture.OtherResource), { typ: 'at+jwt' })
        assert.equal(await bearer.Authenticate(Fixture.Request('Bearer ' + token)), null)
    })

    it('returns null for a token whose pragmatic_principal is absent or not service', async () =>
    {
        const idp = await FakeOidcIdp.Create(Fixture.Issuer)
        const bearer = await Fixture.Bearer(idp)
        const noPrincipal = { ...Fixture.ServiceClaims() }
        delete noPrincipal.pragmatic_principal
        const person = { ...Fixture.ServiceClaims(), pragmatic_principal: 'person' }
        assert.equal(await bearer.Authenticate(Fixture.Request('Bearer ' + await idp.MintIdToken(noPrincipal, { typ: 'at+jwt' }))), null)
        assert.equal(await bearer.Authenticate(Fixture.Request('Bearer ' + await idp.MintIdToken(person, { typ: 'at+jwt' }))), null)
    })
})
