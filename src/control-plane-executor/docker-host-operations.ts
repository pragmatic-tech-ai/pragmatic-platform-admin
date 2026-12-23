import { readFile, statfs, writeFile } from 'node:fs/promises'
import type { IUpgradeChannel } from './control-plane-executor.js'
import { PodmanHostCommands, PodmanHostOperations, type IHostCommands, type IHostOperations } from './control-plane-host-operations.js'

/** How the hive-laptop's host-agent Docker container is addressed and recreated. */
export interface DockerHostTarget
{
    /** The name of the container that is removed and run again (e.g. `pragmatic-host-agent`). */
    ContainerName: string
    /** The image repository the signed target digest is pulled from, with no tag or digest. */
    Repository: string
    /** The agent's state directory on the host, bind-mounted at the same path in the container. */
    StateDir: string
    /** The agent's configuration directory on the host, bind-mounted read-only at the same path. */
    ConfigDir: string
    /** The machine name the agent enrolled under; the console's host-health read is keyed by it. */
    MachineName: string
    /** The file the pre-roll image reference is written to, so a rollback can run the previous image again. */
    MarkerPath: string
    /** The `PRAGMATIC_HOST_*` environment the container runs with, passed in iteration order. */
    Env: ReadonlyMap<string, string>
}

/** The health gate's clock and bounds; every field defaults to real time and the production bounds. */
export interface DockerHostTiming
{
    /** The wait between two host-health reads. */
    HealthPollMs?: number
    /** How long the gate waits for the recreated agent to report before it gives up. */
    HealthTimeoutMs?: number
    /** The current instant. */
    Now?: () => Date
    /** Waits for the given milliseconds. */
    Sleep?: (ms: number) => Promise<void>
}

/**
 * The host steps of a roll of the host agent, which runs as a Docker container (not a Quadlet) on a hosting machine: the
 * running image is read off the container, the swap pulls `repository@targetDigest`, the apply removes the container and
 * runs it again with the launcher's spec (`18-host-agent.sh`) pinned to that reference, and a rollback runs it again on
 * the reference recorded in the marker file. The agent serves no local HTTP health, so the gate asks the console whether
 * the agent has dialled home since the restart. It is stateful across one sequential roll (the swapped reference and the
 * restart instant), so one instance drives one roll at a time, as the executor does.
 */
export class DockerHostOperations implements IHostOperations
{
    private static readonly Docker = 'docker'
    private static readonly Stat = 'stat'
    private static readonly StatFormatFlag = '-c'
    private static readonly GroupIdTemplate = '%g'
    private static readonly SocketPath = '/var/run/docker.sock'
    private static readonly Inspect = 'inspect'
    private static readonly FormatFlag = '--format'
    private static readonly ImageRefTemplate = '{{.Config.Image}}'
    private static readonly DigestTemplate = '{{.Digest}}'
    private static readonly Pull = 'pull'
    private static readonly Images = 'images'
    private static readonly Image = 'image'
    private static readonly Remove = 'rm'
    private static readonly ForceFlag = '-f'
    private static readonly RunVerb = 'run'
    private static readonly DetachFlag = '-d'
    private static readonly NameFlag = '--name'
    private static readonly RestartFlag = '--restart'
    private static readonly RestartPolicy = 'unless-stopped'
    private static readonly NetworkFlag = '--network'
    private static readonly HostNetwork = 'host'
    private static readonly VolumeFlag = '-v'
    private static readonly GroupAddFlag = '--group-add'
    private static readonly EnvFlag = '-e'
    private static readonly VolumeSeparator = ':'
    private static readonly ReadOnlySuffix = ':ro'
    private static readonly EnvAssign = '='
    private static readonly DigestSeparator = '@'
    private static readonly LineBreak = '\n'
    private static readonly Utf8 = 'utf8'
    private static readonly NotPinnedMessage = 'the container image is not pinned by a sha256 digest: '
    private static readonly NoDatabaseMessage = 'the component has no database configured to dump: '
    private static readonly NoSwapMessage = 'no target image has been swapped in to apply for component '
    private static readonly BadMarkerMessage = 'the previous-image marker holds no digest-pinned reference for component '
    private static readonly DefaultHealthPollMs = 5_000
    private static readonly DefaultHealthTimeoutMs = 180_000

    private readonly healthPollMs: number
    private readonly healthTimeoutMs: number
    private readonly now: () => Date
    private readonly sleep: (ms: number) => Promise<void>
    private swapped: string | undefined
    // The gate is clock-domain-consistent: both sides of the comparison are the ADMIN's `lastReportAt`. Before the
    // restart (after the old container is removed, so its final report is frozen) the agent's last report is captured as
    // the baseline; the gate then waits for the admin to hold a report STRICTLY NEWER than it, which can only come from
    // the recreated agent. The executor-clock `restartedAt` is a fallback bound used only when the baseline read fails
    // (never comparing the executor's clock to the admin's unless there is no admin baseline to compare against).
    private baselineReportAt: string | null
    private restartedAt: Date

    public constructor(private readonly target: DockerHostTarget, private readonly channel: IUpgradeChannel, private readonly commands: IHostCommands = new PodmanHostCommands(), timing: DockerHostTiming = {})
    {
        this.healthPollMs = timing.HealthPollMs ?? DockerHostOperations.DefaultHealthPollMs
        this.healthTimeoutMs = timing.HealthTimeoutMs ?? DockerHostOperations.DefaultHealthTimeoutMs
        this.now = timing.Now ?? (() => new Date())
        this.sleep = timing.Sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
        this.baselineReportAt = null
        this.restartedAt = this.now()
    }

    /** The bare digest of the `repository@sha256:…` reference the container was run with. */
    public async RunningDigest(_component: string): Promise<string>
    {
        const reference = await this.RunningReference()
        return PodmanHostOperations.RefWithDigest.exec(reference)![2]!
    }

    /** The host agent has no database: always throws. */
    public Dump(component: string, _version: string): Promise<void>
    {
        return Promise.reject(new Error(DockerHostOperations.NoDatabaseMessage + component))
    }

    /** Records the running image reference in the marker file, for `Restore`. */
    public async Snapshot(_component: string): Promise<void>
    {
        await writeFile(this.target.MarkerPath, await this.RunningReference(), DockerHostOperations.Utf8)
    }

    /** Pulls the target image; the container is left running until `Apply`. */
    public async Swap(_component: string, targetDigest: string): Promise<void>
    {
        const C = DockerHostOperations
        const pinned = this.target.Repository + C.DigestSeparator + targetDigest
        this.swapped = undefined
        await this.commands.Run(C.Docker, [C.Pull, pinned])
        this.swapped = pinned
    }

    /** Recreates the container on the swapped image. */
    public async Apply(component: string): Promise<void>
    {
        if (this.swapped === undefined)
        {
            throw new Error(DockerHostOperations.NoSwapMessage + component)
        }
        await this.Recreate(this.swapped)
    }

    /** True once the console holds a fresh report that arrived after the last restart; false on timeout. */
    public async AwaitHealthy(_component: string): Promise<boolean>
    {
        const deadline = this.now().getTime() + this.healthTimeoutMs
        while (this.now().getTime() < deadline)
        {
            if (await this.DialledHome())
            {
                return true
            }
            await this.sleep(this.healthPollMs)
        }
        return false
    }

    /** Recreates the container on the image recorded by `Snapshot`. */
    public async Restore(component: string): Promise<void>
    {
        const C = DockerHostOperations
        const previous = (await readFile(this.target.MarkerPath, C.Utf8)).trim()
        if (!PodmanHostOperations.RefWithDigest.test(previous))
        {
            throw new Error(C.BadMarkerMessage + component)
        }
        await this.Recreate(previous)
    }

    /** The bytes free on the filesystem that holds the agent's state directory. */
    public async FreeBytes(_component: string): Promise<number>
    {
        const stats = await statfs(this.target.StateDir)
        return stats.bavail * stats.bsize
    }

    /** Removes the repository's images whose digest is not in `keep`, best-effort. */
    public async Reap(_component: string, keep: readonly string[]): Promise<void>
    {
        const C = DockerHostOperations
        const listing = await this.commands.Output(C.Docker, [C.Images, C.FormatFlag, C.DigestTemplate, this.target.Repository])
        const kept = new Set(keep)
        const superseded = listing.split(C.LineBreak).map(each => each.trim()).filter(each => PodmanHostOperations.BareDigest.test(each) && !kept.has(each))
        for (const digest of superseded)
        {
            try
            {
                await this.commands.Run(C.Docker, [C.Image, C.Remove, this.target.Repository + C.DigestSeparator + digest])
            }
            catch
            {
                // Best-effort: an image still in use (or already gone) is left as it is; the roll already succeeded.
            }
        }
    }

    /** The reference the container was run with (`.Config.Image`; a container carries no `RepoDigests` of its own). */
    private async RunningReference(): Promise<string>
    {
        const C = DockerHostOperations
        const reference = (await this.commands.Output(C.Docker, [C.Inspect, C.FormatFlag, C.ImageRefTemplate, this.target.ContainerName])).trim()
        if (!PodmanHostOperations.RefWithDigest.test(reference))
        {
            throw new Error(C.NotPinnedMessage + reference)
        }
        return reference
    }

    /**
     * Removes the container and runs it again on `reference`. The Docker socket's group id is read from the socket at
     * run time, never hardcoded: a group id that changes with a Docker reinstall or a machine rebuild would otherwise
     * leave a recreated agent with no access to the socket.
     */
    private async Recreate(reference: string): Promise<void>
    {
        const C = DockerHostOperations
        const groupId = (await this.commands.Output(C.Stat, [C.StatFormatFlag, C.GroupIdTemplate, C.SocketPath])).trim()
        try
        {
            await this.commands.Run(C.Docker, [C.Remove, C.ForceFlag, this.target.ContainerName])
        }
        catch
        {
            // There may be no container to remove (a rollback after a failed run); a real leftover fails the run below.
        }
        // The old container is now gone and can report no more, so the agent's current last report is frozen: capture it
        // as the baseline AFTER the removal (not before), or a last-moment report from the old container would race past
        // an earlier baseline and the gate would pass on the agent we just replaced.
        this.baselineReportAt = await this.LastReportAtOrNull()
        const args = [
            C.RunVerb, C.DetachFlag, C.NameFlag, this.target.ContainerName, C.RestartFlag, C.RestartPolicy, C.NetworkFlag, C.HostNetwork,
            C.VolumeFlag, C.SocketPath + C.VolumeSeparator + C.SocketPath, C.GroupAddFlag, groupId,
            C.VolumeFlag, this.target.StateDir + C.VolumeSeparator + this.target.StateDir,
            C.VolumeFlag, this.target.ConfigDir + C.VolumeSeparator + this.target.ConfigDir + C.ReadOnlySuffix,
        ]
        for (const [key, value] of this.target.Env)
        {
            args.push(C.EnvFlag, key + C.EnvAssign + value)
        }
        args.push(reference)
        await this.commands.Run(C.Docker, args)
        this.restartedAt = this.now()
    }

    /**
     * One host-health read: healthy when the console holds a FRESH report that is strictly newer than the baseline
     * captured just before the recreate (admin-domain on both sides). When no baseline was captured (the pre-restart read
     * failed, or the agent had never reported), it falls back to the executor-clock restart instant. A failed read is
     * not-yet-healthy, so the gate keeps polling until its timeout.
     */
    private async DialledHome(): Promise<boolean>
    {
        try
        {
            const health = await this.channel.HostHealth(this.target.MachineName)
            if (!health.fresh || health.lastReportAt === null)
            {
                return false
            }
            if (this.baselineReportAt !== null)
            {
                return Date.parse(health.lastReportAt) > Date.parse(this.baselineReportAt)
            }
            return Date.parse(health.lastReportAt) > this.restartedAt.getTime()
        }
        catch
        {
            return false
        }
    }

    /** The console's current `lastReportAt` for the agent, or null when the read fails or the agent has never reported. */
    private async LastReportAtOrNull(): Promise<string | null>
    {
        try
        {
            return (await this.channel.HostHealth(this.target.MachineName)).lastReportAt
        }
        catch
        {
            return null
        }
    }
}
