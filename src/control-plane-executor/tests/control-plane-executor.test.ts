import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { SystemProtocolClock, type IProtocolClock, type SignedEnvelopeJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { ControlPlaneIntentStatus } from '../../control-plane/control-plane-upgrade-intent.js'
import { ControlPlaneIntentSigner } from '../../control-plane/control-plane-intent-signer.js'
import { ControlPlaneOrderVerifier } from '../control-plane-order-verifier.js'
import { ControlPlaneExecutor, type IUpgradeChannel, type PendingControlPlaneOrder } from '../control-plane-executor.js'
import type { IHostOperations } from '../control-plane-host-operations.js'

const Component = 'platform-admin'
const From = 'sha256:' + '1'.repeat(64)
const Target = 'sha256:' + '2'.repeat(64)
const Version = '0.1.43'

/** A host that always rolls cleanly to a healthy target; records whether the engine touched it and how often it swapped. */
class CleanHost implements IHostOperations
{
    public Rolled = false
    public Swaps = 0

    public RunningDigest(): Promise<string>
    {
        this.Rolled = true
        return Promise.resolve(From)
    }

    public Dump(): Promise<void> { return Promise.resolve() }
    public Snapshot(): Promise<void> { return Promise.resolve() }
    public Swap(): Promise<void> { this.Swaps++; return Promise.resolve() }
    public Apply(): Promise<void> { return Promise.resolve() }
    public AwaitHealthy(): Promise<boolean> { return Promise.resolve(true) }
    public Restore(): Promise<void> { return Promise.resolve() }
    public FreeBytes(): Promise<number> { return Promise.resolve(10 * 1024 * 1024 * 1024) }
    public Reap(): Promise<void> { return Promise.resolve() }
}

const terminalStatuses: readonly ControlPlaneIntentStatus[] = [ControlPlaneIntentStatus.Done, ControlPlaneIntentStatus.RolledBack, ControlPlaneIntentStatus.Failed]

/** A channel over a fixed set of pending orders; records every report and can fail the first N report attempts. */
class FakeChannel implements IUpgradeChannel
{
    public readonly Reports: { Id: string; Status: ControlPlaneIntentStatus; RunningDigest?: string }[] = []
    private failures: number

    public constructor(private pending: readonly PendingControlPlaneOrder[], failFirstReports = 0)
    {
        this.failures = failFirstReports
    }

    public SetPending(pending: readonly PendingControlPlaneOrder[]): void
    {
        this.pending = pending
    }

    public HostHealth(): Promise<{ fresh: boolean; lastReportAt: string | null; agentVersion: string | null }>
    {
        return Promise.resolve({ fresh: false, lastReportAt: null, agentVersion: null })
    }

    public PullPending(): Promise<readonly PendingControlPlaneOrder[]>
    {
        return Promise.resolve(this.pending)
    }

    public Report(id: string, status: ControlPlaneIntentStatus, runningDigest?: string): Promise<void>
    {
        if (this.failures > 0)
        {
            this.failures--
            return Promise.reject(new Error('admin restarting'))
        }
        this.Reports.push({ Id: id, Status: status, RunningDigest: runningDigest })
        // The real admin retires an order once a terminal status lands, so a later pull no longer returns it.
        if (terminalStatuses.includes(status))
        {
            this.pending = this.pending.filter(order => order.Id !== id)
        }
        return Promise.resolve()
    }

    public Terminal(): ControlPlaneIntentStatus[]
    {
        return this.Reports.filter(r => terminalStatuses.includes(r.Status)).map(r => r.Status)
    }
}

class Signers
{
    private static readonly KeyType = 'ed25519'
    private static readonly PemFormat = 'pem'
    public static readonly HostId = 'frontdoor-host'

    public static Make(): { Signer: ControlPlaneIntentSigner; Verifier: ControlPlaneOrderVerifier; Clock: IProtocolClock }
    {
        const pair = generateKeyPairSync(Signers.KeyType, { publicKeyEncoding: { type: 'spki', format: Signers.PemFormat }, privateKeyEncoding: { type: 'pkcs8', format: Signers.PemFormat } })
        const clock = new SystemProtocolClock()
        const signer = ControlPlaneIntentSigner.FromPrivatePem(pair.privateKey, Signers.HostId, clock)
        return { Signer: signer, Verifier: new ControlPlaneOrderVerifier(signer.PublicKey, Signers.HostId, clock), Clock: clock }
    }

    public static Order(signer: ControlPlaneIntentSigner, component = Component): SignedEnvelopeJson
    {
        return signer.Sign({ Component: component, TargetDigest: Target, TargetVersion: Version, DumpBeforeRoll: true }).ToJson()
    }
}

const noSleep = (): Promise<void> => Promise.resolve()

describe('ControlPlaneExecutor', () =>
{
    it('pulls, verifies and rolls a pending order, reporting it Done', async () =>
    {
        const { Signer, Verifier } = Signers.Make()
        const channel = new FakeChannel([{ Id: 'cpu-1', Component, Envelope: Signers.Order(Signer) }])
        const host = new CleanHost()
        await new ControlPlaneExecutor({ Channel: channel, Verifier, Host: host, Components: [Component], Sleep: noSleep }).RunOnce()
        assert.ok(host.Rolled)
        assert.deepEqual(channel.Terminal(), [ControlPlaneIntentStatus.Done])
        // The pre-roll image is reported so a later rollback has the previous digest.
        assert.ok(channel.Reports.some(r => r.RunningDigest === From))
    })

    it('never rolls an order that fails verification and reports it failed', async () =>
    {
        const { Verifier } = Signers.Make()
        const foreign = Signers.Make().Signer // a different trust root: the order will not verify
        const channel = new FakeChannel([{ Id: 'cpu-2', Component, Envelope: Signers.Order(foreign) }])
        const host = new CleanHost()
        await new ControlPlaneExecutor({ Channel: channel, Verifier, Host: host, Components: [Component], Sleep: noSleep }).RunOnce()
        assert.equal(host.Rolled, false)
        assert.deepEqual(channel.Reports, [{ Id: 'cpu-2', Status: ControlPlaneIntentStatus.Failed, RunningDigest: undefined }])
    })

    it('refuses an order whose signed component does not match the record it was pulled under', async () =>
    {
        const { Signer, Verifier } = Signers.Make()
        // The signed body says platform-edge, but the record claims platform-admin.
        const channel = new FakeChannel([{ Id: 'cpu-3', Component, Envelope: Signers.Order(Signer, 'platform-edge') }])
        const host = new CleanHost()
        await new ControlPlaneExecutor({ Channel: channel, Verifier, Host: host, Components: [Component], Sleep: noSleep }).RunOnce()
        assert.equal(host.Rolled, false)
        assert.deepEqual(channel.Terminal(), [ControlPlaneIntentStatus.Failed])
    })

    it('rolls an order once and does not touch it again after the admin retires it', async () =>
    {
        const { Signer, Verifier } = Signers.Make()
        const channel = new FakeChannel([{ Id: 'cpu-4', Component, Envelope: Signers.Order(Signer) }])
        const host = new CleanHost()
        const executor = new ControlPlaneExecutor({ Channel: channel, Verifier, Host: host, Components: [Component], Sleep: noSleep })
        await executor.RunOnce() // rolls and reports Done; the admin retires the order
        await executor.RunOnce() // the order is no longer offered, so nothing happens
        assert.equal(host.Swaps, 1)
        assert.equal(channel.Terminal().length, 1)
    })

    it('retries a report through the window the executor restarts the admin in', async () =>
    {
        const { Signer, Verifier } = Signers.Make()
        // Every report fails twice then succeeds — the self-upgrade restart window.
        const channel = new FakeChannel([{ Id: 'cpu-5', Component, Envelope: Signers.Order(Signer) }], 2)
        await new ControlPlaneExecutor({ Channel: channel, Verifier, Host: new CleanHost(), Components: [Component], ReportAttempts: 5, Sleep: noSleep }).RunOnce()
        assert.deepEqual(channel.Terminal(), [ControlPlaneIntentStatus.Done])
    })

    it('re-delivers a stranded terminal report on a later pass without re-rolling, and logs the give-up (#40)', async () =>
    {
        const { Signer, Verifier } = Signers.Make()
        // Pass 1: every report attempt fails (the admin is mid-restart, the very case the executor must survive). The
        // clean roll makes five reports; with one attempt each that exhausts all five, so the terminal Done never
        // lands and the admin keeps re-offering the order instead of retiring it.
        const channel = new FakeChannel([{ Id: 'cpu-6', Component, Envelope: Signers.Order(Signer) }], 5)
        const host = new CleanHost()
        const logs: string[] = []
        const executor = new ControlPlaneExecutor({ Channel: channel, Verifier, Host: host, Components: [Component], ReportAttempts: 1, Sleep: noSleep, Log: line => logs.push(line) })
        await executor.RunOnce()
        assert.equal(channel.Terminal().length, 0) // nothing landed; the order is still pending
        await executor.RunOnce() // the admin is back: the remembered terminal Done is re-delivered and lands
        assert.deepEqual(channel.Terminal(), [ControlPlaneIntentStatus.Done])
        assert.equal(host.Swaps, 1) // rolled exactly once; the second pass only re-reported, it did not re-roll
        assert.ok(logs.some(line => line.includes('did not land')))
        assert.ok(logs.some(line => line.includes('re-delivering')))
    })

    it('leaves a failed-verification order eligible to re-deliver Failed, never re-verifying it', async () =>
    {
        const { Verifier } = Signers.Make()
        const foreign = Signers.Make().Signer
        // The terminal Failed report fails on the first pass, so the admin keeps re-offering the order.
        const channel = new FakeChannel([{ Id: 'cpu-7', Component, Envelope: Signers.Order(foreign) }], 1)
        const host = new CleanHost()
        const executor = new ControlPlaneExecutor({ Channel: channel, Verifier, Host: host, Components: [Component], ReportAttempts: 1, Sleep: noSleep, Log: () => {} })
        await executor.RunOnce()
        assert.equal(channel.Terminal().length, 0)
        await executor.RunOnce() // re-delivers Failed from memory; does not re-verify or roll
        assert.deepEqual(channel.Terminal(), [ControlPlaneIntentStatus.Failed])
        assert.equal(host.Rolled, false)
    })
})
