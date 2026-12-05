import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

class RetiredPathsGuard
{
    private static readonly RetiredSymbols: readonly string[] = [
        'DockerIdpDriver', 'IdpContainerEnv', 'ExecFileDockerExec', 'DockerEnvironmentRuntime',
        'DockerEnvAdapter', 'DockerImageDigest', 'KindCli', 'KindHiveOrchestrator', 'KindImageLoader',
        'LocalDevCluster', 'KindClusterName', 'TenantIdpMode', 'NoHostEnvironmentRuntime',
        'NoTargetHiveOrchestratorFactory', 'DevPlatformImages', 'InfraTargetMode.Local',
        'StartTenantPlane', 'TenantPlaneComposer', 'AdminProxy', 'IAdminAccess', 'ClusterTunnelPool',
        'ConsoleOwnerResets', 'LocalAgentChannelBackend', 'HiveBootstrapBundle', 'HiveAgentInstaller',
        'HiveAgentUninstaller', 'TenantConsoleInstaller', 'TenantAdminBootstrap', 'InHiveIdpAdmin',
        // The signed-UI-artifact / in-cluster app-UI route (retired 2026-12-04; env-server Publish is the one route).
        'UiDeployActuator', 'UiDeployError', 'IUiDeployActuator', 'UiArtifactSigner', 'ui-unpack'
    ]
    private static readonly RetiredFilePath = 'environments/seed/docker.ts'
    private static readonly RetiredImageTools: readonly string[] = ['kubectl', 'kind', 'docker-cli', 'openssl']
    private static readonly ExcludedDirs: readonly string[] = ['node_modules', 'dist']
    private static readonly TestSegments: readonly string[] = ['tests', '__tests__']
    private static readonly TestSuffix = '.test.ts'
    private static readonly TsSuffix = '.ts'
    private static readonly SelfName = 'retired-paths.test.ts'
    private static readonly SrcDir = 'src'
    // The vendored tenant-plane tree is external code: before the fold-in it lived in node_modules, which
    // ExcludedDirs already skips. The guard keeps platform-admin's OWN code off retired container paths; it
    // does not re-litigate a vendored dependency's internals (retiring those is separate program work).
    private static readonly VendoredDir = 'tenant-plane'
    private static readonly PackageJson = 'package.json'
    private static readonly DockerfileName = 'Dockerfile'
    private static readonly Utf8 = 'utf8'
    private static readonly WordBoundary = '\\b'
    private static readonly FlagsInsensitive = 'i'
    private static readonly PosixSep = '/'
    private static readonly Dot = '.'
    private static readonly ArrowText = ' -> '
    private static readonly HitJoin = '\n'
    private static readonly SymbolsHeader = 'retired symbols still referenced outside tests ('
    private static readonly ToolsHeader = 'Dockerfile still installs retired tools: '
    private static readonly PathHeader = 'retired file path still imported: '
    private static readonly HeaderClose = ')\n'
    private static readonly ToolJoin = ', '

    public static RepoRoot(): string
    {
        let dir = dirname(fileURLToPath(import.meta.url))
        while (!existsSync(join(dir, RetiredPathsGuard.PackageJson)))
        {
            const parent = dirname(dir)
            assert.notEqual(parent, dir)
            dir = parent
        }
        return dir
    }

    public static ScanSources(): string[]
    {
        const root = RetiredPathsGuard.RepoRoot()
        const out: string[] = []
        RetiredPathsGuard.Walk(join(root, RetiredPathsGuard.SrcDir), out)
        return out.filter(f => RetiredPathsGuard.IsProduction(relative(root, f)))
    }

    public static IsProduction(rel: string): boolean
    {
        const segments = rel.split(sep)
        if (segments[0] === RetiredPathsGuard.SrcDir && segments[1] === RetiredPathsGuard.VendoredDir)
        {
            return false
        }
        if (segments.some(s => RetiredPathsGuard.TestSegments.includes(s)))
        {
            return false
        }
        return !rel.endsWith(RetiredPathsGuard.TestSuffix) && segments[segments.length - 1] !== RetiredPathsGuard.SelfName
    }

    public static FindSymbolHits(): string[]
    {
        const root = RetiredPathsGuard.RepoRoot()
        const hits: string[] = []
        for (const file of RetiredPathsGuard.ScanSources())
        {
            const text = readFileSync(file, RetiredPathsGuard.Utf8)
            const rel = relative(root, file).split(sep).join(RetiredPathsGuard.PosixSep)
            for (const symbol of RetiredPathsGuard.RetiredSymbols)
            {
                if (RetiredPathsGuard.References(text, symbol))
                {
                    hits.push(symbol + RetiredPathsGuard.ArrowText + rel)
                }
            }
            if (text.includes(RetiredPathsGuard.RetiredFilePath))
            {
                hits.push(RetiredPathsGuard.PathHeader + rel)
            }
        }
        return hits
    }

    public static FindImageTools(): string[]
    {
        const text = readFileSync(join(RetiredPathsGuard.RepoRoot(), RetiredPathsGuard.DockerfileName), RetiredPathsGuard.Utf8).toLowerCase()
        return RetiredPathsGuard.RetiredImageTools.filter(t => text.includes(t))
    }

    public static HitsMessage(hits: string[]): string
    {
        return RetiredPathsGuard.SymbolsHeader + hits.length + RetiredPathsGuard.HeaderClose + hits.join(RetiredPathsGuard.HitJoin)
    }

    public static ToolsMessage(tools: string[]): string
    {
        return RetiredPathsGuard.ToolsHeader + tools.join(RetiredPathsGuard.ToolJoin)
    }

    private static References(text: string, symbol: string): boolean
    {
        if (symbol.includes(RetiredPathsGuard.PosixSep) || symbol.includes(RetiredPathsGuard.Dot))
        {
            return text.includes(symbol)
        }
        return new RegExp(RetiredPathsGuard.WordBoundary + symbol + RetiredPathsGuard.WordBoundary).test(text)
    }

    private static Walk(dir: string, out: string[]): void
    {
        for (const entry of readdirSync(dir, { withFileTypes: true }))
        {
            if (entry.isDirectory())
            {
                if (!RetiredPathsGuard.ExcludedDirs.includes(entry.name))
                {
                    RetiredPathsGuard.Walk(join(dir, entry.name), out)
                }
            }
            else if (entry.name.endsWith(RetiredPathsGuard.TsSuffix))
            {
                out.push(join(dir, entry.name))
            }
        }
    }
}

class RetiredPathsNames
{
    public static readonly Suite = 'retired container paths'
    public static readonly NoSymbols = 'no source file outside tests references a retired symbol'
    public static readonly NoTools = 'the image installs no kubectl, kind, docker-cli or openssl'
}

describe(RetiredPathsNames.Suite, () =>
{
    it(RetiredPathsNames.NoSymbols, () =>
    {
        const hits = RetiredPathsGuard.FindSymbolHits()
        assert.equal(hits.length, 0, RetiredPathsGuard.HitsMessage(hits))
    })

    it(RetiredPathsNames.NoTools, () =>
    {
        const tools = RetiredPathsGuard.FindImageTools()
        assert.equal(tools.length, 0, RetiredPathsGuard.ToolsMessage(tools))
    })
})
