import * as https from 'node:https';
import * as tls from 'node:tls';

/** Non-2xx reply from the IdP admin API. Carries only status + server error code, never request data. */
export class IdpAdminError extends Error
{
    private static readonly Prefix = 'IdP admin request failed with status ';
    private static readonly ErrorName = 'IdpAdminError';
    private static readonly SafeCode = /^[\w.-]+$/;
    private static readonly CodeSeparator = ': ';

    public static IsSafe(code: string): boolean
    {
        return IdpAdminError.SafeCode.test(code);
    }

    public constructor(public readonly Status: number, public readonly Code?: string)
    {
        super(IdpAdminError.Prefix + Status + (Code === undefined ? '' : IdpAdminError.CodeSeparator + Code));
        this.name = IdpAdminError.ErrorName;
    }
}

/** Network-level failure (refused, timeout, reset). Carries only a fixed label and the Node error code. */
export class IdpAdminTransportError extends Error
{
    private static readonly Label = 'IdP admin transport failure';
    private static readonly ErrorName = 'IdpAdminTransportError';
    private static readonly Separator = ': ';
    private static readonly UnknownCode = 'UNKNOWN';

    public constructor(public readonly Code: string)
    {
        super(IdpAdminTransportError.Label + IdpAdminTransportError.Separator + Code);
        this.name = IdpAdminTransportError.ErrorName;
    }

    public static From(err: unknown): IdpAdminTransportError
    {
        const code = (err as { code?: unknown } | null)?.code;
        return new IdpAdminTransportError(typeof code === 'string' && /^[\w]+$/.test(code) ? code : IdpAdminTransportError.UnknownCode);
    }
}

export interface IdpAdminAccount
{
    email: string;
    principalId: string;
    displayName: string;
    password: string;
}

export interface IdpAdminClientRegistration
{
    clientId: string;
    redirectUris: readonly string[];
    secret: string;
}

/** A service-account (machine) client registration: a public JWK (ES256 on P-256, or RS256) the realm trusts for the
 *  client's `private_key_jwt` assertions. No secret — the client holds its own private key. */
export interface IdpServiceAccountRegistration
{
    clientId: string;
    jwk: Record<string, unknown>;
}

/** The kinds of realm role-mapping member the IdP admin API accepts. */
export enum IdpRoleMemberKind
{
    Account = 'account',
    SourceUser = 'source-user',
    SourceGroup = 'source-group',
}

/** A realm role mapping: the realm role a member is granted. `source` is the source id for the federated kinds (omitted for `account`). */
export interface IdpRoleMapping
{
    role: string;
    member: { kind: IdpRoleMemberKind; source?: string; value: string };
}

export interface IdpAdminClientOptions
{
    baseUrl: string;
    adminToken: string;
    ca: string | Buffer;
}

/** Typed HTTPS client for the IdP `/_admin/` provisioning API; trusts the public roots plus the supplied CA (see TrustBundle). */
export class IdpAdminClient
{
    private static readonly RealmsPath = '/_admin/realms/';
    private static readonly AccountsSuffix = '/accounts';
    private static readonly ClientsSuffix = '/clients';
    private static readonly ServiceAccountsSuffix = '/service-accounts';
    private static readonly JwkField = 'jwk';
    private static readonly GroupsSuffix = '/groups';
    private static readonly GroupMembersSuffix = '/group-members';
    private static readonly GroupField = 'group';
    private static readonly PrincipalIdField = 'principalId';
    private static readonly DisableSuffix = '/disable';
    private static readonly EnableSuffix = '/enable';
    private static readonly PasswordSuffix = '/password';
    private static readonly SourcesSuffix = '/sources/';
    private static readonly SecretsSuffix = '/secrets/';
    private static readonly MappingsSuffix = '/role-mappings';
    private static readonly RoleField = 'role';
    private static readonly MemberField = 'member';
    private static readonly KindField = 'kind';
    private static readonly SourceField = 'source';
    private static readonly ValueField = 'value';
    private static readonly SecretValueField = 'value';
    private static readonly PutMethod = 'PUT';
    private static readonly PostMethod = 'POST';
    private static readonly DeleteMethod = 'DELETE';
    private static readonly PathSeparator = '/';
    private static readonly AuthorizationHeader = 'Authorization';
    private static readonly ContentTypeHeader = 'Content-Type';
    private static readonly ContentLengthHeader = 'Content-Length';
    private static readonly BearerPrefix = 'Bearer ';
    private static readonly JsonType = 'application/json';
    private static readonly Utf8 = 'utf8';
    private static readonly ErrorField = 'error';
    private static readonly OkMin = 200;
    private static readonly OkMax = 300;
    private static readonly DefaultPort = 443;
    private static readonly TimeoutMs = 10000;
    private static readonly TimeoutCode = 'ETIMEDOUT';

    private readonly agent: https.Agent;
    private readonly base: URL;

    public constructor(private readonly opts: IdpAdminClientOptions)
    {
        this.agent = new https.Agent({ ca: IdpAdminClient.TrustBundle(opts.ca) });
        this.base = new URL(opts.baseUrl);
    }

    /** TLS trust for admin calls: the public roots — so a Let's Encrypt-fronted host (a hosted hive's
     *  `<label>-idp.<zone>`, which the edge fronts with a public cert) validates — plus the supplied private CA,
     *  so an internal engine-CA host still validates. Hostname verification always applies, so adding the public
     *  roots does not weaken trust of either host; it only lets the client reach a publicly-fronted admin URL. */
    private static TrustBundle(ca: string | Buffer): ReadonlyArray<string | Buffer>
    {
        const roots = tls.rootCertificates;
        const supplied = typeof ca === 'string' ? ca.length > 0 : ca.byteLength > 0;
        return supplied ? [...roots, ca] : [...roots];
    }

    public async EnsureRealm(tenantId: string, displayName: string): Promise<void>
    {
        await this.Request(IdpAdminClient.PutMethod, this.RealmPath(tenantId), { displayName });
    }

    public async SeedAccount(tenantId: string, account: IdpAdminAccount): Promise<void>
    {
        await this.Request(IdpAdminClient.PostMethod, this.RealmPath(tenantId) + IdpAdminClient.AccountsSuffix,
            { email: account.email, principalId: account.principalId, displayName: account.displayName, password: account.password });
    }

    /** Replaces an account's password; IdpAdminError 404 `unknown_account` when the realm has no such principal. */
    public async ResetPassword(tenantId: string, principalId: string, password: string): Promise<void>
    {
        await this.Request(IdpAdminClient.PostMethod,
            this.RealmPath(tenantId) + IdpAdminClient.AccountsSuffix + IdpAdminClient.PathSeparator + encodeURIComponent(principalId) + IdpAdminClient.PasswordSuffix,
            { password });
    }

    public async RegisterClient(tenantId: string, client: IdpAdminClientRegistration): Promise<void>
    {
        await this.Request(IdpAdminClient.PostMethod, this.RealmPath(tenantId) + IdpAdminClient.ClientsSuffix,
            { clientId: client.clientId, redirectUris: client.redirectUris, secret: client.secret });
    }

    public async DeregisterClient(tenantId: string, clientId: string): Promise<void>
    {
        await this.Request(IdpAdminClient.DeleteMethod,
            this.RealmPath(tenantId) + IdpAdminClient.ClientsSuffix + IdpAdminClient.PathSeparator + encodeURIComponent(clientId));
    }

    /**
     * Registers a service-account (machine) client in a realm: a secret-less client that authenticates by `private_key_jwt`
     * with the supplied public JWK (for the `client_credentials` grant). IdpAdminError 409 `client_exists` when the id is
     * taken, `reserved_client` for a seeded id, 400 for a malformed id or key. The realm id is the tenant id.
     */
    public async RegisterServiceAccount(realmId: string, account: IdpServiceAccountRegistration): Promise<void>
    {
        await this.Request(IdpAdminClient.PostMethod, this.RealmPath(realmId) + IdpAdminClient.ServiceAccountsSuffix,
            { clientId: account.clientId, [IdpAdminClient.JwkField]: account.jwk });
    }

    /** Creates a realm's local group (federated-parent IdP: the operator group a tenant realm maps to `admin`). Idempotent. */
    public async EnsureGroup(realmId: string, group: string): Promise<void>
    {
        await this.Request(IdpAdminClient.PostMethod, this.RealmPath(realmId) + IdpAdminClient.GroupsSuffix, { [IdpAdminClient.GroupField]: group });
    }

    /** Removes a realm's local group and its members (federated-parent IdP teardown). Idempotent: an absent group is not an error. */
    public async RemoveGroup(realmId: string, group: string): Promise<void>
    {
        await this.Request(IdpAdminClient.DeleteMethod, this.RealmPath(realmId) + IdpAdminClient.GroupsSuffix, { [IdpAdminClient.GroupField]: group });
    }

    /** Adds a realm account to a local group; IdpAdminError 404 `unknown_group` when the group does not exist. Idempotent. */
    public async AddGroupMember(realmId: string, group: string, principalId: string): Promise<void>
    {
        await this.Request(IdpAdminClient.PostMethod, this.RealmPath(realmId) + IdpAdminClient.GroupMembersSuffix,
            { [IdpAdminClient.GroupField]: group, [IdpAdminClient.PrincipalIdField]: principalId });
    }

    /** Removes a realm account from a local group. Idempotent: a non-member is not an error. */
    public async RemoveGroupMember(realmId: string, group: string, principalId: string): Promise<void>
    {
        await this.Request(IdpAdminClient.DeleteMethod, this.RealmPath(realmId) + IdpAdminClient.GroupMembersSuffix,
            { [IdpAdminClient.GroupField]: group, [IdpAdminClient.PrincipalIdField]: principalId });
    }

    /** Disables or enables a realm account; a disabled account's SSO sessions and refresh tokens end. IdpAdminError 404 `unknown_account` when the realm has no such principal. */
    public async SetAccountDisabled(realmId: string, principalId: string, disabled: boolean): Promise<void>
    {
        const suffix = disabled ? IdpAdminClient.DisableSuffix : IdpAdminClient.EnableSuffix;
        await this.Request(IdpAdminClient.PostMethod,
            this.RealmPath(realmId) + IdpAdminClient.AccountsSuffix + IdpAdminClient.PathSeparator + encodeURIComponent(principalId) + suffix);
    }

    /**
     * Sets a realm's identity source live (no restart): the body is that source's settings, with a `secret:realm/<name>`
     * reference for each secret (its value set first with PutSecret). IdpAdminError 400 `invalid_source` when the settings
     * do not validate, 409 `realm_file_configured` for a file-configured realm, 404 for an unknown realm.
     */
    public async ConfigureSource(realmId: string, kind: string, settings: Record<string, unknown>): Promise<void>
    {
        await this.Request(IdpAdminClient.PutMethod,
            this.RealmPath(realmId) + IdpAdminClient.SourcesSuffix + encodeURIComponent(kind), settings);
    }

    /** Stores a realm secret (referenced `secret:realm/<name>` in the realm's source settings). */
    public async PutSecret(realmId: string, name: string, value: string): Promise<void>
    {
        await this.Request(IdpAdminClient.PutMethod,
            this.RealmPath(realmId) + IdpAdminClient.SecretsSuffix + encodeURIComponent(name), { [IdpAdminClient.SecretValueField]: value });
    }

    /**
     * Grants a realm role to a member (the client side of the IdP's `POST …/role-mappings`). Idempotent: a mapping the
     * realm already holds is accepted and left as it is. Used to map the tenant Owner's local account to the `admin` role.
     */
    public async AddRoleMapping(tenantId: string, mapping: IdpRoleMapping): Promise<void>
    {
        await this.Request(IdpAdminClient.PostMethod, this.RealmPath(tenantId) + IdpAdminClient.MappingsSuffix, {
            [IdpAdminClient.RoleField]: mapping.role,
            [IdpAdminClient.MemberField]: {
                [IdpAdminClient.KindField]: mapping.member.kind,
                [IdpAdminClient.SourceField]: mapping.member.source,
                [IdpAdminClient.ValueField]: mapping.member.value,
            },
        });
    }

    private RealmPath(tenantId: string): string
    {
        return IdpAdminClient.RealmsPath + encodeURIComponent(tenantId);
    }

    private Request(method: string, urlPath: string, body?: unknown): Promise<void>
    {
        const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), IdpAdminClient.Utf8);
        const headers: Record<string, string | number> = { [IdpAdminClient.AuthorizationHeader]: IdpAdminClient.BearerPrefix + this.opts.adminToken };
        if (payload !== undefined)
        {
            headers[IdpAdminClient.ContentTypeHeader] = IdpAdminClient.JsonType;
            headers[IdpAdminClient.ContentLengthHeader] = payload.length;
        }
        return new Promise<void>((resolve, reject) =>
        {
            const req = https.request({
                agent: this.agent,
                host: this.base.hostname,
                port: Number(this.base.port) || IdpAdminClient.DefaultPort,
                path: urlPath,
                method,
                headers
            }, res =>
            {
                const chunks: Buffer[] = [];
                res.on('data', (c: Buffer) => chunks.push(c));
                res.on('end', () =>
                {
                    const status = res.statusCode ?? 0;
                    if (status >= IdpAdminClient.OkMin && status < IdpAdminClient.OkMax)
                    {
                        resolve();
                        return;
                    }
                    reject(new IdpAdminError(status, IdpAdminClient.ParseCode(Buffer.concat(chunks).toString(IdpAdminClient.Utf8))));
                });
                res.on('error', err => reject(IdpAdminTransportError.From(err)));
            });
            req.setTimeout(IdpAdminClient.TimeoutMs, () =>
            {
                req.destroy();
                reject(new IdpAdminTransportError(IdpAdminClient.TimeoutCode));
            });
            req.on('error', err => reject(IdpAdminTransportError.From(err)));
            if (payload === undefined)
            {
                req.end();
            }
            else
            {
                req.end(payload);
            }
        });
    }

    private static ParseCode(text: string): string | undefined
    {
        try
        {
            const parsed: unknown = JSON.parse(text);
            if (typeof parsed === 'object' && parsed !== null)
            {
                const code = (parsed as Record<string, unknown>)[IdpAdminClient.ErrorField];
                return typeof code === 'string' && IdpAdminError.IsSafe(code) ? code : undefined;
            }
        }
        catch
        {
            return undefined;
        }
        return undefined;
    }
}
