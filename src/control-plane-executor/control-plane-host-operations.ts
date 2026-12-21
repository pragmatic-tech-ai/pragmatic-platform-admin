import { execFile } from 'node:child_process'
import { copyFile, readFile, writeFile } from 'node:fs/promises'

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
    /** The index digest (`sha256:…`) the component's Quadlet is pinned to now — the image it is running before the roll. */
    RunningDigest(component: string): Promise<string>
    /** Takes a pre-roll state dump of the component (so a bad roll can be undone out of band); throws if it fails. */
    Dump(component: string, version: string): Promise<void>
    /** Snapshots the live Quadlet to its `.bak` so the roll (or a later manual rollback) can be undone to it. */
    Snapshot(component: string): Promise<void>
    /** Pulls `targetDigest` and rewrites only the Quadlet `Image=` line to it; throws before any change if the pull fails. */
    Swap(component: string, targetDigest: string): Promise<void>
    /** Reloads the user manager and restarts the component so it runs the swapped image. */
    Apply(component: string): Promise<void>
    /** Polls the component's health until it passes within a bounded timeout; resolves true when healthy, false on timeout. */
    AwaitHealthy(component: string): Promise<boolean>
    /** Restores the `.bak` Quadlet `Image=` and restarts the component — the rollback the engine runs on a failed gate. */
    Restore(component: string): Promise<void>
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
 * Performs the host steps of a control-plane roll as the service user, over rootless Podman Quadlets and the user
 * systemd manager, exactly as the manual runbook (`frontdoor.md` §2c) does by hand: `podman exec … pg_dump -Fc` for the
 * pre-roll dump, a `.bak` copy of the Quadlet for rollback, `podman pull` of the pinned digest and an `Image=` rewrite
 * for the swap, `systemctl --user daemon-reload` + `restart` to apply, a health poll of the component's localhost
 * endpoint for the gate, and the `.bak` restore for rollback. It pins to the signed `targetDigest` and never to a tag,
 * so the running image is exactly the order's; it needs no registry read credential because `podman pull` of the pinned
 * digest both fetches and proves the image, and the order's digest is already the platform-signed, action-validated
 * artifact. It touches only the files and units of the components it is configured for.
 */
export class PodmanHostOperations implements IHostOperations
{
    private static readonly Podman = 'podman'
    private static readonly Systemctl = 'systemctl'
    private static readonly SystemctlUser = '--user'
    private static readonly DaemonReload = 'daemon-reload'
    private static readonly Restart = 'restart'
    private static readonly Pull = 'pull'
    private static readonly Exec = 'exec'
    private static readonly PgDump = 'pg_dump'
    private static readonly PgDumpCustomFormat = '-Fc'
    private static readonly PgDumpFile = '-f'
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
    private static readonly MissingImageMessage = 'the Quadlet has no Image= line: '
    private static readonly UnknownComponentMessage = 'no host target configured for control-plane component '
    private static readonly HealthPollMs = 2_000
    private static readonly HealthTimeoutMs = 120_000
    private static readonly HealthOkFloor = 200
    private static readonly HealthOkCeil = 300

    public constructor(private readonly targets: ReadonlyMap<string, ControlPlaneHostTarget>)
    {
    }

    /** Runs a host command, resolving when it exits 0 and rejecting with its error otherwise. */
    private run(command: string, args: readonly string[]): Promise<void>
    {
        return new Promise((resolve, reject) =>
        {
            execFile(command, [...args], error => error === null ? resolve() : reject(error))
        })
    }

    public async RunningDigest(component: string): Promise<string>
    {
        const C = PodmanHostOperations
        const quadlet = await readFile(this.Target(component).QuadletPath, C.Utf8)
        const line = quadlet.split(C.LineBreak).find(each => each.trimStart().startsWith(C.ImagePrefix))
        if (line === undefined)
        {
            throw new Error(C.MissingImageMessage + component)
        }
        return line.trimStart().slice(C.ImagePrefix.length).trim()
    }

    public async Dump(component: string, version: string): Promise<void>
    {
        const C = PodmanHostOperations
        const target = this.Target(component)
        const file = target.DumpDirectory + C.PathSeparator + C.DumpPrefix + component + C.DumpMiddle + version + C.ColonReplacement + C.Stamp() + C.DumpSuffix
        await this.run(C.Podman, [C.Exec, target.PostgresContainer, C.PgDump, C.PgDumpCustomFormat, C.PgDumpDatabaseFlag, target.Database, C.PgDumpFile, file])
    }

    public async Snapshot(component: string): Promise<void>
    {
        const path = this.Target(component).QuadletPath
        await copyFile(path, path + PodmanHostOperations.BakSuffix)
    }

    public async Swap(component: string, targetDigest: string): Promise<void>
    {
        const C = PodmanHostOperations
        await this.run(C.Podman, [C.Pull, targetDigest])
        await this.Rewrite(component, targetDigest)
    }

    public async Apply(component: string): Promise<void>
    {
        const C = PodmanHostOperations
        await this.run(C.Systemctl, [C.SystemctlUser, C.DaemonReload])
        await this.run(C.Systemctl, [C.SystemctlUser, C.Restart, this.Target(component).Unit])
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

    private async Rewrite(component: string, targetDigest: string): Promise<void>
    {
        const C = PodmanHostOperations
        const path = this.Target(component).QuadletPath
        const quadlet = await readFile(path, C.Utf8)
        const lines = quadlet.split(C.LineBreak)
        const index = lines.findIndex(each => each.trimStart().startsWith(C.ImagePrefix))
        if (index === -1)
        {
            throw new Error(C.MissingImageMessage + component)
        }
        const indent = lines[index]!.slice(0, lines[index]!.length - lines[index]!.trimStart().length)
        lines[index] = indent + C.ImagePrefix + targetDigest
        await writeFile(path, lines.join(C.LineBreak), C.Utf8)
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
