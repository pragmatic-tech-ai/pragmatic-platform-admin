import assert from 'node:assert/strict'
import { request } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-app-host'
import { AgentExchangeRefusal, HiveLevel, MessageKind, PlacementFailure, ServiceAccountKeys } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { FakeHiveAgent } from '@pragmatic-tech-ai/pragmatic-hive-protocol/testing'
import { HiveLevel as CustomerHiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { ServiceAccountIssuers } from '../service-account-issuers.js'
import { InternalHost, InternalLink } from '../../internal/internal-host.js'
import { InternalSettings } from '../../internal/internal-settings.js'
import { HiveChannelWorld, WorldRefusalError } from '../../hive-channel/tests/hive-channel-world.js'

class IssuerCases
{
    public static readonly LabelA = 'acme-ab2c'
    public static readonly LabelB = 'globex-q7x2'
    public static readonly Modulus = 'sXchDaQebHnPiGvyDOAT4saGEUetSyo9MKLOoWFsueri23bOdgWp4Dy1WlUzewbgBHod5pcM9H95GQRV3JDXboIRROSBigeC5yjU1hGzHHyXss8UDprecbAYxknTcQkhslANGRUZmdTOQ5qTRsLAt6BTYuyvVRdhS8exSZEy_c4gs_7svlJJQ4H9_NxsiIoLwAEk7-Q3UXERGYw_75IDrGA84-lA_-Ct4eTlXHBIY2EaV7t7LjJaynVJCpkv4LKjTTAumiGUIuQhrNhZLuF_CRWrTRsIPq8tQhOFxfdbp5ZzXRYPEO3fWg56tzVhEuSwjTpTrVJdEBqBFg8JbwFo2Q'

    public static IssuerOf(label: string): string
    {
        return 'https://agent.pragmatic-tech.ai/hives/' + label + '/sa'
    }

    public static Keys(label: string, ...kids: string[]): ServiceAccountKeys
    {
        return ServiceAccountKeys.Create({
            Issuer: IssuerCases.IssuerOf(label),
            Keys: kids.map(kid => ({ kty: 'RSA', kid, use: 'sig', alg: 'RS256', n: IssuerCases.Modulus, e: 'AQAB' })),
        })
    }

    /** A hive enrolled at the Hosted level, whose placement gave it `label`. */
    public static async HostedHive(world: HiveChannelWorld, label: string | undefined, tenant: string = HiveChannelWorld.TenantA): Promise<FakeHiveAgent>
    {
        const agent = new FakeHiveAgent(world.Channel, world.Clock)
        await agent.Enrol(await world.IssueCode(tenant, CustomerHiveLevel.Hosted), tenant, HiveLevel.Hosted)
        if (label !== undefined)
        {
            await world.PlaceHive(agent.Self.Id, label, tenant)
        }
        return agent
    }
}

describe('ServiceAccountKeysHandler and ServiceAccountIssuers', () =>
{
    it('a hive\'s reported keys are served under its own label only', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const a = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        const b = await IssuerCases.HostedHive(world, IssuerCases.LabelB, HiveChannelWorld.TenantB)
        await a.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'a1'))
        assert.deepEqual(world.Issuers.JwksOf(IssuerCases.LabelA)?.keys.map(key => key.kid), ['a1'])
        assert.equal(world.Issuers.JwksOf(IssuerCases.LabelB), undefined)
        await b.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelB, 'b1'))
        assert.deepEqual(world.Issuers.JwksOf(IssuerCases.LabelB)?.keys.map(key => key.kid), ['b1'])
        assert.deepEqual(world.Issuers.JwksOf(IssuerCases.LabelA)?.keys.map(key => key.kid), ['a1'])
    })

    it('another hive\'s report for this label is refused', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const a = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        const b = await IssuerCases.HostedHive(world, IssuerCases.LabelB, HiveChannelWorld.TenantB)
        await a.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'a1'))
        await assert.rejects(b.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'evil')), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.Mismatch)
        assert.deepEqual(world.Issuers.JwksOf(IssuerCases.LabelA)?.keys.map(key => key.kid), ['a1'])
        assert.equal(world.Issuers.JwksOf(IssuerCases.LabelB), undefined)
    })

    it('a hive with no label of its own, or a label that is not a DNS label, publishes nothing', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const unlabelled = await IssuerCases.HostedHive(world, undefined)
        await assert.rejects(unlabelled.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'k')), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.Mismatch)
        const odd = await IssuerCases.HostedHive(world, 'a/../b', HiveChannelWorld.TenantB)
        await assert.rejects(odd.ReportServiceAccountKeys(IssuerCases.Keys('a/../b', 'k')), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.Mismatch)
        assert.equal(world.Issuers.JwksOf('a/../b'), undefined)
    })

    it('an Enrolled hive has no issuer on the platform', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = new FakeHiveAgent(world.Channel, world.Clock)
        await agent.Enrol(await world.IssueCode(), HiveChannelWorld.TenantA, HiveLevel.Enrolled)
        await world.PlaceHive(agent.Self.Id, IssuerCases.LabelA)
        await assert.rejects(agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'k')), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.UnsupportedKind)
        assert.equal(world.Issuers.JwksOf(IssuerCases.LabelA), undefined)
    })

    it('the newest report replaces the older, and a delayed older report never replaces a newer one', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        await agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'k1'))
        world.Clock.Advance(1000)
        await agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'k1', 'k2'))
        assert.deepEqual(world.Issuers.JwksOf(IssuerCases.LabelA)?.keys.map(key => key.kid), ['k1', 'k2'])
        await world.Issuers.Record(agent.Self.Id, IssuerCases.Keys(IssuerCases.LabelA, 'stale'), new Date(world.Clock.Now().getTime() - 60_000))
        assert.deepEqual(world.Issuers.JwksOf(IssuerCases.LabelA)?.keys.map(key => key.kid), ['k1', 'k2'])
    })

    it('a hive its customer left is refused, and its keys are withdrawn', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        await agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'k1'))
        assert.ok(world.Issuers.JwksOf(IssuerCases.LabelA) !== undefined)
        await world.Directory.MarkHiveLeft(agent.Self.Id)
        assert.equal(world.Issuers.JwksOf(IssuerCases.LabelA), undefined)
        assert.equal(world.Issuers.DiscoveryOf(IssuerCases.LabelA), undefined)
        await assert.rejects(agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'late')), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.HiveGone)
    })

    it('keys are withdrawn once the placement of the hive is removing, removed or failed, and nothing is accepted for it', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        await agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'k1'))
        const placement = world.Placements.OfHive(agent.Self.Id)!
        await world.Placements.BeginRemoval(placement.id)
        assert.equal(world.Issuers.JwksOf(IssuerCases.LabelA), undefined)
        await assert.rejects(agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'k2')), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.Mismatch)
        await world.Placements.MarkRemoved(placement.id)
        assert.equal(world.Issuers.DiscoveryOf(IssuerCases.LabelA), undefined)
        const failed = await IssuerCases.HostedHive(world, IssuerCases.LabelB, HiveChannelWorld.TenantB)
        await failed.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelB, 'b1'))
        await world.Placements.MarkFailed(world.Placements.OfHive(failed.Self.Id)!.id, PlacementFailure.EnrolmentFailed)
        assert.equal(world.Issuers.JwksOf(IssuerCases.LabelB), undefined)
    })

    it('keys no report has refreshed for three days are withdrawn, and the next report brings them back', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        await agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'k1'))
        world.Clock.Advance(ServiceAccountIssuers.MaxAgeMs - 1000)
        assert.ok(world.Issuers.JwksOf(IssuerCases.LabelA) !== undefined)
        world.Clock.Advance(2000)
        assert.equal(world.Issuers.JwksOf(IssuerCases.LabelA), undefined)
        await agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'k1'))
        assert.deepEqual(world.Issuers.JwksOf(IssuerCases.LabelA)?.keys.map(key => key.kid), ['k1'])
    })

    it('a key set carrying private key material is refused at decode and nothing is stored', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        const poisoned = { ToJson: () => ({ Issuer: IssuerCases.IssuerOf(IssuerCases.LabelA), Keys: [{ kty: 'RSA', kid: 'k', use: 'sig', alg: 'RS256', n: IssuerCases.Modulus, e: 'AQAB', d: 'AQAB' }] }) }
        await assert.rejects(agent.Send(MessageKind.ServiceAccountKeys, poisoned), (error: unknown) => error instanceof WorldRefusalError && error.Code === AgentExchangeRefusal.Malformed)
        assert.equal(world.Issuers.JwksOf(IssuerCases.LabelA), undefined)
    })

    it('the discovery document names the issuer and jwks_uri exactly', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        assert.equal(world.Issuers.DiscoveryOf(IssuerCases.LabelA), undefined)
        await agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'a1'))
        const document = world.Issuers.DiscoveryOf(IssuerCases.LabelA)
        assert.equal(document?.issuer, 'https://agent.pragmatic-tech.ai/hives/acme-ab2c/sa')
        assert.equal(document?.jwks_uri, 'https://agent.pragmatic-tech.ai/hives/acme-ab2c/sa/keys')
        assert.deepEqual(document?.id_token_signing_alg_values_supported, ['RS256'])
    })

    it('the discovery document advertises the algorithms of the keys the hive reported, not a fixed one', async () =>
    {
        const world = await HiveChannelWorld.Create()
        const agent = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        const ec = ServiceAccountKeys.Create({
            Issuer: IssuerCases.IssuerOf(IssuerCases.LabelA),
            Keys: [{ kty: 'EC', kid: 'e1', use: 'sig', alg: 'ES256', crv: 'P-256', x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU', y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0' }],
        })
        await agent.ReportServiceAccountKeys(ec)
        assert.deepEqual(world.Issuers.DiscoveryOf(IssuerCases.LabelA)?.id_token_signing_alg_values_supported, ['ES256'])
    })
})

type Reply = { status: number; body: unknown }

describe('ServiceAccountIssuerRoutes', () =>
{
    const Secret = 'k'.repeat(40)
    let parent: string
    let world: HiveChannelWorld
    let host: InternalHost
    let bearer: string

    const Get = (path: string, token: string | null = bearer): Promise<Reply> =>
    {
        const address = host.Address()
        const headers: Record<string, string> = token === null ? {} : { authorization: 'Bearer ' + token }
        return new Promise((resolve, reject) =>
        {
            const req = request({ host: address.address, port: address.port, method: 'GET', path, headers }, res =>
            {
                const chunks: Buffer[] = []
                res.on('data', chunk => chunks.push(chunk as Buffer))
                res.on('end', () =>
                {
                    const text = Buffer.concat(chunks).toString('utf8')
                    resolve({ status: res.statusCode ?? 0, body: text.length === 0 ? undefined : JSON.parse(text) })
                })
            })
            req.on('error', reject)
            req.end()
        })
    }

    beforeEach(async () =>
    {
        parent = mkdtempSync(join(tmpdir(), 'sa-issuer-routes-'))
        const file = join(parent, 'internal')
        writeFileSync(file, Secret)
        bearer = InternalApiCredential.FromFile(file).Bearer()
        world = await HiveChannelWorld.Create()
        const never = async (): Promise<never> => { throw new Error('not used') }
        host = new InternalHost(new InternalSettings(0, '127.0.0.1', file), {
            Agent: { Handle: never } as never, Discovery: { Discover: never } as never, Issuers: world.Issuers,
        })
        await host.Listen()
    })

    afterEach(async () =>
    {
        await host.Close()
        rmSync(parent, { recursive: true, force: true })
    })

    it('serves the discovery document and the key set of a label that reported, under the internal bearer', async () =>
    {
        assert.ok(host.Links.includes(InternalLink.ServiceAccountIssuers))
        const agent = await IssuerCases.HostedHive(world, IssuerCases.LabelA)
        await agent.ReportServiceAccountKeys(IssuerCases.Keys(IssuerCases.LabelA, 'a1'))
        const discovery = await Get('/internal/v1/hives/' + IssuerCases.LabelA + '/sa/openid-configuration')
        assert.equal(discovery.status, 200)
        assert.equal((discovery.body as { issuer: string }).issuer, 'https://agent.pragmatic-tech.ai/hives/acme-ab2c/sa')
        assert.equal((discovery.body as { jwks_uri: string }).jwks_uri, 'https://agent.pragmatic-tech.ai/hives/acme-ab2c/sa/keys')
        const keys = await Get('/internal/v1/hives/' + IssuerCases.LabelA + '/sa/keys')
        assert.equal(keys.status, 200)
        assert.deepEqual((keys.body as { keys: { kid: string }[] }).keys.map(key => key.kid), ['a1'])
    })

    it('an unknown label is a 404, the same as a label with no report; no bearer or a wrong one is a 401', async () =>
    {
        assert.equal((await Get('/internal/v1/hives/nobody-zzzz/sa/keys')).status, 404)
        assert.equal((await Get('/internal/v1/hives/nobody-zzzz/sa/openid-configuration')).status, 404)
        assert.equal((await Get('/internal/v1/hives/' + IssuerCases.LabelA + '/sa/keys', null)).status, 401)
        assert.equal((await Get('/internal/v1/hives/' + IssuerCases.LabelA + '/sa/keys', 'wrong')).status, 401)
    })
})
