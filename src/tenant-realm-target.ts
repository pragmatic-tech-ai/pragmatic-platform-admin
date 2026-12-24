import { IdpAdminClient, type IdpAdminClientRegistration, type IdpServiceAccountRegistration, type IdpRoleMapping } from './tenant-plane/index.js'
import { ParentTarget, ParentTargetPolicy } from './parent-idp-target.js'
import { ParentIdpSettings } from './parent-idp-settings.js'

/** The narrow tenant-realm admin surface the login-client, owner-password and runner-mint actions need: register /
 *  deregister a confidential OIDC client in a realm, reset a realm account's password, register a service-account
 *  (machine) client, and grant a realm role (realm id = the tenant id). `IdpAdminClient` satisfies it structurally. */
export interface ITenantRealmClient
{
    RegisterClient(realmId: string, client: IdpAdminClientRegistration): Promise<void>
    DeregisterClient(realmId: string, clientId: string): Promise<void>
    ResetPassword(realmId: string, principalId: string, password: string): Promise<void>
    RegisterServiceAccount(realmId: string, account: IdpServiceAccountRegistration): Promise<void>
    AddRoleMapping(realmId: string, mapping: IdpRoleMapping): Promise<void>
}

/**
 * The per-call tenant-realm admin seam (federated-login e2e, test login clients). The frontdoor control plane holds NO
 * tenant realm admin token — a tenant's realm lives on its own hive IdP, whose `/_admin` is reachable only with that
 * realm's admin token, minted on the hive. So a tenant-realm action (register / deregister a confidential OIDC login
 * client in a tenant realm) always carries an explicit target the on-hive harness supplies: the tenant hive IdP's
 * `/_admin` URL, the realm admin token and the hive CA — exactly the per-call parent-target shape (`ParentTarget`),
 * reused so the same validation, masking and production-host guard apply.
 *
 * Two safety invariants, the same as the per-call parent target:
 *  1. a target is barred from a production parent host (`Policy.IsProduction`), so this can never write into the
 *     production parent realm;
 *  2. the action is accepted only for a disposable tenant, per capability — a churn action (register a login client)
 *     needs `temporary`, a delete action (deregister one) needs `teardown`, and never `production`. The handler checks the
 *     tenant's tags (`ParentTargetPolicy.AllowsTag`) and the gate folds the same tags into the ceiling.
 * The realm a login client is registered in is the tenant realm, whose id equals the tenant id.
 */
export class TenantRealmTargets
{
    public constructor(
        public readonly Policy: ParentTargetPolicy,
        private readonly build: (target: ParentTarget) => ITenantRealmClient)
    {
    }

    /** The seam over the process environment: production parent hosts from the configuration, a CA-pinned admin client per target. */
    public static FromEnvironment(env: NodeJS.ProcessEnv): TenantRealmTargets
    {
        return new TenantRealmTargets(
            new ParentTargetPolicy(ParentIdpSettings.ProductionUrlsOf(env)),
            target => new IdpAdminClient({ baseUrl: target.AdminUrl, adminToken: target.AdminToken, ca: target.Ca }))
    }

    /** An admin client for the supplied tenant hive IdP target (realm id = the tenant id). */
    public Client(target: ParentTarget): ITenantRealmClient
    {
        return this.build(target)
    }
}
