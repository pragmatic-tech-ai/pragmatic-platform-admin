import { RecordId, K8sManifestBuilder, type ClusterSpec, type HiveRecord, type ISealedSecrets, type RegistrySpec, type TenantRecord } from './tenant-plane/index.js'
import type { ObjectTag } from '@pragmatic-tech-ai/pragmatic-app-host'
import { RecordExistsError, RecordKind, TenantClientMismatchError, UnknownClientError, UnknownTenantError, type PlatformDirectory } from './platform-directory.js'
import type { TenantProvisioningService } from './tenant-provisioning-service.js'
import type { ClientRecord } from './platform-records.js'
import { OrgParentRealm, type IParentIdpProvisioner } from './parent-idp-provisioner.js'
import { EntitledOperation } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { OperatorEntitlementGate } from './entitlements/operator-entitlement-gate.js'

// A reference to a record that already exists: provisioning uses it as is.
export type ExistingRecordRef = { existing: true; id: string }

export type NewTenantInput = { existing?: false; id: string; displayName: string; ownerEmail: string }

// The client is always an existing record (the clients ledger owns clients: an operator never creates one); the tenant
// is created or an existing record of that client. The hive is always new. Creating the tenant and the hive pass the
// client's entitlement (OperatorEntitlementGate), decided together before anything is written.
export type ProvisionInput = {
    client: ExistingRecordRef
    tenant: NewTenantInput | ExistingRecordRef
    hive: { id: string; displayName: string; cluster: ClusterSpec; registry: RegistrySpec; trustRootRef?: string }
    /** Who asked (`operator:<email>`): recorded on a new tenant. */
    createdBy?: string
    /** Automation tags to born the new tenant and hive with (object-tag ceilings, B-tag-2). The ephemeral provision path
     *  passes a disposable-only set (temporary/teardown); absent or empty borns them untagged (production). Ignored for an
     *  existing tenant (its tags are not touched here). */
    tags?: readonly ObjectTag[]
    /** An explicit parent-IdP seam for THIS provision only (per-call parent target), used in place of the orchestrator's own
     *  configured one — for the org realm, the broker client, and the rollback of that broker client. The caller (the
     *  control-plane host) has already checked the tenant is temporary+teardown-tagged and the target is not production;
     *  absent, the configured seam (or none) applies exactly as before. */
    parentIdp?: IParentIdpProvisioner
}

// The Owner's email and password are present only when a new tenant was created. The broker-client fields are present only
// when the parent-IdP seam is configured and a new tenant was created. The broker SECRET is NOT returned here: it is sealed
// into the secret store and delivered to the hive only through the signed ParentLinkGrant (T-B5), never over this response.
export type ProvisionSecrets = { ownerEmail?: string; ownerPassword?: string; brokerClientId?: string; brokerRedirectUri?: string }

export type ProvisionResult = { client: ClientRecord; tenant: TenantRecord; hive: HiveRecord; secrets: ProvisionSecrets }

// What FederateTenant records on the tenant and hands back to the caller: the org parent OIDC `parentIssuer` and its realm
// (`org-<clientId>`), the tenant's `brokerClientId`, and the operator `groups` (org-admin + this tenant's per-tenant admin
// group) that map to the tenant `admin` role — everything an OIDC login journey needs to drive and assert federated login.
// `alreadyFederated` is true when the tenant already held a link (idempotent re-run). The broker SECRET is never returned:
// it is sealed and reaches the hive only through the signed ParentLinkGrant, exactly as the new-tenant path keeps it.
export type FederationResult = { parentIssuer: string; parentRealm: string; brokerClientId: string; operatorGroups: string[]; operatorGroupsClaim?: string; parentCa?: string; alreadyFederated: boolean }

export type ProvisionRollback = { rolledBack: readonly string[]; residue: readonly string[] }

/** Raised when provisioning failed mid-sequence. The message is a fixed safe label; it never carries secrets or the cause's message. */
export class ProvisionFailedError extends Error
{
    private static readonly ErrorName = 'ProvisionFailedError'
    private static readonly Label = 'provisioning failed; cause: '

    public readonly rollback: ProvisionRollback

    public constructor(rollback: ProvisionRollback, causeLabel: string)
    {
        super(ProvisionFailedError.Label + causeLabel)
        this.name = ProvisionFailedError.ErrorName
        this.rollback = rollback
    }
}

/** Which creation steps have completed, so rollback undoes exactly those. */
class CompletedSteps
{
    public tenantAttempted = false
    public tenant = false
    public hive = false
    public brokerClient = false
    public brokerSecret = false
}

export class ProvisioningOrchestrator
{
    private static readonly TenantPrefix = 'tenant:'
    private static readonly HivePrefix = 'hive:'
    private static readonly IdpRealmPrefix = 'idp-realm:'
    private static readonly BrokerClientPrefix = 'broker-client:'
    private static readonly BrokerSecretPrefix = 'broker-secret:'
    /** The sealed-secret-store ref the tenant's broker secret is kept under; the tenant record holds this ref, never the secret. */
    private static readonly BrokerSecretRefPrefix = 'broker-clients/'
    private static readonly UnknownCause = 'UnknownError'

    // `parentIdp` is the parent-IdP provisioning seam and `credentials` the sealed secret store its broker secret is kept in;
    // both undefined (the default) means the seam is off and provisioning behaves exactly as before: no org parent realm is
    // provisioned, no broker client is registered, no parent link is persisted, and nothing new is rolled back.
    public constructor(
        private readonly directory: PlatformDirectory,
        private readonly provisioning: TenantProvisioningService,
        private readonly entitlements: OperatorEntitlementGate = OperatorEntitlementGate.DenyAll(),
        private readonly parentIdp?: IParentIdpProvisioner,
        private readonly credentials?: ISealedSecrets
    )
    {
    }

    /** The sealed-secret-store ref the given tenant's broker secret is kept under. */
    public static BrokerSecretRefOf(tenantId: string): string
    {
        return ProvisioningOrchestrator.BrokerSecretRefPrefix + tenantId
    }

    public async Provision(input: ProvisionInput): Promise<ProvisionResult>
    {
        this.PreValidate(input)
        const operations = input.tenant.existing === true ? [EntitledOperation.EnrolHive] : [EntitledOperation.CreateTenant, EntitledOperation.EnrolHive]
        return await this.entitlements.Run({ ClientId: input.client.id, TenantId: input.tenant.id }, operations, () => this.ProvisionAllowed(input))
    }

    private async ProvisionAllowed(input: ProvisionInput): Promise<ProvisionResult>
    {
        const completed = new CompletedSteps()
        try
        {
            const client = this.directory.GetClient(input.client.id) as ClientRecord
            const { tenant, secrets } = await this.TenantFor(input, completed)
            // The org parent realm and the tenant's broker client belong to the tenant realm's federation, so they are
            // provisioned right after the tenant and before the hive: a later failure (the hive) then rolls the broker
            // client back (the org realm is org-scoped and idempotent, so it is kept).
            const brokerSecrets = await this.ProvisionParentLink(input, client, completed)
            const hive = await this.directory.CreateHive({
                id: input.hive.id,
                tenantId: input.tenant.id,
                displayName: input.hive.displayName,
                cluster: input.hive.cluster,
                registry: input.hive.registry,
                trustRootRef: input.hive.trustRootRef,
                tags: input.tags
            })
            completed.hive = true
            return { client, tenant, hive, secrets: { ...secrets, ...brokerSecrets } }
        }
        catch (e)
        {
            const rollback = await this.Rollback(input, completed)
            throw new ProvisionFailedError(rollback, this.CauseLabel(e))
        }
    }

    // Provisions the tenant with its first Owner, or returns the existing one
    // (no Owner secrets then; rollback never touches it).
    private async TenantFor(input: ProvisionInput, completed: CompletedSteps): Promise<{ tenant: TenantRecord; secrets: ProvisionSecrets }>
    {
        if (input.tenant.existing === true)
        {
            return { tenant: this.directory.GetTenant(input.tenant.id) as TenantRecord, secrets: {} }
        }
        completed.tenantAttempted = true
        const provisioned = await this.provisioning.Provision({
            id: input.tenant.id,
            clientId: input.client.id,
            displayName: input.tenant.displayName,
            ownerEmail: input.tenant.ownerEmail,
            createdBy: input.createdBy,
            tags: input.tags
        })
        completed.tenant = true
        return {
            tenant: provisioned.record,
            secrets: { ownerEmail: provisioned.record.ownerEmail ?? input.tenant.ownerEmail, ownerPassword: provisioned.ownerPassword }
        }
    }

    /**
     * Federates an EXISTING tenant against the control plane's configured org parent — the governed path for a tenant that
     * was created hosted (create + placement), which the new-tenant Provision federation above never reached, so its realm
     * came up local-only and human (federated) login could not work. Uses the SAME configured seam Provision uses for a new
     * tenant; it is not a per-call parent target.
     *
     * Idempotent: a tenant that already holds a parent link keeps it and its recorded federation is returned unchanged
     * (`alreadyFederated`), never re-registering the broker client or re-minting its secret. Returns undefined when no parent
     * seam is configured, so the caller can answer that the control plane cannot federate.
     *
     * Runs BEFORE the tenant is placed, when no hive exists yet: Register can then set only a PROVISIONAL broker redirect
     * (keyed by the tenant id), which BrokerRedirectUpdater corrects to the real serving host once the hive that serves the
     * tenant enrols — the same correction the new-tenant path already depends on.
     */
    public async FederateTenant(tenantId: string): Promise<FederationResult | undefined>
    {
        const tenant = this.directory.GetTenant(tenantId)
        if (tenant === undefined)
        {
            throw new UnknownTenantError(tenantId)
        }
        if (tenant.parentIssuer !== undefined && tenant.brokerClientId !== undefined)
        {
            return {
                parentIssuer: tenant.parentIssuer,
                parentRealm: OrgParentRealm.RealmIdOf(tenant.clientId),
                brokerClientId: tenant.brokerClientId,
                operatorGroups: tenant.operatorGroups ?? [],
                operatorGroupsClaim: tenant.operatorGroupsClaim,
                ...(tenant.parentCa === undefined ? {} : { parentCa: tenant.parentCa }),
                alreadyFederated: true
            }
        }
        if (this.parentIdp === undefined || this.credentials === undefined)
        {
            return undefined
        }
        const client = this.directory.GetClient(tenant.clientId)
        if (client === undefined)
        {
            throw new UnknownClientError(tenant.clientId)
        }
        await this.parentIdp.EnsureOrgRealm(tenant.clientId, client.displayName)
        // No hive yet: Register's provisional redirect is keyed by the tenant id and corrected at enrolment (see above).
        const link = await this.parentIdp.Register(tenant.clientId, tenantId, tenantId)
        const secretRef = ProvisioningOrchestrator.BrokerSecretRefOf(tenantId)
        await this.credentials.Put(secretRef, Buffer.from(link.secret, 'utf8'))
        await this.directory.SetTenantParentLink(tenantId, {
            parentIssuer: link.issuer,
            brokerClientId: link.clientId,
            brokerSecretRef: secretRef,
            operatorGroups: link.groups,
            operatorGroupsClaim: link.groupsClaim,
            ...(link.ca === undefined ? {} : { parentCa: link.ca })
        })
        return {
            parentIssuer: link.issuer,
            parentRealm: OrgParentRealm.RealmIdOf(tenant.clientId),
            brokerClientId: link.clientId,
            operatorGroups: link.groups,
            operatorGroupsClaim: link.groupsClaim,
            ...(link.ca === undefined ? {} : { parentCa: link.ca }),
            alreadyFederated: false
        }
    }

    // Provisions the org's parent realm (keyed by its client id) and registers the tenant's broker client at the parent, so
    // the tenant realm can delegate human login (federated-parent IdP). Only for a NEW tenant (an existing tenant already has
    // its realm and broker client) and only when the seam is configured. EnsureOrgRealm is idempotent and org-scoped (shared
    // by all the org's tenants), so it is never rolled back for one tenant. The minted broker credential rides back in the
    // secrets for the enrolment seeder to deliver to the hive; on any later failure the broker client is deregistered in
    // Rollback.
    private async ProvisionParentLink(input: ProvisionInput, client: ClientRecord, completed: CompletedSteps): Promise<ProvisionSecrets>
    {
        const parentIdp = input.parentIdp ?? this.parentIdp
        if (parentIdp === undefined || this.credentials === undefined || input.tenant.existing === true)
        {
            return {}
        }
        await parentIdp.EnsureOrgRealm(input.client.id, client.displayName)
        const link = await parentIdp.Register(input.client.id, input.tenant.id, input.hive.id)
        completed.brokerClient = true
        // Seal the broker secret into the store and record the link on the tenant (the ref, never the secret). The hive reads
        // the secret later through a signed ParentLinkGrant; it never travels in this provision response.
        const secretRef = ProvisioningOrchestrator.BrokerSecretRefOf(input.tenant.id)
        await this.credentials.Put(secretRef, Buffer.from(link.secret, 'utf8'))
        completed.brokerSecret = true
        await this.directory.SetTenantParentLink(input.tenant.id, {
            parentIssuer: link.issuer,
            brokerClientId: link.clientId,
            brokerSecretRef: secretRef,
            operatorGroups: link.groups,
            operatorGroupsClaim: link.groupsClaim,
            ...(link.ca === undefined ? {} : { parentCa: link.ca })
        })
        return { brokerClientId: link.clientId, brokerRedirectUri: link.redirectUri }
    }

    // Read-only: every new id is free, every existing reference resolves, and
    // an existing tenant belongs to the chosen client. Nothing is written on failure.
    private PreValidate(input: ProvisionInput): void
    {
        RecordId.Validate(input.client.id)
        RecordId.Validate(input.tenant.id)
        RecordId.Validate(input.hive.id)
        K8sManifestBuilder.AssertValidHiveId(input.hive.id)
        if (this.directory.GetClient(input.client.id) === undefined)
        {
            throw new UnknownClientError(input.client.id)
        }
        const tenant = this.directory.GetTenant(input.tenant.id)
        if (input.tenant.existing === true)
        {
            if (tenant === undefined)
            {
                throw new UnknownTenantError(input.tenant.id)
            }
            if (tenant.clientId !== input.client.id)
            {
                throw new TenantClientMismatchError(input.tenant.id, input.client.id)
            }
        }
        else if (tenant !== undefined)
        {
            throw new RecordExistsError(RecordKind.Tenant, input.tenant.id)
        }
        if (this.directory.GetHive(input.hive.id) !== undefined)
        {
            throw new RecordExistsError(RecordKind.Hive, input.hive.id)
        }
    }

    private async Rollback(input: ProvisionInput, completed: CompletedSteps): Promise<ProvisionRollback>
    {
        const rolledBack: string[] = []
        const residue: string[] = []
        if (completed.hive)
        {
            await this.Compensate(ProvisioningOrchestrator.HivePrefix + input.hive.id, () => this.directory.DeleteHive(input.hive.id), rolledBack, residue)
        }
        if (completed.brokerSecret && this.credentials !== undefined)
        {
            const credentials = this.credentials
            await this.Compensate(ProvisioningOrchestrator.BrokerSecretPrefix + input.tenant.id, () => credentials.Delete(ProvisioningOrchestrator.BrokerSecretRefOf(input.tenant.id)), rolledBack, residue)
        }
        const parentIdp = input.parentIdp ?? this.parentIdp
        if (completed.brokerClient && parentIdp !== undefined)
        {
            await this.Compensate(ProvisioningOrchestrator.BrokerClientPrefix + input.tenant.id, () => parentIdp.Deregister(input.client.id, input.tenant.id), rolledBack, residue)
        }
        if (completed.tenant)
        {
            await this.Compensate(ProvisioningOrchestrator.TenantPrefix + input.tenant.id, () => this.DeleteTenantAndAccounts(input.tenant.id), rolledBack, residue)
        }
        if (completed.tenantAttempted)
        {
            residue.push(ProvisioningOrchestrator.IdpRealmPrefix + input.tenant.id)
        }
        return { rolledBack, residue }
    }

    /** Rolls a provisioned tenant back: its record, then its entries in the email-discovery index. */
    private async DeleteTenantAndAccounts(tenantId: string): Promise<void>
    {
        await this.directory.DeleteTenant(tenantId)
        await this.provisioning.ForgetTenant(tenantId)
    }

    private async Compensate(label: string, action: () => Promise<void>, rolledBack: string[], residue: string[]): Promise<void>
    {
        try
        {
            await action()
            rolledBack.push(label)
        }
        catch
        {
            residue.push(label)
        }
    }

    private CauseLabel(e: unknown): string
    {
        return e instanceof Error ? e.name : ProvisioningOrchestrator.UnknownCause
    }
}
