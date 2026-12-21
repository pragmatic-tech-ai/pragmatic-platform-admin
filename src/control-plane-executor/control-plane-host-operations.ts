import { execFile, spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { copyFile, readFile, statfs, unlink, writeFile } from 'node:fs/promises'

/**
 * The host steps a control-plane roll performs on the frontdoor VPS, as a seam the roll engine drives. The engine owns
 * the order and the health gate; this interface owns the imperative host work — reading the running image, dumping the
 * component's database, snapshotting and swapping the Quadlet, restarting through the user manager, gating on health and
 * restoring the snapshot. Keeping it a seam lets the engine be exercised against a fake, and lets the one real
 * implementation (`PodmanHostOperations`) carry every `podman`/`systemctl --user`/`pg_dump` call in one audited place.
 * Every method is scoped to one component and leaves the host either fully advanced to the next step or unchanged.
 */
export interface IHostOperations
{
    /**
     * The bare index digest (`sha256:<64 hex>`) the component's Quadlet is pinned to now — the image it is running before
     * the roll. Extracted from the Quadlet's `repository@sha256:…` reference so it compares to (and reports as) the bare
     * `TargetDigest`, never the full registry reference.
     */
    RunningDigest(component: string): Promise<string>
    /** Takes a pre-roll state dump of the component (so a bad roll can be undone out of band); throws if it fails. */
    Dump(component: string, version: string): Promise<void>
    /** Snapshots the live Quadlet to its `.bak` so the roll (or a later manual rollback) can be undone to it. */
    Snapshot(component: string): Promise<void>
    /**
     * Pulls the target image — the running image's repository at `targetDigest` — and rewrites only the Quadlet `Image=`
     * line to that `repository@targetDigest` reference; throws before any change if the pull fails. `targetDigest` is the
     * bare signed digest; the repository is read from the Quadlet so the pull resolves and the running image stays the
     * same artifact, moved only to the ordered digest.
     */
    Swap(component: string, targetDigest: string): Promise<void>
    /** Reloads the user manager and restarts the component so it runs the swapped image. */
    Apply(component: string): Promise<void>
    /** Polls the component's health until it passes within a bounded timeout; resolves true when healthy, false on timeout. */
    AwaitHealthy(component: string): Promise<boolean>
    /** Restores the `.bak` Quadlet `Image=` and restarts the component — the rollback the engine runs on a failed gate. */
    Restore(component: string): Promise<void>
    /**
     * The bytes free on the filesystem that holds the component's image store, so the roll can refuse before a pull it
     * has no room to unpack (which otherwise fails mid-unpack with `no space left on device` and rolls back).
     */
    FreeBytes(component: string): Promise<number>
    /**
     * Removes the component's superseded images — every image of its repository whose digest is not in `keep` — so the
     * store does not grow by one image per roll. `keep` is the digests to retain: the just-rolled target and the image
     * it replaced (kept for `platform.control-plane.rollback`). Best-effort: an image still in use (or already gone) is
     * left as it is. Runs only after a roll is `Done`, so it never touches the running image.
     */
    Reap(component: string, keep: readonly string[]): Promise<void>
}

/** How one frontdoor control-plane component is addressed on the host: its Quadlet, its pod, its database and health. */
export interface ControlPlaneHostTarget
{
    /** The absolute path of the component's Quadlet file under the service user's `containers/systemd` directory. */
    QuadletPath: string
    /** The `systemctl --user` unit name of the component (e.g. `platform-admin`). */
    Unit: string
    /** The name of the Postgres container in the component's pod the pre-roll dump runs `pg_dump` inside. */
    PostgresContainer: string
    /** The database `pg_dump` dumps. */
    Database: string
    /** The directory pre-roll dumps are written to (one file per roll, named by version and time). */
    DumpDirectory: string
    /** The localhost health URL polled after the restart (e.g. `http://127.0.0.1:7000/healthz`). */
    HealthUrl: string
}

/**
 * Runs the host processes the roll shells out to, as a seam over Node's child-process layer so the file-system work in
 * `PodmanHostOperations` can be exercised without a real `podman`/`systemctl`/`pg_dump`. `Run` is for commands whose
 * output is discarded (a `podman pull`, a `systemctl --user` verb); `Capture` streams a command's stdout to a host file
 * (the `pg_dump -Fc` dump, which the co-located executor writes on the host because the Postgres container is read-only
 * and does not mount the dump directory). Both reject on a non-zero exit.
 */
export interface IHostCommands
{
    /** Runs a command to completion, resolving on exit 0 and rejecting with the process error otherwise; output ignored. */
    Run(command: string, args: readonly string[]): Promise<void>
    /** Runs a command streaming its stdout to `file`; rejects (and removes any partial `file`) on a non-zero exit or error. */
    Capture(command: string, args: readonly string[], file: string): Promise<void>
    /** Runs a command to completion and resolves with its captured stdout (for a listing); rejects on a non-zero exit. */
    Output(command: string, args: readonly string[]): Promise<string>
}

/** The default `IHostCommands`: real `execFile` for `Run`, a real `spawn` streamed to a file for `Capture`. */
export class PodmanHostCommands implements IHostCommands
{
    private static readonly CaptureFailedPrefix = 'command exited with code '

    public Run(command: string, args: readonly string[]): Promise<void>
    {
        return new Promise((resolve, reject) =>
        {
            execFile(command, [...args], error => error === null ? resolve() : reject(error))
        })
    }

    public Output(command: string, args: readonly string[]): Promise<string>
    {
        return new Promise((resolve, reject) =>
        {
            execFile(command, [...args], (error, stdout) => error === null ? resolve(stdout) : reject(error))
        })
    }

    public Capture(command: string, args: readonly string[], file: string): Promise<void>
    {
        return new Promise((resolve, reject) =>
        {
            const child = spawn(command, [...args])
            const out = createWriteStream(file)
            const abort = (error: Error): void =>
            {
                out.destroy()
                child.kill()
                void unlink(file).catch(() => undefined)
                reject(error)
            }
            child.once('error', abort)
            out.once('error', abort)
            // Keep the file handle open past stdout's EOF so a non-zero exit removes the partial dump instead of keeping it.
            child.stdout.pipe(out, { end: false })
            child.once('close', code =>
            {
                if (code === 0)
                {
                    out.end(() => resolve())
                }
                else
                {
                    abort(new Error(PodmanHostCommands.CaptureFailedPrefix + String(code)))
                }
            })
        })
    }
}

/**
 * Performs the host steps of a control-plane roll as the service user, over rootless Podman Quadlets and the user
 * systemd manager, exactly as the manual runbook (`frontdoor.md` §2c) does by hand: `podman exec … pg_dump -Fc` streamed
 * to the pre-roll dump file, a `.bak` copy of the Quadlet for rollback, `podman pull` of the pinned digest and an
 * `Image=` rewrite for the swap, `systemctl --user daemon-reload` + `restart` to apply, a health poll of the component's
 * localhost endpoint for the gate, and the `.bak` restore for rollback. It pins to the signed `targetDigest` under the
 * running image's repository and never to a tag, so the running image is exactly the order's; it needs no registry read
 * credential because `podman pull` of the pinned digest both fetches and proves the image, and the order's digest is
 * already the platform-signed, action-validated artifact. It touches only the files and units of the components it is
 * configured for.
 */
export class PodmanHostOperations implements IHostOperations
{
    private static readonly Podman = 'podman'
    private static readonly Systemctl = 'systemctl'
    private static readonly SystemctlUser = '--user'
    private static readonly DaemonReload = 'daemon-reload'
    private static readonly Restart = 'restart'
    private static readonly Pull = 'pull'
    private static readonly Images = 'images'
    private static readonly Rmi = 'rmi'
    private static readonly FormatFlag = '--format'
    private static readonly DigestTemplate = '{{.Digest}}'
    private static readonly Exec = 'exec'
    private static readonly PgDump = 'pg_dump'
    private static readonly PgDumpCustomFormat = '-Fc'
    private static readonly PgDumpDatabaseFlag = '-d'
    private static readonly ImagePrefix = 'Image='
    private static readonly BakSuffix = '.bak'
    private static readonly DumpPrefix = 'control-plane-'
    private static readonly DumpMiddle = '-pre-'
    private static readonly DumpSuffix = '.dump'
    private static readonly Utf8 = 'utf8'
    private static readonly LineBreak = '\n'
    private static readonly PathSeparator = '/'
    private static readonly ColonReplacement = '-'
    private static readonly DigestSeparator = '@'
    /** An image reference pinned by digest: `<repository>@sha256:<64 hex>`. Group 1 is the repository, group 2 the digest. */
    private static readonly RefWithDigest = /^(.+)@(sha256:[0-9a-f]{64})$/
    /** A bare index digest with no repository: `sha256:<64 hex>`. */
    private static readonly BareDigest = /^sha256:[0-9a-f]{64}$/
    private static readonly MissingImageMessage = 'the Quadlet has no Image= line: '
    private static readonly NotPinnedMessage = 'the Quadlet Image is not pinned by a sha256 digest: '
    private static readonly NoRepositoryMessage = 'the Quadlet Image names no repository to pull the target digest from: '
    private static readonly UnknownComponentMessage = 'no host target configured for control-plane component '
    private static readonly NoDatabaseMessage = 'the component has no database configured to dump: '
    private static readonly Empty = ''
    private static readonly HealthPollMs = 2_000
    private static readonly HealthTimeoutMs = 120_000
    private static readonly HealthOkFloor = 200
    private static readonly HealthOkCeil = 300

    public constructor(private readonly targets: ReadonlyMap<string, ControlPlaneHostTarget>, private readonly commands: IHostCommands = new PodmanHostCommands())
    {
    }

    public async RunningDigest(component: string): Promise<string>
    {
        const C = PodmanHostOperations
        const { lines, index } = await this.ReadImageLine(component)
        return C.DigestOf(C.ImageValue(lines[index]!))
    }

    public async Dump(component: string, version: string): Promise<void>
    {
        const C = PodmanHostOperations
        const target = this.Target(component)
        if (target.PostgresContainer === C.Empty || target.Database === C.Empty)
        {
            // A dump was requested for a component that carries no Postgres container / database: fail closed with a
            // clear reason, so the roll abandons cleanly (the engine reports it) instead of shelling out a `podman exec
            // "" pg_dump` that fails opaquely — a stateless component should never roll believing it was dump-protected.
            throw new Error(C.NoDatabaseMessage + component)
        }
        const file = target.DumpDirectory + C.PathSeparator + C.DumpPrefix + component + C.DumpMiddle + version + C.ColonReplacement + C.Stamp() + C.DumpSuffix
        // pg_dump runs inside the Postgres container but the dump is a host file: the executor streams stdout to it,
        // because the container is read-only and does not mount the dump directory (so `pg_dump -f <hostpath>` could not
        // write it).
        await this.commands.Capture(C.Podman, [C.Exec, target.PostgresContainer, C.PgDump, C.PgDumpCustomFormat, C.PgDumpDatabaseFlag, target.Database], file)
    }

    public async Snapshot(component: string): Promise<void>
    {
        const path = this.Target(component).QuadletPath
        await copyFile(path, path + PodmanHostOperations.BakSuffix)
    }

    public async Swap(component: string, targetDigest: string): Promise<void>
    {
        const C = PodmanHostOperations
        const { path, lines, index } = await this.ReadImageLine(component)
        const repository = C.RepositoryOf(C.ImageValue(lines[index]!))
        const pinned = repository + C.DigestSeparator + targetDigest
        await this.commands.Run(C.Podman, [C.Pull, pinned])
        const indent = C.Indent(lines[index]!)
        lines[index] = indent + C.ImagePrefix + pinned
        await writeFile(path, lines.join(C.LineBreak), C.Utf8)
    }

    public async Apply(component: string): Promise<void>
    {
        const C = PodmanHostOperations
        await this.commands.Run(C.Systemctl, [C.SystemctlUser, C.DaemonReload])
        await this.commands.Run(C.Systemctl, [C.SystemctlUser, C.Restart, this.Target(component).Unit])
    }

    public async AwaitHealthy(component: string): Promise<boolean>
    {
        const C = PodmanHostOperations
        const url = this.Target(component).HealthUrl
        const deadline = Date.now() + C.HealthTimeoutMs
        while (Date.now() < deadline)
        {
            if (await PodmanHostOperations.Healthy(url))
            {
                return true
            }
            await PodmanHostOperations.Sleep(C.HealthPollMs)
        }
        return false
    }

    public async Restore(component: string): Promise<void>
    {
        const path = this.Target(component).QuadletPath
        await copyFile(path + PodmanHostOperations.BakSuffix, path)
        await this.Apply(component)
    }

    public async FreeBytes(component: string): Promise<number>
    {
        // The Quadlet lives on the same filesystem as the service user's image store, so its free space is the pull's.
        const stats = await statfs(this.Target(component).QuadletPath)
        return stats.bavail * stats.bsize
    }

    public async Reap(component: string, keep: readonly string[]): Promise<void>
    {
        const C = PodmanHostOperations
        const { lines, index } = await this.ReadImageLine(component)
        const repository = C.RepositoryOf(C.ImageValue(lines[index]!))
        const listing = await this.commands.Output(C.Podman, [C.Images, C.FormatFlag, C.DigestTemplate, repository])
        const kept = new Set(keep)
        const superseded = listing.split(C.LineBreak).map(each => each.trim()).filter(each => C.BareDigest.test(each) && !kept.has(each))
        for (const digest of superseded)
        {
            await this.RemoveImage(repository + C.DigestSeparator + digest)
        }
    }

    /** Removes one image by its pinned reference, tolerating an image that is still in use or already gone (best-effort reap). */
    private async RemoveImage(reference: string): Promise<void>
    {
        const C = PodmanHostOperations
        try
        {
            await this.commands.Run(C.Podman, [C.Rmi, reference])
        }
        catch
        {
            // Best-effort: a still-referenced or already-removed image is left as it is; the roll already succeeded.
        }
    }

    /** Reads the Quadlet, returning its lines and the index of the `Image=` line; throws if there is no such line. */
    private async ReadImageLine(component: string): Promise<{ path: string; lines: string[]; index: number }>
    {
        const C = PodmanHostOperations
        const path = this.Target(component).QuadletPath
        const lines = (await readFile(path, C.Utf8)).split(C.LineBreak)
        const index = lines.findIndex(each => each.trimStart().startsWith(C.ImagePrefix))
        if (index === -1)
        {
            throw new Error(C.MissingImageMessage + component)
        }
        return { path, lines, index }
    }

    private Target(component: string): ControlPlaneHostTarget
    {
        const target = this.targets.get(component)
        if (target === undefined)
        {
            throw new Error(PodmanHostOperations.UnknownComponentMessage + component)
        }
        return target
    }

    /** The reference on an `Image=` line: the value after the prefix, with its indentation and surrounding space removed. */
    private static ImageValue(line: string): string
    {
        return line.trimStart().slice(PodmanHostOperations.ImagePrefix.length).trim()
    }

    /** The leading whitespace of a line, so a rewrite keeps the Quadlet's original `Image=` indentation. */
    private static Indent(line: string): string
    {
        return line.slice(0, line.length - line.trimStart().length)
    }

    /** The bare `sha256:<64 hex>` digest of an image reference (`repository@sha256:…` or an already-bare digest). */
    private static DigestOf(reference: string): string
    {
        const C = PodmanHostOperations
        const withRepository = C.RefWithDigest.exec(reference)
        if (withRepository !== null)
        {
            return withRepository[2]!
        }
        if (C.BareDigest.test(reference))
        {
            return reference
        }
        throw new Error(C.NotPinnedMessage + reference)
    }

    /** The repository of a digest-pinned image reference (`repository@sha256:…`); throws when the reference names none. */
    private static RepositoryOf(reference: string): string
    {
        const C = PodmanHostOperations
        const withRepository = C.RefWithDigest.exec(reference)
        if (withRepository === null)
        {
            throw new Error(C.NoRepositoryMessage + reference)
        }
        return withRepository[1]!
    }

    private static async Healthy(url: string): Promise<boolean>
    {
        try
        {
            const response = await fetch(url)
            return response.status >= PodmanHostOperations.HealthOkFloor && response.status < PodmanHostOperations.HealthOkCeil
        }
        catch
        {
            return false
        }
    }

    private static Sleep(ms: number): Promise<void>
    {
        return new Promise(resolve => setTimeout(resolve, ms))
    }

    private static Stamp(): string
    {
        return new Date().toISOString().replace(/[:.]/g, PodmanHostOperations.ColonReplacement)
    }
}
