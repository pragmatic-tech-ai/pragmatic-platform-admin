import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ControlPlaneIntentStatus } from '../../control-plane/control-plane-upgrade-intent.js'
import { ControlPlaneRoll, type IRollOrder, type IRollReporter } from '../control-plane-roll.js'
import type { IHostOperations } from '../control-plane-host-operations.js'

/** Which host step a scripted roll should make fail, to drive each failure branch. */
enum FailAt
{
    None = 'none',
    Dump = 'dump',
    Snapshot = 'snapshot',
    Swap = 'swap',
    Apply = 'apply',
}

/**
 * A scriptable host: records the steps the engine drives, answers the health gate from a queue of outcomes (one per
 * `AwaitHealthy` call), and throws at a chosen step. It stands for the real podman/systemctl host without a host.
 */
class FakeHost implements IHostOperations
{
    public readonly Steps: string[] = []
    public readonly Reaped: string[][] = []
    public FailReap = false
    private healthReplies: boolean[]

    public constructor(private readonly running: string, private readonly fail: FailAt = FailAt.None, health: readonly boolean[] = [true], private readonly freeBytes = 10 * 1024 * 1024 * 1024)
    {
        this.healthReplies = [...health]
    }

    public RunningDigest(): Promise<string>
    {
        return Promise.resolve(this.running)
    }

    public Dump(component: string, version: string): Promise<void>
    {
        return this.Step('dump:' + component + ':' + version, this.fail === FailAt.Dump)
    }

    public Snapshot(component: string): Promise<void>
    {
        return this.Step('snapshot:' + component, this.fail === FailAt.Snapshot)
    }

    public Swap(component: string, targetDigest: string): Promise<void>
    {
        return this.Step('swap:' + component + ':' + targetDigest, this.fail === FailAt.Swap)
    }

    public Apply(component: string): Promise<void>
    {
        return this.Step('apply:' + component, this.fail === FailAt.Apply)
    }

    public AwaitHealthy(component: string): Promise<boolean>
    {
        this.Steps.push('health:' + component)
        return Promise.resolve(this.healthReplies.shift() ?? false)
    }

    public Restore(component: string): Promise<void>
    {
        return this.Step('restore:' + component, false)
    }

    public FreeBytes(): Promise<number>
    {
        return Promise.resolve(this.freeBytes)
    }

    public Reap(component: string, keep: readonly string[]): Promise<void>
    {
        this.Reaped.push([...keep])
        return this.FailReap ? Promise.reject(new Error('reap:' + component)) : Promise.resolve()
    }

    private Step(step: string, fail: boolean): Promise<void>
    {
        this.Steps.push(step)
        return fail ? Promise.reject(new Error(step)) : Promise.resolve()
    }
}

/** Records every transition the engine reports, in order, with the running digest it carried. */
class Recorder implements IRollReporter
{
    public readonly Transitions: { Status: ControlPlaneIntentStatus; RunningDigest: string; Reason: string | undefined }[] = []

    public Report(status: ControlPlaneIntentStatus, runningDigest: string, reason?: string): Promise<void>
    {
        this.Transitions.push({ Status: status, RunningDigest: runningDigest, Reason: reason })
        return Promise.resolve()
    }

    public Statuses(): ControlPlaneIntentStatus[]
    {
        return this.Transitions.map(t => t.Status)
    }

    /** The reason carried by the last (terminal) transition, or undefined when the terminal carried none. */
    public LastReason(): string | undefined
    {
        return this.Transitions.at(-1)?.Reason
    }
}

class Fixture
{
    public static readonly Component = 'platform-admin'
    public static readonly From = 'sha256:' + '1'.repeat(64)
    public static readonly Target = 'sha256:' + '2'.repeat(64)
    public static readonly Version = '0.1.43'

    public static Order(overrides: Partial<IRollOrder> = {}): IRollOrder
    {
        return { Component: Fixture.Component, TargetDigest: Fixture.Target, TargetVersion: Fixture.Version, DumpBeforeRoll: true, ...overrides }
    }
}

describe('ControlPlaneRoll', () =>
{
    it('dumps, snapshots, swaps, restarts and lands healthy on the target image', async () =>
    {
        const host = new FakeHost(Fixture.From)
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order())
        assert.equal(outcome, ControlPlaneIntentStatus.Done)
        assert.deepEqual(host.Steps, [
            'dump:' + Fixture.Component + ':' + Fixture.Version,
            'snapshot:' + Fixture.Component,
            'swap:' + Fixture.Component + ':' + Fixture.Target,
            'apply:' + Fixture.Component,
            'health:' + Fixture.Component,
        ])
        assert.deepEqual(reporter.Statuses(), [
            ControlPlaneIntentStatus.Dumping,
            ControlPlaneIntentStatus.Swapping,
            ControlPlaneIntentStatus.Restarting,
            ControlPlaneIntentStatus.Healthy,
            ControlPlaneIntentStatus.Done,
        ])
        // Every transition carries the pre-roll image, so a later rollback has the recorded previous digest.
        assert.ok(reporter.Transitions.every(t => t.RunningDigest === Fixture.From))
    })

    it('skips the dump when the order does not ask for one', async () =>
    {
        const host = new FakeHost(Fixture.From)
        await new ControlPlaneRoll(host, new Recorder()).Run(Fixture.Order({ DumpBeforeRoll: false }))
        assert.ok(!host.Steps.some(step => step.startsWith('dump:')))
    })

    it('is a no-op Done when the component already runs the target image', async () =>
    {
        const host = new FakeHost(Fixture.Target)
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order())
        assert.equal(outcome, ControlPlaneIntentStatus.Done)
        assert.deepEqual(host.Steps, [])
        assert.deepEqual(reporter.Statuses(), [ControlPlaneIntentStatus.Done])
    })

    it('abandons the roll with no change when the pre-roll dump fails', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.Dump)
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order())
        assert.equal(outcome, ControlPlaneIntentStatus.Failed)
        // It failed before any snapshot or swap, so the image is untouched.
        assert.deepEqual(host.Steps, ['dump:' + Fixture.Component + ':' + Fixture.Version])
        assert.deepEqual(reporter.Statuses(), [ControlPlaneIntentStatus.Dumping, ControlPlaneIntentStatus.Failed])
    })

    it('abandons with no change when the snapshot fails (no .bak to roll back to)', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.Snapshot)
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order({ DumpBeforeRoll: false }))
        assert.equal(outcome, ControlPlaneIntentStatus.Failed)
        assert.deepEqual(host.Steps, ['snapshot:' + Fixture.Component])
        assert.ok(!host.Steps.some(step => step.startsWith('restore:')))
    })

    it('rolls back to the snapshot and reports rolled-back when the component does not come healthy', async () =>
    {
        // The post-swap gate fails; the restored image's gate passes.
        const host = new FakeHost(Fixture.From, FailAt.None, [false, true])
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order())
        assert.equal(outcome, ControlPlaneIntentStatus.RolledBack)
        assert.deepEqual(host.Steps, [
            'dump:' + Fixture.Component + ':' + Fixture.Version,
            'snapshot:' + Fixture.Component,
            'swap:' + Fixture.Component + ':' + Fixture.Target,
            'apply:' + Fixture.Component,
            'health:' + Fixture.Component,
            'restore:' + Fixture.Component,
            'health:' + Fixture.Component,
        ])
        assert.deepEqual(reporter.Statuses().at(-1), ControlPlaneIntentStatus.RolledBack)
    })

    it('rolls back on a failed restart, not only a failed health gate', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.Apply, [true])
        const outcome = await new ControlPlaneRoll(host, new Recorder()).Run(Fixture.Order({ DumpBeforeRoll: false }))
        assert.equal(outcome, ControlPlaneIntentStatus.RolledBack)
        assert.ok(host.Steps.includes('restore:' + Fixture.Component))
    })

    it('reports failed when even the rollback does not come healthy', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.None, [false, false])
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order({ DumpBeforeRoll: false }))
        assert.equal(outcome, ControlPlaneIntentStatus.Failed)
        assert.deepEqual(reporter.Statuses().at(-1), ControlPlaneIntentStatus.Failed)
    })

    it('refuses before any dump or swap when free disk is below the pull floor', async () =>
    {
        // 100 MiB is far below the ~1.5 GiB a pull needs to unpack: fail clean, leaving the component wholly untouched.
        const host = new FakeHost(Fixture.From, FailAt.None, [true], 100 * 1024 * 1024)
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order())
        assert.equal(outcome, ControlPlaneIntentStatus.Failed)
        assert.deepEqual(host.Steps, [])
        assert.deepEqual(reporter.Statuses(), [ControlPlaneIntentStatus.Failed])
        assert.deepEqual(host.Reaped, [])
    })

    it('proceeds when free disk meets an explicit floor', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.None, [true], 500)
        const outcome = await new ControlPlaneRoll(host, new Recorder(), 400).Run(Fixture.Order({ DumpBeforeRoll: false }))
        assert.equal(outcome, ControlPlaneIntentStatus.Done)
    })

    it('reaps the superseded images after a successful roll, keeping the target and the previous digest', async () =>
    {
        const host = new FakeHost(Fixture.From)
        await new ControlPlaneRoll(host, new Recorder()).Run(Fixture.Order())
        assert.deepEqual(host.Reaped, [[Fixture.Target, Fixture.From]])
    })

    it('does not reap the no-op Done (the component already runs the target)', async () =>
    {
        const host = new FakeHost(Fixture.Target)
        await new ControlPlaneRoll(host, new Recorder()).Run(Fixture.Order())
        assert.deepEqual(host.Reaped, [])
    })

    it('does not reap when the roll fails its health gate and rolls back', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.None, [false, true])
        await new ControlPlaneRoll(host, new Recorder()).Run(Fixture.Order())
        assert.deepEqual(host.Reaped, [])
    })

    it('keeps the roll Done even when the post-roll reap throws (best-effort housekeeping)', async () =>
    {
        const host = new FakeHost(Fixture.From)
        host.FailReap = true
        const outcome = await new ControlPlaneRoll(host, new Recorder()).Run(Fixture.Order())
        assert.equal(outcome, ControlPlaneIntentStatus.Done)
    })
})

describe('ControlPlaneRoll failure reasons', () =>
{
    it('records the insufficient-disk reason when free space is below the pull floor', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.None, [true], 100 * 1024 * 1024)
        const reporter = new Recorder()
        await new ControlPlaneRoll(host, reporter).Run(Fixture.Order())
        assert.equal(reporter.LastReason(), 'insufficient free disk to pull the target image')
    })

    it('names the failing step and host error when the pre-roll dump fails', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.Dump)
        const reporter = new Recorder()
        await new ControlPlaneRoll(host, reporter).Run(Fixture.Order())
        const reason = reporter.LastReason() ?? ''
        assert.ok(reason.startsWith('pre-roll dump failed: '), reason)
        assert.ok(reason.includes('dump:' + Fixture.Component), reason)
    })

    it('names the failing step and host error when the snapshot fails (no rollback)', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.Snapshot)
        const reporter = new Recorder()
        await new ControlPlaneRoll(host, reporter).Run(Fixture.Order({ DumpBeforeRoll: false }))
        const reason = reporter.LastReason() ?? ''
        assert.ok(reason.startsWith('quadlet snapshot failed: '), reason)
    })

    it('records the swap error as the rollback reason when a step throws and the snapshot restores healthy', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.Swap, [true])
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order({ DumpBeforeRoll: false }))
        assert.equal(outcome, ControlPlaneIntentStatus.RolledBack)
        const reason = reporter.LastReason() ?? ''
        assert.ok(reason.startsWith('image swap or restart failed: '), reason)
        assert.ok(reason.includes('swap:' + Fixture.Component), reason)
    })

    it('records the health-gate reason when the target never comes healthy and rolls back', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.None, [false, true])
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order({ DumpBeforeRoll: false }))
        assert.equal(outcome, ControlPlaneIntentStatus.RolledBack)
        assert.equal(reporter.LastReason(), 'the target image did not pass its health gate')
    })

    it('records the rollback-unhealthy reason when the restored image never comes healthy', async () =>
    {
        const host = new FakeHost(Fixture.From, FailAt.None, [false, false])
        const reporter = new Recorder()
        const outcome = await new ControlPlaneRoll(host, reporter).Run(Fixture.Order({ DumpBeforeRoll: false }))
        assert.equal(outcome, ControlPlaneIntentStatus.Failed)
        assert.equal(reporter.LastReason(), 'the restored image did not pass its health gate after rollback')
    })

    it('carries no reason on a clean roll to Done', async () =>
    {
        const host = new FakeHost(Fixture.From)
        const reporter = new Recorder()
        await new ControlPlaneRoll(host, reporter).Run(Fixture.Order())
        assert.ok(reporter.Transitions.every(t => t.Reason === undefined))
    })
})
