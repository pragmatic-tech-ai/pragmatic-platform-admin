import type { OciRegistryClient } from '@pragmatic-tech-ai/pragmatic-release-toolkit'
import type { IControlPlaneDigests, IRunningComponentVersions } from './control-plane-upgrades.js'

/** The running versions of the frontdoor components this console tracks, from a fixed map (platform-admin, for now). */
export class RunningComponentVersions implements IRunningComponentVersions
{
    public constructor(private readonly versions: ReadonlyMap<string, string>)
    {
    }

    public RunningVersionOf(component: string): string | undefined
    {
        return this.versions.get(component)
    }
}

/** A component release version could not be resolved to an index digest on the registry. */
export class ComponentDigestUnresolvedError extends Error
{
    private static readonly ErrorName = 'ComponentDigestUnresolvedError'
    private static readonly Prefix = 'No index digest on the registry for '
    private static readonly Separator = '@'

    public constructor(repo: string, version: string)
    {
        super(ComponentDigestUnresolvedError.Prefix + repo + ComponentDigestUnresolvedError.Separator + version)
        this.name = ComponentDigestUnresolvedError.ErrorName
    }
}

/**
 * Resolves a frontdoor component's release version to its index digest on the OCI registry (GHCR), with the read
 * credential the registry client was built with. The repository of a component is `<namespace>/pragmatic-<component>`
 * (e.g. `pragmatic-tech-ai/pragmatic-platform-admin`); a version with no manifest is an unresolved error.
 */
export class OciComponentDigests implements IControlPlaneDigests
{
    private static readonly ImagePrefix = 'pragmatic-'
    private static readonly RepoSeparator = '/'

    public constructor(private readonly registry: OciRegistryClient, private readonly namespace: string)
    {
    }

    public async DigestFor(component: string, version: string): Promise<string>
    {
        const C = OciComponentDigests
        const repo = this.namespace + C.RepoSeparator + C.ImagePrefix + component
        const digest = await this.registry.HeadManifest(repo, version)
        if (digest === undefined)
        {
            throw new ComponentDigestUnresolvedError(repo, version)
        }
        return digest
    }
}
