import type { ManifestRecord } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { ReleaseState } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { PlatformHiveRecords, type PlatformHiveRecord } from '../platform-records.js'

/** Why the image proxy may not serve a digest to a hive. */
export enum RegistryRefusal
{
    UnknownHive = 'unknown-hive',
    Revoked = 'revoked',
    NotAdmitted = 'not-admitted',
    Withdrawn = 'withdrawn',
}

/** The answer to "may this hive pull this digest": `Allowed`, or a `Reason`. */
export class RegistryDecision
{
    public static readonly Allow = new RegistryDecision(true)

    private constructor(public readonly Allowed: boolean, public readonly Reason?: RegistryRefusal)
    {
    }

    public static Refuse(reason: RegistryRefusal): RegistryDecision
    {
        return new RegistryDecision(false, reason)
    }

    public ToJson(): { Allowed: boolean, Reason?: RegistryRefusal }
    {
        return this.Reason === undefined ? { Allowed: this.Allowed } : { Allowed: this.Allowed, Reason: this.Reason }
    }
}

/** The hive records the authorizer reads. */
export interface IRegistryHives
{
    GetHive(id: string): unknown
}

/** The release catalogue the authorizer reads: every manifest, and those the hive's release policy admits. */
export interface IRegistryReleases
{
    AllManifests(): readonly ManifestRecord[]
    AdmittedFor(hiveId: string): readonly ManifestRecord[]
}

/** What a hive's latest signed report says it runs. */
export interface IRunningReleases
{
    /** The release versions the latest signed report names, or undefined when the hive has sent none. */
    RunningVersionsOf(hiveId: string): readonly string[] | undefined
}

/**
 * Whether the image proxy may serve a manifest digest of a repository to a hive (C3.5). Allowed when the hive exists,
 * has not left, is not revoked, and the digest is an image of a verified release that the hive's release policy admits
 * (`PlatformDeploymentRegistry.AdmittedFor`: gated for its tenant, channel, floor, hold) or that the hive currently
 * reports running, and that release is not withdrawn. A withdrawn release is refused even while a hive runs it.
 */
export class RegistryAuthorizer
{
    public constructor(private readonly hives: IRegistryHives, private readonly releases: IRegistryReleases, private readonly running: IRunningReleases)
    {
    }

    public Authorize(hiveId: string, repository: string, digest: string): Promise<RegistryDecision>
    {
        return Promise.resolve(this.Decide(hiveId, repository, digest))
    }

    private Decide(hiveId: string, repository: string, digest: string): RegistryDecision
    {
        const hive = this.hives.GetHive(hiveId) as PlatformHiveRecord | undefined
        if (hive === undefined || PlatformHiveRecords.HasLeft(hive))
        {
            return RegistryDecision.Refuse(RegistryRefusal.UnknownHive)
        }
        if (hive.registryRevoked === true)
        {
            return RegistryDecision.Refuse(RegistryRefusal.Revoked)
        }
        const holders = this.releases.AllManifests().filter(manifest => RegistryAuthorizer.HoldsImage(manifest, repository, digest))
        if (holders.length === 0)
        {
            return RegistryDecision.Refuse(RegistryRefusal.NotAdmitted)
        }
        const usable = new Set<string>(this.releases.AdmittedFor(hiveId).map(manifest => manifest.id))
        const reported = this.running.RunningVersionsOf(hiveId) ?? (hive.engineVersion === undefined ? [] : [hive.engineVersion])
        for (const version of reported)
        {
            usable.add(version)
        }
        if (holders.some(manifest => manifest.withdrawn !== true && usable.has(manifest.id)))
        {
            return RegistryDecision.Allow
        }
        return RegistryDecision.Refuse(holders.some(manifest => manifest.withdrawn === true) ? RegistryRefusal.Withdrawn : RegistryRefusal.NotAdmitted)
    }

    /** Whether a verified release lists an image of `repository` (`pragmatic-tech-ai/<app>`) with this digest. */
    private static HoldsImage(manifest: ManifestRecord, repository: string, digest: string): boolean
    {
        if (manifest.release?.state !== ReleaseState.Verified)
        {
            return false
        }
        const suffix = '/' + repository
        return Object.values(manifest.release.images ?? {}).some(image => image !== undefined && image.digest === digest && (image.repository === repository || image.repository.endsWith(suffix)))
    }
}
