import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ControlPlaneHostHealthWire } from '../../control-plane/control-plane-executor-link.js'
import type { IUpgradeChannel, PendingControlPlaneOrder } from '../control-plane-executor.js'
import type { IHostCommands } from '../control-plane-host-operations.js'
import { DockerHostOperations, type DockerHostTarget } from '../docker-host-operations.js'

/** The wire values the tests share. */
class Wire
{
    public static readonly Component = 'host-agent'
    public static readonly Container = 'pragmatic-host-agent'
    public static readonly Repository = 'ghcr.io/pragmatic-tech-ai/pragmatic-host-agent'
    public static readonly FromDigest = 'sha256:' + '1'.repeat(64)
    public static readonly TargetDigest = 'sha256:' + '2'.repeat(64)
    public static readonly OldDigest = 'sha256:' + '3'.repeat(64)
    public static readonly FromRef = Wire.Repository + '@' + Wire.FromDigest
    public static readonly TargetRef = Wire.Repository + '@' + Wire.TargetDigest
    public static readonly Start = Date.parse('2026-12-23T12:00:00.000Z')
}

/** Records every command and answers the two reads the operations make. */
class FakeCommands implements IHostCommands
{
    public readonly Calls: string[][] = []
    public Listing = ''
    public Running = Wire.FromRef

    public Run(command: string, args: readonly string[]): Promise<void>
    {
        this.Calls.push([command, ...args])
        return Promise.resolve()
    }

    public Output(command: string, args: readonly string[]): Promise<string>
    {
        this.Calls.push([command, ...args])
        if (command === 'stat')
        {
            return Promise.resolve('1001\n')
        }
        return Promise.resolve(args[0] === 'images' ? this.Listing : this.Running + '\n')
    }

    public Capture(): Promise<void>
    {
        return Promise.reject(new Error('not used'))
    }
}

/** A channel whose host-health reads are scripted: each read takes the next answer, the last one repeating. */
class FakeChannel implements IUpgradeChannel
{
    public readonly Machines: string[] = []
    public Answers: (ControlPlaneHostHealthWire | Error)[] = []

    public HostHealth(machine: string): Promise<ControlPlaneHostHealthWire>
    {
        this.Machines.push(machine)
        const answer = this.Answers.length > 1 ? this.Answers.shift()! : this.Answers[0]!
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
    }

    public PullPending(): Promise<readonly PendingControlPlaneOrder[]>
    {
        return Promise.resolve([])
    }

    public Report(): Promise<void>
    {
        return Promise.resolve()
    }
}

/** A temp state directory, the target over it, and operations on a fake clock that only sleeping advances. */
class Bench
{
    public readonly Commands = new FakeCommands()
    public readonly Channel = new FakeChannel()
    public readonly Operations: DockerHostOperations
    private now = Wire.Start

    private constructor(public readonly Dir: string, public readonly Target: DockerHostTarget)
    {
        this.Operations = new DockerHostOperations(Target, this.Channel, this.Commands, {
            HealthPollMs: 5_000,
            HealthTimeoutMs: 20_000,
            Now: () => new Date(this.now),
            Sleep: ms => { this.now += ms; return Promise.resolve() },
        })
    }

    public static async Open(): Promise<Bench>
    {
        const dir = await mkdtemp(join(tmpdir(), 'cp-docker-ops-'))
        return new Bench(dir, {
            ContainerName: Wire.Container,
            Repository: Wire.Repository,
            StateDir: dir,
            ConfigDir: '/etc/pragmatic-host-agent',
            MachineName: 'hive-laptop',
            MarkerPath: join(dir, 'previous-image'),
            Env: new Map([['PRAGMATIC_HOST_STATE_DIR', dir], ['PRAGMATIC_HOST_HIVE_SLOTS', '3']]),
        })
    }

    public RunVector(reference: string): string[]
    {
        return ['docker', 'run', '-d', '--name', Wire.Container, '--restart', 'unless-stopped', '--network', 'host',
            '-v', '/var/run/docker.sock:/var/run/docker.sock', '--group-add', '1001',
            '-v', this.Dir + ':' + this.Dir, '-v', '/etc/pragmatic-host-agent:/etc/pragmatic-host-agent:ro',
            '-e', 'PRAGMATIC_HOST_STATE_DIR=' + this.Dir, '-e', 'PRAGMATIC_HOST_HIVE_SLOTS=3',
            reference]
    }

    public Dispose(): Promise<void>
    {
        return rm(this.Dir, { recursive: true, force: true })
    }

    public static Health(fresh: boolean, offsetMs: number | null): ControlPlaneHostHealthWire
    {
        return { fresh, lastReportAt: offsetMs === null ? null : new Date(Wire.Start + offsetMs).toISOString(), agentVersion: '0.1.0' }
    }
}

describe('DockerHostOperations', () =>
{
    it('reads the bare digest out of the reference the container runs', async () =>
    {
        const bench = await Bench.Open()
        try
        {
            assert.equal(await bench.Operations.RunningDigest(Wire.Component), Wire.FromDigest)
            assert.deepEqual(bench.Commands.Calls, [['docker', 'inspect', '--format', '{{.Config.Image}}', Wire.Container]])
            bench.Commands.Running = Wire.Repository + ':0.1.0'
            await assert.rejects(bench.Operations.RunningDigest(Wire.Component), /not pinned by a sha256 digest/)
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('has no database to dump', async () =>
    {
        const bench = await Bench.Open()
        try
        {
            await assert.rejects(bench.Operations.Dump(Wire.Component, '0.1.0'), /no database configured to dump/)
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('pulls repository@target on swap, then recreates the container on it with the socket group read at run time', async () =>
    {
        const bench = await Bench.Open()
        try
        {
            await bench.Operations.Swap(Wire.Component, Wire.TargetDigest)
            assert.deepEqual(bench.Commands.Calls, [['docker', 'pull', Wire.TargetRef]])
            await bench.Operations.Apply(Wire.Component)
            assert.deepEqual(bench.Commands.Calls.slice(1), [
                ['stat', '-c', '%g', '/var/run/docker.sock'],
                ['docker', 'rm', '-f', Wire.Container],
                bench.RunVector(Wire.TargetRef),
            ])
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('restores the reference the snapshot recorded in the marker', async () =>
    {
        const bench = await Bench.Open()
        try
        {
            await bench.Operations.Snapshot(Wire.Component)
            assert.equal(await readFile(bench.Target.MarkerPath, 'utf8'), Wire.FromRef)
            await bench.Operations.Restore(Wire.Component)
            assert.deepEqual(bench.Commands.Calls.at(-1), bench.RunVector(Wire.FromRef))
            await writeFile(bench.Target.MarkerPath, '')
            await assert.rejects(bench.Operations.Restore(Wire.Component), /no digest-pinned reference/)
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('passes the gate only on a fresh report strictly newer than the pre-restart baseline', async () =>
    {
        const bench = await Bench.Open()
        try
        {
            // Apply reads the baseline (the old container's final report, here Start+0) after the rm; the gate must then
            // wait for a report NEWER than it. A failed read and a fresh-but-not-newer report both keep it polling.
            bench.Channel.Answers = [Bench.Health(true, 0), new Error('unreachable'), Bench.Health(true, -1_000), Bench.Health(true, 3_000)]
            await bench.Operations.Swap(Wire.Component, Wire.TargetDigest)
            await bench.Operations.Apply(Wire.Component)
            assert.equal(await bench.Operations.AwaitHealthy(Wire.Component), true)
            // One baseline read during Apply, then three gate polls (unreachable, not-newer, newer).
            assert.deepEqual(bench.Channel.Machines, ['hive-laptop', 'hive-laptop', 'hive-laptop', 'hive-laptop'])
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('times out when no report advances past the baseline', async () =>
    {
        const bench = await Bench.Open()
        try
        {
            // Baseline Start+0, then every gate read is fresh but exactly at the baseline (never newer): the gate times out.
            bench.Channel.Answers = [Bench.Health(true, 0)]
            await bench.Operations.Swap(Wire.Component, Wire.TargetDigest)
            await bench.Operations.Apply(Wire.Component)
            assert.equal(await bench.Operations.AwaitHealthy(Wire.Component), false)
            // One baseline read during Apply, then four gate polls at 0/5k/10k/15k ms before the 20s timeout.
            assert.equal(bench.Channel.Machines.length, 5)
        }
        finally
        {
            await bench.Dispose()
        }
    })

    it('reaps the repository images that are not kept', async () =>
    {
        const bench = await Bench.Open()
        try
        {
            bench.Commands.Listing = [Wire.FromDigest, Wire.TargetDigest, Wire.OldDigest, '<none>'].join('\n') + '\n'
            await bench.Operations.Reap(Wire.Component, [Wire.TargetDigest, Wire.FromDigest])
            assert.deepEqual(bench.Commands.Calls, [
                ['docker', 'images', '--format', '{{.Digest}}', Wire.Repository],
                ['docker', 'image', 'rm', Wire.Repository + '@' + Wire.OldDigest],
            ])
        }
        finally
        {
            await bench.Dispose()
        }
    })
})
