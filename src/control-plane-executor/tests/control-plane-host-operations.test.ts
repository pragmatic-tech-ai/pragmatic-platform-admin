import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ControlPlaneIntentStatus } from '../../control-plane/control-plane-upgrade-intent.js'
import { ControlPlaneRoll, type IRollOrder, type IRollReporter } from '../control-plane-roll.js'
import { PodmanHostOperations, type ControlPlaneHostTarget, type IHostCommands } from '../control-plane-host-operations.js'

/** The real frontdoor wire formats: the Quadlet `Image=` line pins `repository@sha256:…`, the order carries a bare digest. */
class Wire
{
    public static readonly Component = 'platform-admin'
    public static readonly Repository = 'ghcr.io/pragmatic-tech-ai/pragmatic-platform-admin'
    public static readonly FromDigest = 'sha256:' + '4761ac91e1768fe6ee6d39a0850415df670fb2d5912e2b041bea7900f8f1db73'
    public static readonly TargetDigest = 'sha256:' + '2'.repeat(64)
    public static readonly FromRef = Wire.Repository + '@' + Wire.FromDigest
    public static readonly TargetRef = Wire.Repository + '@' + Wire.TargetDigest
    public static readonly Version = '0.1.46'
    public static readonly Unit = 'platform-admin'
    public static readonly PostgresContainer = 'platform-admin-postgres'
    public static readonly Database = 'platform_admin'

    /** A real platform-admin Quadlet body, with the `Image=` line indented inside its `[Container]` section. */
    public static Quadlet(imageRef: string): string
    {
        return ['[Unit]', 'Description=Pragmatic platform admin console', '', '[Container]', 'Image=' + imageRef, 'ContainerName=platform-admin', 'Pod=platform-admin.pod', ''].join('\n')
    }
}

/** Records the host commands the operations shell out to, and writes a stub dump file so `Capture` resolves without pg_dump. */
class RecordingCommands implements IHostCommands
{
    public readonly Runs: { Command: string; Args: string[] }[] = []
    public readonly Captures: { Command: string; Args: string[]; File: string }[] = []
    public readonly Outputs: { Command: string; Args: string[] }[] = []

    public constructor(private readonly dumpBytes: string = 'PGDMP', private readonly listing: string = '', private readonly failRmi: ReadonlySet<string> = new Set())
    {
    }

    public Run(command: string, args: readonly string[]): Promise<void>
    {
        this.Runs.push({ Command: command, Args: [...args] })
        if (args[0] === 'rmi' && this.failRmi.has(args[1] ?? ''))
        {
            return Promise.reject(new Error('image is in use: ' + args[1]))
        }
        return Promise.resolve()
    }

    public Output(command: string, args: readonly string[]): Promise<string>
    {
        this.Outputs.push({ Command: command, Args: [...args] })
        return Promise.resolve(this.listing)
    }

    public RmiArgs(): string[]
    {
        return this.Runs.filter(run => run.Args[0] === 'rmi').map(run => run.Args[1] ?? '')
    }

    public async Capture(command: string, args: readonly string[], file: string): Promise<void>
    {
        this.Captures.push({ Command: command, Args: [...args], File: file })
        await writeFile(file, this.dumpBytes)
    }

    public PullArgs(): string[] | undefined
    {
        return this.Runs.find(run => run.Args[0] === 'pull')?.Args
    }
}

/** Records every transition a roll reports, with the digest it carried. */
class Recorder implements IRollReporter
{
    public readonly Transitions: { Status: ControlPlaneIntentStatus; RunningDigest: string }[] = []

    public Report(status: ControlPlaneIntentStatus, runningDigest: string): Promise<void>
    {
        this.Transitions.push({ Status: status, RunningDigest: runningDigest })
        return Promise.resolve()
    }
}

/** Host operations that skip the real health fetch, so a full roll can be driven without a live component. */
class FastHealthOperations extends PodmanHostOperations
{
    public override AwaitHealthy(): Promise<boolean>
    {
        return Promise.resolve(true)
    }
}

/** A temp Quadlet file, its host target map, and the pieces to drive operations against it; disposed by `Dispose`. */
class Bench
{
    private constructor(public readonly dir: string, public readonly quadletPath: string, public readonly target: ControlPlaneHostTarget, public readonly commands: RecordingCommands)
    {
    }

    public static async Open(imageRef: string, commands: RecordingCommands = new RecordingCommands()): Promise<Bench>
    {
        const dir = await mkdtemp(join(tmpdir(), 'cp-host-ops-'))
        const quadletPath = join(dir, 'platform-admin.container')
        await writeFile(quadletPath, Wire.Quadlet(imageRef))
        const target: ControlPlaneHostTarget = {
            QuadletPath: quadletPath,
            Unit: Wire.Unit,
            PostgresContainer: Wire.PostgresContainer,
            Database: Wire.Database,
            DumpDirectory: dir,
            HealthUrl: 'http://127.0.0.1:7000/healthz',
        }
        return new Bench(dir, quadletPath, target, commands)
    }

    public Targets(): ReadonlyMap<string, ControlPlaneHostTarget>
    {
        return new Map([[Wire.Component, this.target]])
    }

    public Operations(): PodmanHostOperations
    {
        return new PodmanHostOperations(this.Targets(), this.commands)
    }

    public FastHealthOperations(): PodmanHostOperations
    {
        return new FastHealthOperations(this.Targets(), this.commands)
    }

    public ImageLine(quadlet: string): string
    {
        return quadlet.split('\n').find(line => line.trimStart().startsWith('Image='))!
    }

    public Dispose(): Promise<void>
    {
        return rm(this.dir, { recursive: true, force: true })
    }
}

describe('PodmanHostOperations.RunningDigest', () =>
{
    it('returns the bare sha256 digest from a repository@digest Image line, keeping its indentation', async () =>
    {
        const bench = await Bench.Open(Wire.FromRef)
        try
        {
            assert.equal(await bench.Operations().RunningDigest(Wire.Component), Wire.FromDigest)
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('accepts an Image line that is already a bare digest', async () =>
    {
        const bench = await Bench.Open(Wire.FromDigest)
        try
        {
            assert.equal(await bench.Operations().RunningDigest(Wire.Component), Wire.FromDigest)
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('throws when the Image is pinned by tag, not by digest', async () =>
    {
        const bench = await Bench.Open(Wire.Repository + ':0.1.45')
        try
        {
            await assert.rejects(bench.Operations().RunningDigest(Wire.Component), /not pinned by a sha256 digest/)
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('throws when the Quadlet has no Image= line', async () =>
    {
        const bench = await Bench.Open(Wire.FromRef)
        try
        {
            await writeFile(bench.quadletPath, '[Container]\nPod=platform-admin.pod\n')
            await assert.rejects(bench.Operations().RunningDigest(Wire.Component), /no Image= line/)
        }
        finally
        {
            await bench.Dispose()
        }
    })
})

describe('PodmanHostOperations.Swap', () =>
{
    it('pulls repository@targetDigest and rewrites Image= to it, preserving indentation', async () =>
    {
        const bench = await Bench.Open(Wire.FromRef)
        try
        {
            await bench.Operations().Swap(Wire.Component, Wire.TargetDigest)
            // The pull resolves because the bare target digest is reconstructed under the running image's repository.
            assert.deepEqual(bench.commands.PullArgs(), ['pull', Wire.TargetRef])
            const quadlet = await readFile(bench.quadletPath, 'utf8')
            assert.equal(bench.ImageLine(quadlet), 'Image=' + Wire.TargetRef)
            // The rewritten line is still readable as the bare target digest, so a re-roll to the same target is a no-op.
            assert.equal(await bench.Operations().RunningDigest(Wire.Component), Wire.TargetDigest)
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('throws without pulling or writing when the running Image names no repository', async () =>
    {
        const bench = await Bench.Open(Wire.FromDigest)
        try
        {
            await assert.rejects(bench.Operations().Swap(Wire.Component, Wire.TargetDigest), /names no repository/)
            assert.equal(bench.commands.PullArgs(), undefined)
            const quadlet = await readFile(bench.quadletPath, 'utf8')
            assert.equal(bench.ImageLine(quadlet), 'Image=' + Wire.FromDigest)
        }
        finally
        {
            await bench.Dispose()
        }
    })
})

describe('PodmanHostOperations.Dump', () =>
{
    it('streams pg_dump -Fc stdout to a host dump file and never writes inside the container with -f', async () =>
    {
        const bench = await Bench.Open(Wire.FromRef)
        try
        {
            await bench.Operations().Dump(Wire.Component, Wire.Version)
            assert.equal(bench.commands.Captures.length, 1)
            const capture = bench.commands.Captures[0]!
            assert.equal(capture.Command, 'podman')
            assert.deepEqual(capture.Args, ['exec', Wire.PostgresContainer, 'pg_dump', '-Fc', '-d', Wire.Database])
            // No -f: the dump is a host file the executor captures, not a path written inside the read-only container.
            assert.ok(!capture.Args.includes('-f'))
            // The dump file lands under the host dump directory, named by component, version and a timestamp.
            assert.ok(capture.File.startsWith(bench.dir))
            assert.ok(capture.File.includes('control-plane-' + Wire.Component + '-pre-' + Wire.Version))
            assert.ok(capture.File.endsWith('.dump'))
            assert.equal(await readFile(capture.File, 'utf8'), 'PGDMP')
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('fails with a clear reason, and runs no pg_dump, when the component has no database configured', async () =>
    {
        const bench = await Bench.Open(Wire.FromRef)
        try
        {
            // A dump was requested for a component whose target carries no Postgres container / database (a stateless
            // component forced to dump): fail closed with a clear reason instead of shelling out `podman exec "" pg_dump`.
            const dumpless: ControlPlaneHostTarget = { ...bench.target, PostgresContainer: '', Database: '' }
            const operations = new PodmanHostOperations(new Map([[Wire.Component, dumpless]]), bench.commands)
            await assert.rejects(operations.Dump(Wire.Component, Wire.Version), /no database configured to dump/)
            assert.equal(bench.commands.Captures.length, 0)
        }
        finally
        {
            await bench.Dispose()
        }
    })
})

describe('PodmanHostOperations.Snapshot and Restore', () =>
{
    it('snapshots the Quadlet to .bak and restores it, then restarts through the user manager', async () =>
    {
        const bench = await Bench.Open(Wire.FromRef)
        try
        {
            const operations = bench.Operations()
            await operations.Snapshot(Wire.Component)
            // Mutate the live Quadlet, then restore the snapshot over it.
            await writeFile(bench.quadletPath, Wire.Quadlet(Wire.TargetRef))
            await operations.Restore(Wire.Component)
            const restored = await readFile(bench.quadletPath, 'utf8')
            assert.equal(bench.ImageLine(restored), 'Image=' + Wire.FromRef)
            assert.deepEqual(bench.commands.Runs, [
                { Command: 'systemctl', Args: ['--user', 'daemon-reload'] },
                { Command: 'systemctl', Args: ['--user', 'restart', Wire.Unit] },
            ])
        }
        finally
        {
            await bench.Dispose()
        }
    })
})

describe('ControlPlaneRoll over real PodmanHostOperations', () =>
{
    const order = (overrides: Partial<IRollOrder> = {}): IRollOrder =>
        ({ Component: Wire.Component, TargetDigest: Wire.TargetDigest, TargetVersion: Wire.Version, DumpBeforeRoll: false, ...overrides })

    it('is a no-op Done, reporting the bare running digest, when the Quadlet already pins the target', async () =>
    {
        // The Quadlet pins the full target ref; the order carries the bare digest — the no-op check must still match.
        const bench = await Bench.Open(Wire.TargetRef)
        try
        {
            const reporter = new Recorder()
            const outcome = await new ControlPlaneRoll(bench.Operations(), reporter).Run(order())
            assert.equal(outcome, ControlPlaneIntentStatus.Done)
            assert.deepEqual(bench.commands.Runs, [])
            assert.deepEqual(reporter.Transitions, [{ Status: ControlPlaneIntentStatus.Done, RunningDigest: Wire.TargetDigest }])
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('dumps, swaps to repository@target, restarts and lands Done, reporting the bare pre-roll digest throughout', async () =>
    {
        const bench = await Bench.Open(Wire.FromRef)
        try
        {
            const reporter = new Recorder()
            // Floor 0: this integration test exercises the real host ops, not the free-space gate, so it must not depend on the test box's disk.
            const outcome = await new ControlPlaneRoll(bench.FastHealthOperations(), reporter, 0).Run(order({ DumpBeforeRoll: true }))
            assert.equal(outcome, ControlPlaneIntentStatus.Done)
            // Every reported digest is the bare pre-roll digest, which the admin's report validator accepts.
            assert.ok(reporter.Transitions.every(transition => transition.RunningDigest === Wire.FromDigest))
            assert.equal(reporter.Transitions.at(-1)?.Status, ControlPlaneIntentStatus.Done)
            assert.deepEqual(bench.commands.PullArgs(), ['pull', Wire.TargetRef])
            assert.equal(bench.commands.Captures.length, 1)
            const quadlet = await readFile(bench.quadletPath, 'utf8')
            assert.equal(bench.ImageLine(quadlet), 'Image=' + Wire.TargetRef)
        }
        finally
        {
            await bench.Dispose()
        }
    })
})

describe('PodmanHostOperations.Reap', () =>
{
    const Old1 = 'sha256:' + 'a'.repeat(64)
    const Old2 = 'sha256:' + 'b'.repeat(64)

    it('lists the repository images and removes only the digests not kept', async () =>
    {
        const listing = [Wire.FromDigest, Wire.TargetDigest, Old1, Old2].join('\n') + '\n'
        const bench = await Bench.Open(Wire.TargetRef, new RecordingCommands('PGDMP', listing))
        try
        {
            await bench.Operations().Reap(Wire.Component, [Wire.TargetDigest, Wire.FromDigest])
            assert.deepEqual(bench.commands.Outputs, [{ Command: 'podman', Args: ['images', '--format', '{{.Digest}}', Wire.Repository] }])
            // The kept target and previous digests survive; only the two superseded images are removed.
            assert.deepEqual(bench.commands.RmiArgs(), [Wire.Repository + '@' + Old1, Wire.Repository + '@' + Old2])
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('tolerates an image it cannot remove and still reaps the rest', async () =>
    {
        const listing = [Old1, Old2].join('\n') + '\n'
        const inUse = new Set([Wire.Repository + '@' + Old1])
        const bench = await Bench.Open(Wire.TargetRef, new RecordingCommands('PGDMP', listing, inUse))
        try
        {
            await bench.Operations().Reap(Wire.Component, [Wire.TargetDigest])
            assert.deepEqual(bench.commands.RmiArgs(), [Wire.Repository + '@' + Old1, Wire.Repository + '@' + Old2])
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('ignores blank lines in the image listing', async () =>
    {
        const bench = await Bench.Open(Wire.TargetRef, new RecordingCommands('PGDMP', '\n' + Old1 + '\n\n'))
        try
        {
            await bench.Operations().Reap(Wire.Component, [Wire.TargetDigest])
            assert.deepEqual(bench.commands.RmiArgs(), [Wire.Repository + '@' + Old1])
        }
        finally
        {
            await bench.Dispose()
        }
    })
})

describe('PodmanHostOperations.FreeBytes', () =>
{
    it('returns a positive free-byte count for the filesystem holding the component store', async () =>
    {
        const bench = await Bench.Open(Wire.FromRef)
        try
        {
            const free = await bench.Operations().FreeBytes(Wire.Component)
            assert.ok(Number.isFinite(free) && free > 0)
        }
        finally
        {
            await bench.Dispose()
        }
    })
})
