import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RequestOptions } from 'node:https'
import { ApiKubectl, KubeContentType, KubeMethod, KubectlCli, type KubeResponse } from '@pragmatic-tech-ai/pragmatic-kube'
import { HiveBackend, InfraMode, KubectlHiveOrchestrator, type HiveRecord } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { ClusterCredentialHandover } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { HostedClusterKubeTransport, HostedCredentialInvalidError, HostedKubeconfig, type IClusterCredentialSource, type IKubeHttpsRequester } from '../hosted-cluster-kube-transport.js'
import { HostedHiveOrchestratorFactory } from '../hosted-hive-orchestrator-factory.js'
import { RegistryRefImageDigest } from '../image-digest.js'

/** The samples and names the suite uses; the PEM bodies are opaque placeholders (the https layer is stubbed). */
class TransportCases
{
    public static readonly Ref = ClusterCredentialHandover.ReferenceFor('pl-1')
    public static readonly CaPem = '-----BEGIN CERTIFICATE-----\nCA\n-----END CERTIFICATE-----\n'
    public static readonly CertPem = '-----BEGIN CERTIFICATE-----\nCLIENT\n-----END CERTIFICATE-----\n'
    public static readonly KeyPem = '-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----\n'
    public static readonly Token = 'tok-0123456789'
    public static readonly Namespace = 'env-a'
    public static readonly DeploymentManifest = JSON.stringify({ apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'server', namespace: 'env-a' }, spec: { replicas: 1 } })
    public static readonly RolledOut = JSON.stringify({ metadata: { generation: 2 }, spec: { replicas: 1 }, status: { observedGeneration: 2, updatedReplicas: 1, replicas: 1, availableReplicas: 1 } })

    public static B64(text: string): string
    {
        return Buffer.from(text).toString('base64')
    }

    public static CertKubeconfig(server = 'https://100.64.0.9:16443'): string
    {
        const T = TransportCases
        return [
            'apiVersion: v1', 'kind: Config', 'current-context: hosted',
            'clusters:', '- name: c1', '  cluster:', `    server: ${server}`, `    certificate-authority-data: ${T.B64(T.CaPem)}`,
            'users:', '- name: u1', '  user:', `    client-certificate-data: ${T.B64(T.CertPem)}`, `    client-key-data: ${T.B64(T.KeyPem)}`,
            'contexts:', '- name: hosted', '  context:', '    cluster: c1', '    user: u1', ''
        ].join('\n')
    }

    public static TokenKubeconfig(): string
    {
        const T = TransportCases
        return [
            'apiVersion: v1', 'kind: Config',
            'clusters:', '- name: c1', '  cluster:', '    server: https://cluster.example:6443/prefix/', `    certificate-authority-data: ${T.B64(T.CaPem)}`,
            'users:', '- name: u1', '  user:', `    token: ${T.Token}`, ''
        ].join('\n')
    }

    public static Hive(configRef: string): HiveRecord
    {
        return { id: 'hvaaaaaaaaaa', tenantId: 'acme', displayName: 'hive', cluster: { backend: HiveBackend.Local, mode: InfraMode.Attach, configRef }, registry: { mode: InfraMode.Attach }, createdAt: '2026-11-24T00:00:00.000Z' }
    }
}

class FakeCredentials implements IClusterCredentialSource
{
    public readonly Values = new Map<string, Buffer>()

    public Get(ref: string): Promise<Buffer | undefined>
    {
        const value = this.Values.get(ref)
        return Promise.resolve(value === undefined ? undefined : Buffer.from(value))
    }
}

/** The stubbed https layer: records each request and answers like a cluster whose deployment is rolled out. */
class RecordingRequester implements IKubeHttpsRequester
{
    public readonly Requests: Array<{ Options: RequestOptions; Body: string | undefined }> = []

    public Request(options: RequestOptions, body: string | undefined): Promise<KubeResponse>
    {
        this.Requests.push({ Options: options, Body: body })
        const response = options.method === KubeMethod.Get ? TransportCases.RolledOut : '{}'
        return Promise.resolve({ status: 200, body: response })
    }
}

/** Replaces every child-process entry point with a recorder; Restore puts them back. */
class ChildProcessTrap
{
    private static readonly Names = ['execFile', 'exec', 'spawn', 'fork', 'execFileSync', 'execSync', 'spawnSync'] as const
    public readonly Calls: string[] = []
    private readonly originals = new Map<string, unknown>()

    public Arm(): void
    {
        const target = childProcess as unknown as Record<string, unknown>
        for (const name of ChildProcessTrap.Names)
        {
            this.originals.set(name, target[name])
            target[name] = () =>
            {
                this.Calls.push(name)
                throw new Error('child process used: ' + name)
            }
        }
        syncBuiltinESMExports()
    }

    public Restore(): void
    {
        const target = childProcess as unknown as Record<string, unknown>
        for (const [name, original] of this.originals)
        {
            target[name] = original
        }
        syncBuiltinESMExports()
    }
}

describe('HostedKubeconfig', () =>
{
    const T = TransportCases

    it('parses the current context: server, CA and client certificate and key', () =>
    {
        const endpoint = HostedKubeconfig.Parse(Buffer.from(T.CertKubeconfig()))
        assert.equal(endpoint.Host, '100.64.0.9')
        assert.equal(endpoint.Port, 16443)
        assert.equal(endpoint.BasePath, '')
        assert.equal(endpoint.Ca?.toString(), T.CaPem)
        assert.equal(endpoint.ClientCert?.toString(), T.CertPem)
        assert.equal(endpoint.ClientKey?.toString(), T.KeyPem)
        assert.equal(endpoint.Token, undefined)
    })

    it('parses the token variant without a current context, keeping the server path prefix', () =>
    {
        const endpoint = HostedKubeconfig.Parse(Buffer.from(T.TokenKubeconfig()))
        assert.equal(endpoint.Host, 'cluster.example')
        assert.equal(endpoint.Port, 6443)
        assert.equal(endpoint.BasePath, '/prefix')
        assert.equal(endpoint.Token, T.Token)
        assert.equal(endpoint.ClientCert, undefined)
    })

    it('refuses a non-https server, a missing credential and junk, never echoing the content', () =>
    {
        const noAuth = 'apiVersion: v1\nkind: Config\nclusters:\n- name: c\n  cluster:\n    server: https://x:1\nusers:\n- name: u\n  user: {}\n'
        for (const bad of [T.CertKubeconfig('http://insecure:8080'), noAuth, 'not: [a kubeconfig', ''])
        {
            assert.throws(() => HostedKubeconfig.Parse(Buffer.from(bad)), (error: unknown) => error instanceof HostedCredentialInvalidError && !error.message.includes('insecure'))
        }
    })
})

describe('HostedClusterKubeTransport', () =>
{
    const T = TransportCases

    it('authenticates with the client certificate and trusts the cluster CA', async () =>
    {
        const credentials = new FakeCredentials()
        credentials.Values.set(T.Ref, Buffer.from(T.CertKubeconfig()))
        const requester = new RecordingRequester()
        const response = await new HostedClusterKubeTransport(credentials, T.Ref, requester).Send(KubeMethod.Post, '/api/v1/namespaces', '{"a":1}', KubeContentType.Json)
        assert.equal(response.status, 200)
        const { Options, Body } = requester.Requests[0]!
        assert.equal(Options.host, '100.64.0.9')
        assert.equal(Options.port, 16443)
        assert.equal(Options.path, '/api/v1/namespaces')
        assert.equal(Options.method, 'POST')
        assert.equal(String(Options.ca), T.CaPem)
        assert.equal(String(Options.cert), T.CertPem)
        assert.equal(String(Options.key), T.KeyPem)
        assert.equal((Options.headers as Record<string, unknown>).Authorization, undefined)
        assert.equal((Options.headers as Record<string, unknown>)['Content-Type'], KubeContentType.Json)
        assert.equal(Body, '{"a":1}')
    })

    it('authenticates with the bearer token and prefixes the path', async () =>
    {
        const credentials = new FakeCredentials()
        credentials.Values.set(T.Ref, Buffer.from(T.TokenKubeconfig()))
        const requester = new RecordingRequester()
        await new HostedClusterKubeTransport(credentials, T.Ref, requester).Send(KubeMethod.Get, '/api/v1/nodes', undefined, KubeContentType.Json)
        const { Options } = requester.Requests[0]!
        assert.equal(Options.path, '/prefix/api/v1/nodes')
        assert.equal((Options.headers as Record<string, unknown>).Authorization, 'Bearer ' + T.Token)
        assert.equal(Options.cert, undefined)
        assert.equal(Options.key, undefined)
    })

    it('reads the credential per call: a rotation is used next, a deleted one is refused naming only the reference', async () =>
    {
        const credentials = new FakeCredentials()
        credentials.Values.set(T.Ref, Buffer.from(T.CertKubeconfig()))
        const requester = new RecordingRequester()
        const transport = new HostedClusterKubeTransport(credentials, T.Ref, requester)
        await transport.Send(KubeMethod.Get, '/x', undefined, KubeContentType.Json)
        credentials.Values.set(T.Ref, Buffer.from(T.CertKubeconfig('https://100.64.0.10:16443')))
        await transport.Send(KubeMethod.Get, '/x', undefined, KubeContentType.Json)
        assert.deepEqual(requester.Requests.map(r => r.Options.host), ['100.64.0.9', '100.64.0.10'])
        credentials.Values.delete(T.Ref)
        await assert.rejects(transport.Send(KubeMethod.Get, '/x', undefined, KubeContentType.Json), /no cluster credential is stored under clusters\/pl-1$/)
    })
})

describe('the hosted push', () =>
{
    const T = TransportCases

    it('a placed hive is driven through the API client; a legacy record keeps its context', () =>
    {
        const factory = new HostedHiveOrchestratorFactory(undefined, join(tmpdir(), 'hosted-kube-data'), new RegistryRefImageDigest(), undefined, new FakeCredentials())
        const placed = factory.For(T.Hive(T.Ref)) as KubectlHiveOrchestrator
        assert.ok(placed instanceof KubectlHiveOrchestrator)
        assert.ok(placed.Kubectl instanceof ApiKubectl)
        const legacy = factory.For(T.Hive('pragmatic-hive')) as KubectlHiveOrchestrator
        assert.ok(legacy.Kubectl instanceof KubectlCli)
    })

    it('the hosted push suite runs with no kubectl on PATH', async () =>
    {
        const credentials = new FakeCredentials()
        credentials.Values.set(T.Ref, Buffer.from(T.CertKubeconfig()))
        const requester = new RecordingRequester()
        const factory = new HostedHiveOrchestratorFactory(undefined, join(tmpdir(), 'hosted-kube-data'), new RegistryRefImageDigest(), undefined, credentials, requester)
        const trap = new ChildProcessTrap()
        const savedPath = process.env.PATH
        process.env.PATH = ''
        trap.Arm()
        try
        {
            const kubectl = (factory.For(T.Hive(T.Ref)) as KubectlHiveOrchestrator).Kubectl
            await kubectl.Apply(T.DeploymentManifest)
            await kubectl.RolloutStatus(T.Namespace, 'server')
            const health = await kubectl.Find(T.Namespace, 'deployment/server')
            assert.ok(health !== undefined && JSON.parse(health).status.availableReplicas === 1, 'health is a direct API read of the deployment status')
        }
        finally
        {
            trap.Restore()
            process.env.PATH = savedPath
        }
        assert.deepEqual(trap.Calls, [], 'no child process of any kind')
        assert.deepEqual(requester.Requests.map(r => r.Options.method), ['PATCH', 'GET', 'GET'])
        assert.ok(requester.Requests.every(r => r.Options.host === '100.64.0.9' && String(r.Options.cert) === T.CertPem))
    })
})
