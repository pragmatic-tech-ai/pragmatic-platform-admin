import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { TenantIdpTargetReader, TenantIdpUnreachableError, TenantIdpCredentialUnreadableError, type IServingLabels } from '../tenant-idp-target-reader.js'
import type { HiveOrchestratorFactory } from '../hive-orchestrator-factory.js'
import type { HiveRecord } from '../platform-records.js'
import { KubeApiError, KubeMethod } from '@pragmatic-tech-ai/pragmatic-kube'

const tenantId = 'tenant-x'
const hive = { id: 'hive-1' } as HiveRecord

function b64(text: string): string
{
    return Buffer.from(text, 'utf8').toString('base64')
}

/** A kubectl double returning a `get secret -o json` doc per secret name; records the (namespace, resource) it was asked for. */
class FakeKubectl
{
    public readonly asked: Array<{ ns: string; resource: string }> = []

    public constructor(private readonly secrets: Record<string, Record<string, string>>)
    {
    }

    public async Get(ns: string, resource: string): Promise<string>
    {
        this.asked.push({ ns, resource })
        const name = resource.replace('secret/', '')
        const data = this.secrets[name]
        if (data === undefined)
        {
            return JSON.stringify({ kind: 'Secret', data: {} })
        }
        return JSON.stringify({ kind: 'Secret', data })
    }
}

function factoryOf(kubectl: unknown): HiveOrchestratorFactory
{
    return { For: () => ({ Kubectl: kubectl }) } as unknown as HiveOrchestratorFactory
}

/** A factory whose `For` throws — the hive cannot be reached (unsupported backend, not pushable, no cluster credential). */
function throwingFactoryOf(err: unknown): HiveOrchestratorFactory
{
    return { For: () => { throw err } } as unknown as HiveOrchestratorFactory
}

/** A kubectl double whose `Get` rejects with the supplied error (a kube status error, or a transport failure). */
function failingKubectl(err: unknown): { Get: () => Promise<string> }
{
    return { Get: () => Promise.reject(err) }
}

const serving: IServingLabels = { LabelOfHive: () => 'tenant-x-ab12' }

function reader(kubectl: unknown, labels: IServingLabels = serving, zone: string | undefined = 'hives.test'): TenantIdpTargetReader
{
    return new TenantIdpTargetReader(factoryOf(kubectl), labels, zone)
}

describe('TenantIdpTargetReader', () =>
{
    it('reads the admin target + credential from the serving hive', async () =>
    {
        const kubectl = new FakeKubectl({
            'pragmatic-idp-tenant-x-admin': { 'admin-token': b64('the-admin-token') },
            'pragmatic-idp-tenant-x-tls': { 'ca.crt': b64('-----BEGIN CERTIFICATE-----') },
        })
        const target = await reader(kubectl).Read(tenantId, hive)

        assert.equal(target.idpTarget.adminUrl, 'https://tenant-x-ab12-idp.hives.test')
        assert.equal(target.idpTarget.publicIssuerBase, 'https://tenant-x-ab12-idp.hives.test')
        assert.equal(target.idpTargetCredential.adminToken, 'the-admin-token')
        assert.equal(target.idpTargetCredential.ca, '-----BEGIN CERTIFICATE-----')
        // Reads the IdP namespace's sealed admin + tls Secrets.
        assert.deepEqual(kubectl.asked.map((a) => a.ns), ['pragmatic-idp-tenant-x', 'pragmatic-idp-tenant-x'])
        assert.deepEqual(kubectl.asked.map((a) => a.resource).sort(), ['secret/pragmatic-idp-tenant-x-admin', 'secret/pragmatic-idp-tenant-x-tls'])
    })

    it('refuses when the tenant is not serving (no placement label)', async () =>
    {
        const r = reader(new FakeKubectl({}), { LabelOfHive: () => undefined })
        await assert.rejects(r.Read(tenantId, hive), TenantIdpUnreachableError)
    })

    it('refuses when the hive-IdP zone is not configured', async () =>
    {
        // Construct directly: passing `undefined` through the `reader` helper would hit its default zone.
        const r = new TenantIdpTargetReader(factoryOf(new FakeKubectl({})), serving, undefined)
        await assert.rejects(r.Read(tenantId, hive), TenantIdpUnreachableError)
    })

    it('refuses when the orchestrator yields no kubectl', async () =>
    {
        const r = reader(null)
        await assert.rejects(r.Read(tenantId, hive), TenantIdpUnreachableError)
    })

    it('treats a missing secret key as an unreadable credential', async () =>
    {
        const kubectl = new FakeKubectl({
            'pragmatic-idp-tenant-x-admin': { 'wrong-key': b64('x') },
            'pragmatic-idp-tenant-x-tls': { 'ca.crt': b64('pem') },
        })
        await assert.rejects(reader(kubectl).Read(tenantId, hive), TenantIdpCredentialUnreadableError)
    })

    it('treats a non-JSON secret document as an unreadable credential', async () =>
    {
        const kubectl = { Get: async () => 'not json' }
        await assert.rejects(reader(kubectl).Read(tenantId, hive), TenantIdpCredentialUnreadableError)
    })

    it('surfaces a kube 404 (the IdP Secret is not present yet on a fresh placement) as not reachable, never a raw 500', async () =>
    {
        const notFound = new KubeApiError(404, KubeMethod.Get, '/api/v1/namespaces/pragmatic-idp-tenant-x/secrets/pragmatic-idp-tenant-x-admin', undefined)
        await assert.rejects(reader(failingKubectl(notFound)).Read(tenantId, hive), TenantIdpUnreachableError)
    })

    it('surfaces a kube 403 (the cluster credential may not read the Secret) as an unreadable credential', async () =>
    {
        const forbidden = new KubeApiError(403, KubeMethod.Get, '/api/v1/namespaces/pragmatic-idp-tenant-x/secrets/pragmatic-idp-tenant-x-admin', undefined)
        await assert.rejects(reader(failingKubectl(forbidden)).Read(tenantId, hive), TenantIdpCredentialUnreadableError)
    })

    it('surfaces a transport failure reaching the cluster API as not reachable', async () =>
    {
        await assert.rejects(reader(failingKubectl(new Error('kubernetes API request failed'))).Read(tenantId, hive), TenantIdpUnreachableError)
    })

    it('surfaces an orchestrator that cannot reach the hive (For throws) as not reachable', async () =>
    {
        const r = new TenantIdpTargetReader(throwingFactoryOf(new Error('this hive is managed by pulled intents')), serving, 'hives.test')
        await assert.rejects(r.Read(tenantId, hive), TenantIdpUnreachableError)
    })
})
