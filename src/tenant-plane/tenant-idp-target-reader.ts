import type { HiveOrchestratorFactory } from './hive-orchestrator-factory.js'
import { K8sManifestBuilder } from './k8s-manifest-builder.js'
import { InClusterIdpSeedSource } from '../in-cluster-idp-seed.js'
import type { HiveRecord } from './platform-records.js'
import { KubeApiError, type IKubectl } from '@pragmatic-tech-ai/pragmatic-kube'

/** A tenant IdP admin target + credential, read back from the serving hive. Mirrors the setup actions' request DTO. */
export interface TenantIdpTarget
{
    idpTarget: { adminUrl: string; publicIssuerBase: string }
    idpTargetCredential: { adminToken: string; ca: string }
}

/** The label of the hosted hive a tenant is currently SERVED from (`<tenant>-<suffix>`), or undefined when it is not serving. */
export interface IServingLabels
{
    LabelOfHive(hiveId: string): string | undefined
}

/** The tenant's IdP is not reachable from the platform: the hive is down, not serving, or on an unsupported backend. */
export class TenantIdpUnreachableError extends Error
{
    public static readonly DefaultMessage = 'The tenant IdP is not reachable from the platform.'
    public constructor()
    {
        super(TenantIdpUnreachableError.DefaultMessage)
        this.name = 'TenantIdpUnreachableError'
    }
}

/** The tenant IdP's admin Secret or TLS Secret could not be read as a credential. Carries a fixed message, never content. */
export class TenantIdpCredentialUnreadableError extends Error
{
    public static readonly DefaultMessage = 'The tenant IdP admin credential could not be read.'
    public constructor()
    {
        super(TenantIdpCredentialUnreadableError.DefaultMessage)
        this.name = 'TenantIdpCredentialUnreadableError'
    }
}

/**
 * Reads back, for a disposable tenant, its own IdP admin target + credential from the serving hive — the inverse of the
 * federated-login SETUP actions (which take the target from the caller). The admin token and CA live in sealed Secrets
 * in the tenant's IdP namespace on the hosted hive, reachable directly over the cluster API (`ApiKubectl`); the external
 * admin/issuer host is the hive's SERVING label host `<servingLabel>-idp.<zone>` — the same host the broker redirect is
 * corrected to post-enrolment, not the internal Service-DNS origin (which an out-of-cluster runner cannot reach).
 *
 * The caller (ControlPlaneHost) enforces the disposable-tenant guard; this reader only resolves the serving host and
 * reads the sealed Secrets. It leaks no secret material in any error message.
 */
export class TenantIdpTargetReader
{
    private static readonly SecretPrefix = 'secret/'
    private static readonly DataKey = 'data'
    private static readonly Base64 = 'base64'
    private static readonly Utf8 = 'utf8'
    private static readonly IdpHostInfix = '-idp.'
    private static readonly Scheme = 'https://'
    /** A kube 403 on the Secret GET: the hive's cluster API was reached but the credential may not read the IdP Secret. */
    private static readonly Forbidden = 403

    public constructor(
        private readonly orchestrators: HiveOrchestratorFactory,
        private readonly servingLabels: IServingLabels,
        /** The DNS zone a hosted hive's IdP is served under (`<label>-idp.<zone>`); from the parent-IdP settings. */
        private readonly hiveIdpZone: string | undefined,
    )
    {
    }

    /** Reads the tenant's IdP admin target + credential from its serving hive. Throws when the tenant is not serving or unreadable. */
    public async Read(tenantId: string, hive: HiveRecord): Promise<TenantIdpTarget>
    {
        const label = this.servingLabels.LabelOfHive(hive.id)
        if (label === undefined || this.hiveIdpZone === undefined)
        {
            throw new TenantIdpUnreachableError()
        }
        const base = TenantIdpTargetReader.Scheme + label + TenantIdpTargetReader.IdpHostInfix + this.hiveIdpZone
        const kubectl = this.Reach(hive)
        const namespace = K8sManifestBuilder.IdpNameOf(tenantId)
        const adminToken = await this.SecretValue(kubectl, namespace, InClusterIdpSeedSource.AdminSecretNameOf(tenantId), InClusterIdpSeedSource.AdminTokenKey)
        const ca = await this.SecretValue(kubectl, namespace, InClusterIdpSeedSource.TlsSecretNameOf(tenantId), InClusterIdpSeedSource.CaFile)
        return { idpTarget: { adminUrl: base, publicIssuerBase: base }, idpTargetCredential: { adminToken, ca } }
    }

    /**
     * The hive's cluster kubectl, or TenantIdpUnreachableError. Resolving a driver can fail for an unsupported backend,
     * a hive the platform may not reach (`HiveNotPushableError`), a missing cluster credential, or no infra target — all
     * of which mean the same thing to the caller: this disposable tenant's IdP is not reachable from the platform right
     * now. Never let such a failure escape as an opaque 500; and no orchestrator error carries secret material.
     */
    private Reach(hive: HiveRecord): IKubectl
    {
        let kubectl: IKubectl | undefined
        try
        {
            kubectl = this.orchestrators.For(hive).Kubectl
        }
        catch
        {
            throw new TenantIdpUnreachableError()
        }
        if (kubectl === undefined || kubectl === null)
        {
            throw new TenantIdpUnreachableError()
        }
        return kubectl
    }

    /** The decoded value of `key` in the named Secret, from a `kubectl get secret -o json` document. */
    private async SecretValue(kubectl: IKubectl, namespace: string, secretName: string, key: string): Promise<string>
    {
        let json: string
        try
        {
            json = await kubectl.Get(namespace, TenantIdpTargetReader.SecretPrefix + secretName)
        }
        catch (err)
        {
            // Reading the sealed Secret over the hosted cluster API can fail many ways: the IdP namespace/Secret is not
            // present yet on a fresh placement (kube 404, the in-hive IdP is still coming up), the cluster API is
            // unreachable (transport error / missing cluster credential / timeout), or the GET is refused (kube 403).
            // All surface as the tenant-facing not-reachable/unreadable errors the handler maps to 409 — never a 500 —
            // and the error is translated to a fixed message so no cluster-API or Secret content ever leaks.
            throw TenantIdpTargetReader.ReadFailure(err)
        }
        const data = TenantIdpTargetReader.DataOf(json)
        const encoded = data[key]
        if (typeof encoded !== 'string')
        {
            throw new TenantIdpCredentialUnreadableError()
        }
        const value = Buffer.from(encoded, TenantIdpTargetReader.Base64).toString(TenantIdpTargetReader.Utf8)
        if (value === '')
        {
            throw new TenantIdpCredentialUnreadableError()
        }
        return value
    }

    /**
     * Maps a failure of the Secret GET to a fixed-message tenant-facing error. A kube 403 means the cluster API was
     * reached but the credential may not read the Secret → unreadable; every other failure (404 not-present-yet, a
     * 5xx, a transport/credential/timeout error) means the IdP is not reachable from the platform → unreachable, which
     * the autonomous driver may retry while the hive's IdP finishes coming up.
     */
    private static ReadFailure(err: unknown): Error
    {
        if (err instanceof KubeApiError && err.Status === TenantIdpTargetReader.Forbidden)
        {
            return new TenantIdpCredentialUnreadableError()
        }
        return new TenantIdpUnreachableError()
    }

    // JSON.parse messages can quote the input, which here is secret material: they are replaced by a fixed message.
    private static DataOf(secretJson: string): Record<string, unknown>
    {
        let parsed: unknown
        try
        {
            parsed = JSON.parse(secretJson)
        }
        catch
        {
            throw new TenantIdpCredentialUnreadableError()
        }
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
        {
            throw new TenantIdpCredentialUnreadableError()
        }
        const data = (parsed as Record<string, unknown>)[TenantIdpTargetReader.DataKey]
        if (typeof data !== 'object' || data === null || Array.isArray(data))
        {
            throw new TenantIdpCredentialUnreadableError()
        }
        return data as Record<string, unknown>
    }
}
