import { ServiceAccountKeys, type ServiceAccountKeyJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { JsonRecordStore, type IRecordMap } from '@pragmatic-tech-ai/pragmatic-tenant-plane'

/** The newest key set a Hosted hive signed for its own issuer path, kept under the hive's label. */
export type ServiceAccountIssuerRecord = {
    /** The hive's label (`<tenant>-<4 base32>`): the issuer path this record answers. */
    id: string
    hiveId: string
    issuer: string
    keys: ServiceAccountKeyJson[]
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

/** Where a hive's label is known from: the hosted placement it enrolled from (the platform's own record, never the hive's say-so). */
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
 * is refused, so a hive cannot publish keys under another hive's path. The newest accepted report wins.
 */
export class ServiceAccountIssuers
{
    public static readonly IssuerHost = 'agent.pragmatic-tech.ai'
    private static readonly IssuerBase = 'https://' + ServiceAccountIssuers.IssuerHost + '/hives/'
    private static readonly IssuerSuffix = '/sa'
    private static readonly JwksSuffix = '/keys'
    /** A hive label is one DNS label: lowercase letters, digits and hyphens. */
    private static readonly LabelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
    private static readonly ResponseTypes = ['id_token']
    private static readonly SubjectTypes = ['public']
    private static readonly SigningAlgorithms = ['RS256']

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
    public async Record(hiveId: string, keys: ServiceAccountKeys): Promise<void>
    {
        const label = this.labels.LabelOfHive(hiveId)
        if (label === undefined || !ServiceAccountIssuers.LabelPattern.test(label) || keys.Issuer !== ServiceAccountIssuers.IssuerOf(label))
        {
            throw new ServiceAccountIssuerRefusedError()
        }
        await this.store.Put({ id: label, hiveId, issuer: keys.Issuer, keys: keys.ToJson().Keys, reportedAt: this.now().toISOString() })
    }

    /** The discovery document of the label's issuer; undefined while no key set was reported for it. */
    public DiscoveryOf(label: string): ServiceAccountDiscovery | undefined
    {
        const S = ServiceAccountIssuers
        if (this.RecordOf(label) === undefined)
        {
            return undefined
        }
        return {
            issuer: S.IssuerOf(label),
            jwks_uri: S.JwksUriOf(label),
            response_types_supported: [...S.ResponseTypes],
            subject_types_supported: [...S.SubjectTypes],
            id_token_signing_alg_values_supported: [...S.SigningAlgorithms],
        }
    }

    /** The label's key set (`{ keys }`); undefined while none was reported for it. */
    public JwksOf(label: string): { keys: ServiceAccountKeyJson[] } | undefined
    {
        const record = this.RecordOf(label)
        return record === undefined ? undefined : { keys: structuredClone(record.keys) }
    }

    private RecordOf(label: string): ServiceAccountIssuerRecord | undefined
    {
        return ServiceAccountIssuers.LabelPattern.test(label) ? this.store.Get(label) : undefined
    }
}
