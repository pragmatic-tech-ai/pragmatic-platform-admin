import { CustomerApiError, CustomerErrorCode } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { LedgerApiClient, LedgerApiError, LedgerApiLink, LedgerErrorCode, RegisterTenantRequest } from '@pragmatic-tech-ai/pragmatic-ledger-contract'

/** Opens a tenant's commercial record in the clients ledger when the console creates the tenant (D1). */
export interface ILedgerTenants
{
    /** Registers the tenant under its client; idempotent. Refuses with a customer error the console understands. */
    Register(clientId: string, tenantId: string, displayName: string): Promise<void>
}

/**
 * The console's client for the ledger's register-tenant mesh operation. The call carries only the link bearer, never a
 * customer token: the console is a trusted mesh peer, not a signed-in customer. A ledger refusal is translated to the
 * console's own customer error so it surfaces like any other create-tenant refusal.
 */
export class LedgerTenantClient implements ILedgerTenants
{
    /** Logged at start-up when the link is off: a created tenant is then not registered in the ledger. */
    public static readonly OffWarning = '[platform-admin] the clients ledger link is off (PRAGMATIC_ADMIN_LEDGER_BASE_URL / _SECRET_FILE unset): created tenants are not registered in the ledger.'
    /** A taken tenant id is a customer-visible conflict and a malformed id an invalid request; any other ledger failure
     *  (unknown client, unreachable) is an upstream problem the request cannot fix, so it reads as unavailable. */
    private static readonly Refusals: ReadonlyMap<LedgerErrorCode, CustomerErrorCode> = new Map<LedgerErrorCode, CustomerErrorCode>([
        [LedgerErrorCode.TenantTaken, CustomerErrorCode.TenantTaken],
        [LedgerErrorCode.InvalidRequest, CustomerErrorCode.InvalidRequest],
    ])

    public constructor(private readonly client: LedgerApiClient)
    {
    }

    /** Builds a client from the ledger's base URL and the file holding the shared register-tenant link secret. */
    public static Of(baseUrl: string, secretFile: string): LedgerTenantClient
    {
        return new LedgerTenantClient(new LedgerApiClient(baseUrl, LedgerApiLink.CredentialFromFile(secretFile)))
    }

    public async Register(clientId: string, tenantId: string, displayName: string): Promise<void>
    {
        try
        {
            await this.client.RegisterTenant(new RegisterTenantRequest(clientId, tenantId, displayName))
        }
        catch (err)
        {
            throw LedgerTenantClient.Refusal(err)
        }
    }

    private static Refusal(err: unknown): unknown
    {
        if (err instanceof LedgerApiError)
        {
            return new CustomerApiError(LedgerTenantClient.Refusals.get(err.LedgerCode) ?? CustomerErrorCode.Unavailable)
        }
        return err
    }
}
