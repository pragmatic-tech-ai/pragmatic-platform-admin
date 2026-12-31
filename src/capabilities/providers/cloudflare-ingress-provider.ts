import { CapabilityFailure, CapabilityKind, CapabilityState, CapabilityStatus, type CapabilityDeclaration, type CapabilityTarget, type ICapabilityProvider } from '../capability.js'
import type { DnsRecord, IDnsApi } from '../../dns/cloudflare-dns-client.js'

/**
 * The Ingress capability provider over the console's zone-scoped DNS client ({@link IDnsApi}): it ensures one
 * DNS record for a target points where the declaration asks, reads its presence, and removes it — each
 * idempotently. It derives upsert and delete-by-name on the client's List/Create/Update/Delete, so it needs
 * no cloud SDK of its own and reuses the exact client (`server.ts`) that already writes the hive zone.
 *
 * Target ↔ declaration split (so {@link Status} / {@link Teardown}, which see only the target, can work):
 * - The record NAME is the target's identity — `CapabilityTarget.Location`, the FQDN to manage. A target with
 *   no `Location` cannot be addressed for ingress.
 * - The declaration's `Settings` carry the record VALUE: `content` (required — where it points), `type`
 *   (optional, default CNAME; one of the ingress-relevant record types), and `proxied` (optional,
 *   `'true'` / `'false'`).
 *
 * PROVISIONAL: the Location-as-host convention and the settings keys are this first adapter's cut; the
 * deploy-routing cutover that first consumes the registry will firm up how a real target carries its host.
 */
export class CloudflareIngressProvider implements ICapabilityProvider
{
    public readonly Kind = CapabilityKind.Ingress

    public constructor(private readonly dns: IDnsApi)
    {
    }

    public async Procure(declaration: CapabilityDeclaration, target: CapabilityTarget): Promise<CapabilityStatus>
    {
        const host = CloudflareIngressProvider.HostOf(target)
        if (host === undefined)
        {
            return CapabilityStatus.FailedWith(CapabilityKind.Ingress, CapabilityFailure.TargetUnavailable)
        }
        const content = declaration.Settings[CloudflareIngressProvider.ContentKey]
        if (content === undefined || content.length === 0)
        {
            return CapabilityStatus.FailedWith(CapabilityKind.Ingress, CapabilityFailure.SettingsInvalid)
        }
        const type = CloudflareIngressProvider.TypeOf(declaration)
        if (type === undefined)
        {
            return CapabilityStatus.FailedWith(CapabilityKind.Ingress, CapabilityFailure.SettingsInvalid)
        }
        const proxied = declaration.Settings[CloudflareIngressProvider.ProxiedKey] === CloudflareIngressProvider.True
        try
        {
            await this.Upsert({ Type: type, Name: host, Content: content, Ttl: CloudflareIngressProvider.AutomaticTtl, Proxied: proxied })
            return CapabilityStatus.Of(CapabilityKind.Ingress, CapabilityState.Ready)
        }
        catch
        {
            return CapabilityStatus.FailedWith(CapabilityKind.Ingress, CapabilityFailure.ProcureFailed)
        }
    }

    public async Status(target: CapabilityTarget): Promise<CapabilityStatus>
    {
        const host = CloudflareIngressProvider.HostOf(target)
        if (host === undefined)
        {
            return CapabilityStatus.FailedWith(CapabilityKind.Ingress, CapabilityFailure.TargetUnavailable)
        }
        try
        {
            const records = await this.dns.List({ Name: host })
            const present = records.some(record => record.Name === host)
            return CapabilityStatus.Of(CapabilityKind.Ingress, present ? CapabilityState.Ready : CapabilityState.Requested)
        }
        catch
        {
            return CapabilityStatus.FailedWith(CapabilityKind.Ingress, CapabilityFailure.ProcureFailed)
        }
    }

    public async Teardown(target: CapabilityTarget): Promise<void>
    {
        const host = CloudflareIngressProvider.HostOf(target)
        if (host === undefined)
        {
            return
        }
        const records = await this.dns.List({ Name: host })
        for (const record of records)
        {
            if (record.Name === host && record.Id !== undefined)
            {
                await this.dns.Delete(record.Id)
            }
        }
    }

    /** Create the record, or replace the existing one of the same type and name — the client has no upsert. */
    private async Upsert(record: DnsRecord): Promise<void>
    {
        const existing = (await this.dns.List({ Type: record.Type, Name: record.Name })).find(candidate => candidate.Type === record.Type && candidate.Name === record.Name)
        if (existing === undefined || existing.Id === undefined)
        {
            await this.dns.Create(record)
            return
        }
        await this.dns.Update(existing.Id, record)
    }

    private static HostOf(target: CapabilityTarget): string | undefined
    {
        const location = target.Location
        return location !== undefined && location.length > 0 ? location : undefined
    }

    private static TypeOf(declaration: CapabilityDeclaration): string | undefined
    {
        const token = declaration.Settings[CloudflareIngressProvider.TypeKey]
        if (token === undefined)
        {
            return CloudflareIngressProvider.DefaultType
        }
        return CloudflareIngressProvider.AllowedTypes.includes(token) ? token : undefined
    }

    private static readonly ContentKey = 'content'
    private static readonly TypeKey = 'type'
    private static readonly ProxiedKey = 'proxied'
    private static readonly True = 'true'
    private static readonly DefaultType = 'CNAME'
    private static readonly AllowedTypes: readonly string[] = ['A', 'AAAA', 'CNAME', 'TXT']
    private static readonly AutomaticTtl = 1
}
