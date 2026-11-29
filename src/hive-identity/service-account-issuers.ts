import { ServiceAccountKeys, type ServiceAccountKeyJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { JsonRecordStore, type IRecordMap } from '@pragmatic-tech-ai/pragmatic-tenant-plane'

/** The newest key set a Hosted hive signed for its own issuer path, kept under the hive's label. */
export type ServiceAccountIssuerRecord = {
    /** The hive's label (`<tenant>-<4 base32>`): the issuer path this record answers. */
    id: string
    hiveId: string
    issuer: string
    keys: ServiceAccountKeyJson[]
    /** When the hive signed the report (the envelope's IssuedAt): an older report never replaces a newer one. */
    issuedAt: string
    /** When the platform took it: a key set no report has refreshed for MaxAgeMs is no longer served. */
    reportedAt: string
}

export class ServiceAccountIssuerStore extends JsonRecordStore<ServiceAccountIssuerRecord>
{
    public static readonly RootKey = 'serviceAccountIssuers'

    public constructor(location: string | IRecordMap<ServiceAccountIssuerRecord>)
    {
        super(location, ServiceAccountIssuerStore.RootKey)
    }
}

/**
 * Where a hive's label is known from: the hosted placement it enrolled from (the platform's own record, never the hive's
 * say-so). A hive that no longer serves (left by its customer, its placement removed or failed) has no label, so its keys
 * are neither accepted nor served any more.
 */
export interface IHiveIssuerLabels
{
    LabelOfHive(hiveId: string): string | undefined
}

/** A hive's report named an issuer other than its own, or the hive has no issuer path of its own. */
export class ServiceAccountIssuerRefusedError extends Error
{
    private static readonly ErrorName = 'ServiceAccountIssuerRefusedError'
    private static readonly Text = 'the reported issuer is not this hive\'s own issuer path'

    public constructor()
    {
        super(ServiceAccountIssuerRefusedError.Text)
        this.name = ServiceAccountIssuerRefusedError.ErrorName
    }
}

/** What the discovery document of an issuer carries (OpenID Connect Discovery, the members a cloud STS reads). */
export type ServiceAccountDiscovery = {
    issuer: string
    jwks_uri: string
    response_types_supported: string[]
    subject_types_supported: string[]
    id_token_signing_alg_values_supported: string[]
}

/**
 * The service-account issuers of the Hosted hives (workload identity): the platform serves, for each hive, the key
 * set that hive signed in its own report, at the hive's own issuer path
 * `https://agent.pragmatic-tech.ai/hives/<label>/sa` (the edge relays the public routes here). The label comes from the
 * platform's own placement record of the reporting hive, and a report whose issuer is not exactly that hive's issuer
 * is refused, so a hive cannot publish keys under another hive's path. The newest signed report wins. A key set is served only while its hive still
 * serves (IHiveIssuerLabels) and a report refreshed it within MaxAgeMs (hives report daily), so the keys of a cluster that
 * is gone are withdrawn.
 */
export class ServiceAccountIssuers
{
    public static readonly IssuerHost = 'agent.pragmatic-tech.ai'
    private static readonly IssuerBase = 'https://' + ServiceAccountIssuers.IssuerHost + '/hives/'
    private static readonly IssuerSuffix = '/sa'
    private static readonly JwksSuffix = '/keys'
    /** A hive label is one DNS label: lowercase letters, digits and hyphens. */
    private static readonly LabelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
    /** A key set no report has refreshed for this long is withdrawn (three missed daily reports). */
    public static readonly MaxAgeMs = 3 * 24 * 60 * 60 * 1000
    private static readonly ResponseTypes = ['id_token']
    private static readonly SubjectTypes = ['public']

    public constructor(private readonly store: ServiceAccountIssuerStore, private readonly labels: IHiveIssuerLabels, private readonly now: () => Date = () => new Date())
    {
    }

    /** The issuer of the hive with this label. */
    public static IssuerOf(label: string): string
    {
        return ServiceAccountIssuers.IssuerBase + label + ServiceAccountIssuers.IssuerSuffix
    }

    /** The URL of the issuer's key set. */
    public static JwksUriOf(label: string): string
    {
        return ServiceAccountIssuers.IssuerOf(label) + ServiceAccountIssuers.JwksSuffix
    }

    /**
     * Keeps the key set a hive signed, as the newest of its issuer path. Refused (ServiceAccountIssuerRefusedError)
     * when the hive has no label of its own, or when the report's issuer is not exactly the issuer of that label.
     */
    public async Record(hiveId: string, keys: ServiceAccountKeys, issuedAt: Date): Promise<void>
    {
        const label = this.labels.LabelOfHive(hiveId)
        if (label === undefined || !ServiceAccountIssuers.LabelPattern.test(label) || keys.Issuer !== ServiceAccountIssuers.IssuerOf(label))
        {
            throw new ServiceAccountIssuerRefusedError()
        }
        const kept = this.store.Get(label)
        if (kept !== undefined && kept.hiveId === hiveId && Date.parse(kept.issuedAt) > issuedAt.getTime())
        {
            // A delayed older report, still fresh enough to verify, never replaces what the hive signed later.
            return
        }
        await this.store.Put({ id: label, hiveId, issuer: keys.Issuer, keys: keys.ToJson().Keys, issuedAt: issuedAt.toISOString(), reportedAt: this.now().toISOString() })
    }

    /** The discovery document of the label's issuer; undefined while no key set was reported for it. */
    public DiscoveryOf(label: string): ServiceAccountDiscovery | undefined
    {
        const S = ServiceAccountIssuers
        const record = this.RecordOf(label)
        if (record === undefined)
        {
            return undefined
        }
        return {
            issuer: S.IssuerOf(label),
            jwks_uri: S.JwksUriOf(label),
            response_types_supported: [...S.ResponseTypes],
            subject_types_supported: [...S.SubjectTypes],
            id_token_signing_alg_values_supported: [...new Set(record.keys.map(key => key.alg))],
        }
    }

    /** The label's key set (`{ keys }`); undefined while none was reported for it. */
    public JwksOf(label: string): { keys: ServiceAccountKeyJson[] } | undefined
    {
        const record = this.RecordOf(label)
        return record === undefined ? undefined : { keys: structuredClone(record.keys) }
    }

    /** The label's record while it is served: a valid label, its hive still serving under that label, a report within MaxAgeMs. */
    private RecordOf(label: string): ServiceAccountIssuerRecord | undefined
    {
        const S = ServiceAccountIssuers
        const record = S.LabelPattern.test(label) ? this.store.Get(label) : undefined
        if (record === undefined || this.labels.LabelOfHive(record.hiveId) !== label || this.now().getTime() - Date.parse(record.reportedAt) > S.MaxAgeMs)
        {
            return undefined
        }
        return record
    }
}
