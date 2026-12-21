import type { ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { IngressTls } from './ingress-tls.js'

export enum HiveBackend
{
    Aks = 'aks',
    Eks = 'eks',
    Gke = 'gke',
    Private = 'private',
    Local = 'local'
}

export enum InfraMode
{
    Provision = 'provision',
    Attach = 'attach'
}

export type ClusterSpec = {
    backend: HiveBackend
    mode: InfraMode
    configRef?: string
}

export type RegistrySpec = {
    mode: InfraMode
    endpoint?: string
    credentialRef?: string
}

export type TenantRecord = {
    id: string
    clientId: string
    displayName: string
    createdAt: string
    /** Login email of the tenant's Owner (optional: pre-6c tenants lack it). */
    ownerEmail?: string
    /** Principal id of the tenant's Owner in its IdP (optional: pre-6c tenants lack it). */
    ownerPrincipalId?: string
    /** Base URL of the tenant's per-tenant IdP (optional: pre-6c tenants lack it). */
    idpBaseUrl?: string
    /** Reference to the IdP's CA material, never the material itself (optional). */
    idpCaRef?: string
    /** Reference to the IdP admin token, never the token itself (optional). */
    idpAdminTokenRef?: string
    /** Declared email domains (lowercase, EmailDomainPolicy-valid). Used for control-plane tenants only; an in-hive tenant's domains come from its console advert. */
    emailDomains?: string[]
    /**
     * The federated-parent IdP link the parent-IdP seam minted for this tenant (T-B5), delivered to the hive as the
     * `pragmatic-parent-link` Secret via a signed ParentLinkGrant. All five are set together when a broker client was
     * registered at the parent, or all unset (a local-only tenant). `brokerSecretRef` is a reference into the sealed
     * secret store — never the secret itself; the secret is read from the store at grant time.
     */
    parentIssuer?: string
    brokerClientId?: string
    brokerSecretRef?: string
    /** The parent operator groups that map to the tenant `admin` role: the org-admin group (every tenant maps it) plus this tenant's own per-tenant admin group (two-tier). Non-empty when set. */
    operatorGroups?: string[]
    operatorGroupsClaim?: string
    /** The parent's private CA (PEM, a public certificate), set only when the tenant's parent was supplied per call (a throwaway parent of a temporary+teardown tenant) and chains to a private CA the hive must trust for that parent only. Absent for the control plane's own parent. */
    parentCa?: string
    /** The automation tags on this tenant (object-tag ceilings, B-tag-2). A predefined set (ObjectTag); untagged reads as
     *  production (the supervised floor). The gate folds these into the effective level for a tag-governed action on the
     *  tenant; readable object metadata, not a secret. Absent (or an empty list) means untagged. */
    tags?: ObjectTag[]
    /** Principal ids the control plane MINTED, for this tenant, as group-less federated test principals in the shared org
     *  parent realm (federated-login e2e, platform.org-operators.seed-principal). The ledger is the load-bearing safety
     *  invariant for teardown: teardown-principal disables ONLY an id in this list, so it can never disable a staff
     *  principal that merely shares the tenant id as a name prefix in the shared `org-<clientId>` realm. The ids are minted
     *  (a per-seed random component), so a pre-existing staff account is never recorded here. Set only on a disposable test
     *  tenant; dropped with the tenant record at teardown. Not a secret. */
    testPrincipals?: string[]
}

/** The persisted descriptor of a tenant's parent link (T-B5): its non-secret fields plus the ref of its sealed broker secret. */
export type TenantParentLink = {
    parentIssuer: string
    brokerClientId: string
    brokerSecretRef: string
    /** The org-admin group and this tenant's per-tenant admin group (two-tier); at least one. */
    operatorGroups: string[]
    operatorGroupsClaim?: string
    /** The parent's private CA (PEM), set only for a per-call parent supplied with its own CA (see TenantRecord.parentCa). */
    parentCa?: string
}

export type HiveRecord = {
    id: string
    tenantId: string
    displayName: string
    cluster: ClusterSpec
    registry: RegistrySpec
    trustRootRef?: string
    /**
     * Name of the agent-token Secret. Populated ONLY by the provisioned path
     * (tenant-admin-bootstrap), when provisioning creates that Secret; a plain
     * RegisterHive has no Secret name and leaves it unset.
     */
    agentTokenRef?: string
    /** Where this hive serves its tenant's in-hive console (optional: unset until the operator configures it). */
    console?: HiveConsoleSpec
    createdAt: string
    /** The automation tags on this hive (object-tag ceilings, B-tag-2); untagged reads as production. See TenantRecord.tags. */
    tags?: ObjectTag[]
}

export class InvalidRecordIdError extends Error
{
    private static readonly ErrorName = 'InvalidRecordIdError'

    public constructor(message: string)
    {
        super(message)
        this.name = InvalidRecordIdError.ErrorName
    }
}

export class RecordId
{
    private static readonly InvalidIdMessage = 'invalid record id'
    private static readonly CurrentSegment = '.'
    private static readonly ParentSegment = '..'
    private static readonly SeparatorPattern = /[\\/:]/

    public static Validate(id: string): void
    {
        if (id === '' || id === RecordId.CurrentSegment || id === RecordId.ParentSegment || RecordId.SeparatorPattern.test(id))
        {
            throw new InvalidRecordIdError(RecordId.InvalidIdMessage)
        }
    }
}

/**
 * Where a hive's tenant console is served and how it is secured. `ingressNamespace` is the namespace the nginx ingress controller runs
 * in (the only one the console's NetworkPolicy admits); absent means ingress-nginx.
 */
export type HiveConsoleSpec = { baseDomain: string; host?: string; tls: IngressTls; ingressNamespace?: string }
