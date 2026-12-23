import type { InternalApiCredential } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { SignedEnvelopeJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { ControlPlaneExecutorLink, type ControlPlaneHostHealthWire, type ControlPlanePullReplyWire, type ControlPlaneReportWire } from '../control-plane/control-plane-executor-link.js'
import type { ControlPlaneIntentStatus } from '../control-plane/control-plane-upgrade-intent.js'
import type { IUpgradeChannel, PendingControlPlaneOrder } from './control-plane-executor.js'

/** The channel could not reach the admin, timed out, or got a status/body it cannot act on. Carries no response text. */
export class UpgradeChannelUnavailableError extends Error
{
    private static readonly ErrorName = 'UpgradeChannelUnavailableError'

    public constructor(message: string)
    {
        super(message)
        this.name = UpgradeChannelUnavailableError.ErrorName
    }
}

/**
 * The host executor's `IUpgradeChannel` over HTTP: it pulls the pending orders and reports each transition on the
 * admin's internal listener (the loopback `127.0.0.1:7001` the co-located executor reaches directly — no mesh hop, no
 * edge). It authenticates with the executor link's bearer (its own HMAC label, built from the shared secret both ends
 * read), so the admin accepts it on the executor routes alone. It parses only what the two routes return — the pending
 * orders to a `PendingControlPlaneOrder` each, a report's acknowledgement — and throws `UpgradeChannelUnavailableError`
 * on any transport failure, timeout, non-success status or unparseable body, so the executor's bounded report retry and
 * its next pull pass both see a clean failure rather than a half-read reply. It never verifies the order itself (the
 * executor's `ControlPlaneOrderVerifier` does); it only moves the signed bytes.
 */
export class HttpUpgradeChannel implements IUpgradeChannel
{
    public static readonly DefaultTimeoutMs = 5_000
    private static readonly GetMethod = 'GET'
    private static readonly PostMethod = 'POST'
    private static readonly AuthorizationHeader = 'authorization'
    private static readonly ContentTypeHeader = 'content-type'
    private static readonly JsonType = 'application/json'
    private static readonly OkFloor = 200
    private static readonly OkCeil = 300
    private static readonly UnreachablePrefix = 'the control plane is unreachable: '
    private static readonly BadStatusPrefix = 'the control plane answered with status '
    private static readonly BadBodyMessage = 'the control plane returned a body the channel cannot read'
    private static readonly FallbackErrorName = 'Error'

    private readonly base: URL

    public constructor(baseUrl: string, private readonly credential: InternalApiCredential, private readonly timeoutMs: number = HttpUpgradeChannel.DefaultTimeoutMs)
    {
        this.base = new URL(baseUrl)
    }

    public async PullPending(components: readonly string[]): Promise<readonly PendingControlPlaneOrder[]>
    {
        const C = HttpUpgradeChannel
        const url = new URL(ControlPlaneExecutorLink.PendingPath, this.base)
        url.searchParams.set(ControlPlaneExecutorLink.ComponentsParam, ControlPlaneExecutorLink.JoinComponents(components))
        const reply = await this.Send(url, C.GetMethod)
        const body = C.ReadJson(reply) as Partial<ControlPlanePullReplyWire>
        if (!Array.isArray(body.orders))
        {
            throw new UpgradeChannelUnavailableError(C.BadBodyMessage)
        }
        return body.orders.map(order => C.OrderOf(order))
    }

    public async Report(id: string, status: ControlPlaneIntentStatus, runningDigest?: string, reason?: string): Promise<void>
    {
        const C = HttpUpgradeChannel
        const url = new URL(ControlPlaneExecutorLink.ReportPath, this.base)
        const body: ControlPlaneReportWire = { id, status, ...(runningDigest === undefined ? {} : { runningDigest }), ...(reason === undefined ? {} : { reason }) }
        await this.Send(url, C.PostMethod, body)
    }

    public async HostHealth(machine: string): Promise<ControlPlaneHostHealthWire>
    {
        const C = HttpUpgradeChannel
        const url = new URL(ControlPlaneExecutorLink.HostHealthPath, this.base)
        url.searchParams.set(ControlPlaneExecutorLink.MachineParam, machine)
        const body = C.ReadJson(await this.Send(url, C.GetMethod)) as Partial<ControlPlaneHostHealthWire> | null
        const fresh = body?.fresh
        const lastReportAt = body?.lastReportAt
        const agentVersion = body?.agentVersion
        if (typeof fresh !== 'boolean' || (lastReportAt !== null && typeof lastReportAt !== 'string') || (agentVersion !== null && typeof agentVersion !== 'string'))
        {
            throw new UpgradeChannelUnavailableError(C.BadBodyMessage)
        }
        return { fresh, lastReportAt, agentVersion }
    }

    /** One request with the executor bearer and a hard deadline; resolves the response text on a 2xx, throws otherwise. */
    private async Send(url: URL, method: string, body?: unknown): Promise<string>
    {
        const C = HttpUpgradeChannel
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), this.timeoutMs)
        try
        {
            const response = await fetch(url, {
                method,
                signal: controller.signal,
                headers: {
                    [C.AuthorizationHeader]: this.credential.AuthorizationValue(),
                    ...(body === undefined ? {} : { [C.ContentTypeHeader]: C.JsonType }),
                },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            })
            const text = await response.text()
            if (response.status < C.OkFloor || response.status >= C.OkCeil)
            {
                throw new UpgradeChannelUnavailableError(C.BadStatusPrefix + String(response.status))
            }
            return text
        }
        catch (error)
        {
            if (error instanceof UpgradeChannelUnavailableError)
            {
                throw error
            }
            throw new UpgradeChannelUnavailableError(C.UnreachablePrefix + (error instanceof Error ? error.name : C.FallbackErrorName))
        }
        finally
        {
            clearTimeout(timer)
        }
    }

    private static ReadJson(text: string): unknown
    {
        try
        {
            return JSON.parse(text)
        }
        catch
        {
            throw new UpgradeChannelUnavailableError(HttpUpgradeChannel.BadBodyMessage)
        }
    }

    private static OrderOf(order: unknown): PendingControlPlaneOrder
    {
        const C = HttpUpgradeChannel
        if (typeof order !== 'object' || order === null)
        {
            throw new UpgradeChannelUnavailableError(C.BadBodyMessage)
        }
        const record = order as Record<string, unknown>
        const id = record.id
        const component = record.component
        const envelope = record.envelope
        if (typeof id !== 'string' || typeof component !== 'string' || typeof envelope !== 'object' || envelope === null)
        {
            throw new UpgradeChannelUnavailableError(C.BadBodyMessage)
        }
        return { Id: id, Component: component, Envelope: envelope as SignedEnvelopeJson }
    }
}
