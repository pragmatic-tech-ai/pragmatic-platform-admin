import { SettingType, type ComponentDescriptor, ComponentDeclarations, type ComponentDeclaration } from '@pragmatic-tech-ai/pragmatic-component'
import { OperatorRoleClaims } from './operator-sessions.js'
import { PlatformSealingKey } from './hosts/platform-sealing-key.js'
import { OperatorOidcSettings } from './operator-sign-in/operator-oidc-settings.js'
import { PlatformAdminApprovalMail } from './platform-admin-approval-mail.js'
import { ParentIdpSettings } from './parent-idp-settings.js'

/**
 * The component descriptor of the platform admin image (ControlPlaneServer in the admin role): what `ControlPlaneServer.Main`
 * and the readers it composes (operator options, key stores, infrastructure target, internal API, release catalogue, the
 * co-hosted tenant plane) read. Declares the platform admin console's operator roles (`OperatorRole`). Stores in Postgres (A5).
 */
export class PlatformAdminComponent
{
    public static readonly Name = 'pragmatic-platform-admin'
    /** The descriptor version: this application's package version (the release test pins it to package.json). */
    public static readonly Version = '0.1.63'

    private static readonly Declaration: ComponentDeclaration = {
        name: PlatformAdminComponent.Name,
        version: PlatformAdminComponent.Version,
        options: [
            {
                name: 'core',
                description: 'The operator listener, state folder, operator bootstrap, keys and infrastructure target.',
                settings: [
                    { name: 'port', type: SettingType.Integer, source: 'PRAGMATIC_ADMIN_PORT', default: 7000, description: 'Port of the operator listener.' },
                    { name: 'bind', type: SettingType.String, source: 'PRAGMATIC_ADMIN_BIND', default: '127.0.0.1', description: 'Address of the operator listener (an IP address or localhost).' },
                    { name: 'databaseUrl', type: SettingType.String, source: 'PRAGMATIC_ADMIN_DATABASE_URL_FILE', required: true, secret: true, description: 'The URL of the own Postgres database of the console, where every record lives (a mounted secret file).' },
                    { name: 'dataRoot', type: SettingType.String, source: 'PRAGMATIC_ADMIN_DATA_ROOT', description: 'The state folder of what stays on files: public keys, the development CA, environment bundles (defaults to data beside the control plane).' },
                    { name: 'portalDir', type: SettingType.String, source: 'PRAGMATIC_ADMIN_PORTAL_DIR', description: 'The operator portal bundle (defaults to the shipped admin/portal/dist).' },
                    { name: 'allowedHosts', type: SettingType.List, source: 'PRAGMATIC_ADMIN_ALLOWED_HOSTS', description: 'Host names the operator listener answers (comma-separated).' },
                    { name: 'secureCookie', type: SettingType.Boolean, source: 'PRAGMATIC_ADMIN_SECURE_COOKIE', default: false, description: 'Whether operator session cookies are Secure.' },
                    { name: 'trustedProxy', type: SettingType.Boolean, source: 'PRAGMATIC_ADMIN_TRUSTED_PROXY', default: false, description: 'Whether the operator listener sits behind a trusted proxy (x-forwarded-for is then the client).' },
                    { name: 'operatorEmail', type: SettingType.String, source: 'PRAGMATIC_ADMIN_OPERATOR_EMAIL', default: 'admin@control-plane.test', description: 'Email of the first operator, created on a fresh start.' },
                    { name: 'operatorPassword', type: SettingType.String, source: 'PRAGMATIC_ADMIN_OPERATOR_PASSWORD_FILE', secret: true, description: 'Password of the first operator (a mounted secret file; PRAGMATIC_ADMIN_OPERATOR_PASSWORD may hold it instead, never both).' },
                    { name: 'masterKey', type: SettingType.String, source: 'PRAGMATIC_ADMIN_MASTER_KEY_FILE', secret: true, description: 'The 32-byte master key sealing the secrets the console keeps in its database (a mounted secret file; defaults to master.key in the state folder).' },
                    { name: 'signingKeyRef', type: SettingType.String, source: 'PRAGMATIC_ADMIN_SIGNING_KEY_REF', description: 'The platform image signing key reference (the generated platform key when unset).' },
                    { name: 'signingKey', type: SettingType.String, source: 'PRAGMATIC_ADMIN_SIGNING_KEY_FILE', secret: true, description: 'The platform signing key (a mounted secret file; the key store in the state folder when unset).' },
                    { name: 'infraTarget', type: SettingType.String, source: 'PRAGMATIC_ADMIN_INFRA_TARGET', default: 'none', description: 'none (the default; takes no infrastructure target) or hosted (registered clusters over the mesh, pushed to over an in-process API client). The pre-C5.3 local (this host\'s Docker and kind) is retired and refused.' },
                    { name: 'sealingKey', type: SettingType.String, source: PlatformSealingKey.EnvVar, secret: true, description: 'The X25519 private key (PKCS#8 PEM) host agents seal cluster credentials to (a mounted secret file); unset, the console takes no hosts.' },
                    { name: 'agentChannelUrl', type: SettingType.Url, source: 'PRAGMATIC_AGENT_CHANNEL_URL', description: 'Public URL of the agent channel that hive install bundles point at.' },
                ],
            },
            {
                name: 'internalApi',
                description: 'The internal API the platform edge calls (off unless enabled).',
                settings: [
                    { name: 'port', type: SettingType.Integer, source: 'PRAGMATIC_ADMIN_INTERNAL_PORT', required: true, description: 'Port of the internal API listener.' },
                    { name: 'bind', type: SettingType.String, source: 'PRAGMATIC_ADMIN_INTERNAL_BIND', default: '127.0.0.1', description: 'Address of the internal API listener (an IP address or localhost).' },
                    { name: 'allowedHosts', type: SettingType.String, source: 'PRAGMATIC_ADMIN_INTERNAL_ALLOWED_HOSTS', description: 'Host names the internal listener answers besides the loopback names and a non-wildcard bind address (comma-separated, e.g. a mesh name).' },
                    { name: 'secret', type: SettingType.String, source: 'PRAGMATIC_INTERNAL_API_SECRET_FILE', required: true, secret: true, description: 'The shared secret the edge authenticates with (a mounted secret file).' },
                ],
            },
            {
                name: 'operatorSignIn',
                description: 'Operator sign-in through the operators\' realm (OIDC), besides the break-glass operator password (off unless the issuer is set).',
                settings: [
                    { name: 'issuer', type: SettingType.Url, source: OperatorOidcSettings.IssuerEnvVar, required: true, description: 'The issuer of the operators\' realm, as its tokens carry it.' },
                    { name: 'discoveryUrl', type: SettingType.Url, source: OperatorOidcSettings.DiscoveryUrlEnvVar, description: 'The realm\'s discovery document (defaults to the issuer\'s well-known document).' },
                    { name: 'clientId', type: SettingType.String, source: OperatorOidcSettings.ClientIdEnvVar, required: true, description: 'The console\'s client id at the realm.' },
                    { name: 'clientSecret', type: SettingType.String, source: OperatorOidcSettings.ClientSecretFileEnvVar, required: true, secret: true, description: 'The console\'s client secret at the realm (a mounted secret file).' },
                    { name: 'caBundleFile', type: SettingType.String, source: OperatorOidcSettings.CaBundleFileEnvVar, description: 'A PEM CA bundle trusted besides the public roots for the realm (a realm on a private CA).' },
                    { name: 'publicUrl', type: SettingType.Url, source: OperatorOidcSettings.PublicUrlEnvVar, required: true, description: 'The console\'s browser-facing origin; the realm sends operators back to <publicUrl>/auth/oidc/callback.' },
                ],
            },
            {
                name: 'entitlements',
                description: 'Entitlement statements from the clients ledger, received on the internal listener (off unless enabled).',
                settings: [
                    { name: 'secret', type: SettingType.String, source: 'PRAGMATIC_ADMIN_ENTITLEMENTS_SECRET_FILE', required: true, secret: true, description: 'The shared secret of the ledger to platform admin console entitlements link (a mounted secret file, at least 32 bytes).' },
                ],
            },
            {
                name: 'customerApi',
                description: 'The customer API the platform edge relays for the personal cabinet, on the internal listener (off unless enabled).',
                settings: [
                    { name: 'secret', type: SettingType.String, source: 'PRAGMATIC_ADMIN_CUSTOMER_API_SECRET_FILE', required: true, secret: true, description: 'The shared secret of the edge to platform admin console customer API link (a mounted secret file, at least 32 bytes).' },
                    { name: 'centralIssuer', type: SettingType.Url, source: 'PRAGMATIC_ADMIN_CENTRAL_ISSUER', default: 'https://login.pragmatic-tech.ai/realms/central', description: 'The issuer of the central login whose tokens name the customer admins.' },
                    { name: 'centralAudience', type: SettingType.String, source: 'PRAGMATIC_ADMIN_CENTRAL_AUDIENCE', default: 'pragmatic-cabinet', description: 'The audience central-login tokens of customer admins must carry (the personal cabinet relays its own ID token).' },
                    { name: 'caBundle', type: SettingType.String, source: 'PRAGMATIC_ADMIN_OIDC_CA_BUNDLE', description: 'A PEM CA bundle trusted for the discovery and keys of the central login (a realm on a private CA).' },
                ],
            },
            {
                name: 'ledger',
                description: 'The clients ledger\'s internal API, which the console calls to open a tenant\'s commercial record when it creates the tenant (off unless enabled).',
                settings: [
                    { name: 'baseUrl', type: SettingType.Url, source: 'PRAGMATIC_ADMIN_LEDGER_BASE_URL', description: 'The base URL of the clients ledger\'s internal API; unset, a created tenant is not registered in the ledger.' },
                    { name: 'secret', type: SettingType.String, source: 'PRAGMATIC_ADMIN_LEDGER_SECRET_FILE', secret: true, description: 'The shared secret of the console to ledger register-tenant link (a mounted secret file, at least 32 bytes).' },
                ],
            },
            {
                name: 'parentIdp',
                description: 'The provisioning seam into the public/parent IdP (federated-parent IdP, T-B2): reaching its mesh-only `/_admin` to register a per-tenant broker client when a tenant is provisioned. Off unless the admin URL is set; a partial configuration refuses the start.',
                settings: [
                    { name: 'adminUrl', type: SettingType.Url, source: ParentIdpSettings.AdminUrlEnvVar, description: 'The parent IdP\'s admin base URL: its mesh-only `/_admin` vhost (https). Unset, the seam is off and provisioning registers no broker client.' },
                    { name: 'adminTokenFile', type: SettingType.String, source: ParentIdpSettings.AdminTokenFileEnvVar, secret: true, description: 'The dedicated admin bearer token the control plane authenticates to the parent `/_admin` with (a mounted secret file), separate from the host-local idp-admin token.' },
                    { name: 'caFile', type: SettingType.String, source: ParentIdpSettings.CaFileEnvVar, description: 'A PEM CA file the parent admin vhost\'s TLS is pinned against (the mesh endpoint\'s private CA).' },
                    { name: 'hiveIdpZone', type: SettingType.String, source: ParentIdpSettings.HiveIdpZoneEnvVar, default: ParentIdpSettings.DefaultHiveIdpZone, description: 'The DNS zone a hive IdP is browser-reachable under (host <hiveId>-idp.<zone>, C5.2), used to build the broker client\'s allowed redirect `https://<hiveId>-idp.<zone>/realms/<tenant>/broker/parent/callback`. Must match where the hive tenant realm serves its broker callback.' },
                    { name: 'publicIssuerBase', type: SettingType.Url, source: ParentIdpSettings.PublicIssuerBaseEnvVar, default: ParentIdpSettings.DefaultPublicIssuerBase, description: 'The parent IdP\'s public (browser-facing) issuer base. Used to build the broker callback an org registers at its hyperscaler when connecting its corporate IdP (`<base>/realms/org-<clientId>/broker/<kind>/callback`, T-B4) and the OIDC issuer delivered to the hive in the parent link (`<base>/realms/org-<clientId>`, T-B5). Not the mesh admin URL.' },
                    { name: 'operatorGroup', type: SettingType.String, source: ParentIdpSettings.OperatorGroupEnvVar, default: ParentIdpSettings.DefaultOperatorGroup, description: 'The org-admin parent-realm group whose members map to the operator role on EVERY tenant of the org, delivered to the hive in the parent link (default `/operators`).' },
                    { name: 'tenantGroupPrefix', type: SettingType.String, source: ParentIdpSettings.TenantGroupPrefixEnvVar, default: ParentIdpSettings.DefaultTenantGroupPrefix, description: 'The prefix of each tenant\'s own per-tenant admin group (`<prefix><tenantId>`), mapped to the operator role only by that tenant\'s realm (two-tier model; default `/tenant-admins/`).' },
                    { name: 'groupsClaim', type: SettingType.String, source: ParentIdpSettings.GroupsClaimEnvVar, description: 'The OIDC claim the parent IdP emits operator groups in, delivered to the hive in the parent link. Optional; unset lets the hive fall back to its default groups claim.' },
                ],
            },
            {
                name: 'hiveDns',
                description: 'The hive subdomains\' DNS (C5.2): the platform publishes the records of <label>.hives.pragmatic-tech.ai and <label>-idp.hives.pragmatic-tech.ai in Cloudflare and answers the ACME DNS-01 challenges of the hives\' own names (off unless enabled).',
                settings: [
                    { name: 'cloudflareToken', type: SettingType.String, source: 'PRAGMATIC_ADMIN_CLOUDFLARE_TOKEN_FILE', required: true, secret: true, description: 'A Cloudflare API token with DNS Write on the hive zone only (a mounted secret file).' },
                    { name: 'hivesZoneId', type: SettingType.String, source: 'PRAGMATIC_ADMIN_HIVES_ZONE_ID', required: true, description: 'The Cloudflare zone id of the hive zone (32 hex digits).' },
                    { name: 'relayAddress', type: SettingType.String, source: 'PRAGMATIC_ADMIN_RELAY_ADDRESS', required: true, description: 'The IP address relayed hive names point at: the frontdoor, where the edge\'s SNI relay answers.' },
                ],
            },
            {
                name: 'approvalEmail',
                description: 'Approval email: when an agent\'s request is queued for approval, the recipients are mailed the action, the agent, when it was submitted and expires, and its console link (never the request). Best effort, after the 202; the Approvals badge and page stay the durable signal. Optional as a group: none set turns it off, a part of it refuses the start.',
                settings: [
                    { name: 'smtpHost', type: SettingType.String, source: PlatformAdminApprovalMail.HostEnvVar, required: true, description: 'The SMTP relay\'s host name or IPv4 address.' },
                    { name: 'smtpPort', type: SettingType.Integer, source: PlatformAdminApprovalMail.PortEnvVar, required: true, description: 'The SMTP relay\'s port (usually 465 with implicit TLS, 587 with STARTTLS).' },
                    { name: 'smtpTls', type: SettingType.String, source: PlatformAdminApprovalMail.TlsEnvVar, required: true, description: 'implicit (TLS from the first byte) or starttls (upgraded before anything is said); plaintext SMTP is not offered.' },
                    { name: 'smtpUser', type: SettingType.String, source: PlatformAdminApprovalMail.UserEnvVar, required: true, description: 'The SMTP account\'s user name.' },
                    { name: 'smtpPassword', type: SettingType.String, source: PlatformAdminApprovalMail.PasswordFileEnvVar, required: true, secret: true, description: 'The SMTP account\'s password (a mounted secret file).' },
                    { name: 'smtpFrom', type: SettingType.String, source: PlatformAdminApprovalMail.FromEnvVar, required: true, description: 'The from address (noreply@example.com, or Name <noreply@example.com>).' },
                    { name: 'smtpCaFile', type: SettingType.String, source: PlatformAdminApprovalMail.CaFileEnvVar, description: 'A PEM CA file trusted besides the public roots, for a relay on a private CA.' },
                    { name: 'approvalNotifyTo', type: SettingType.String, source: PlatformAdminApprovalMail.NotifyToEnvVar, required: true, description: 'The recipients of approval email: an explicit list of addresses, comma or space separated (never derived from roles).' },
                ],
            },
            {
                name: 'releases',
                description: 'The release catalogue: signed release descriptors read from an OCI registry and imported on a poll.',
                settings: [
                    { name: 'registry', type: SettingType.Url, source: 'PRAGMATIC_RELEASE_REGISTRY', default: 'https://ghcr.io', description: 'The registry (https; http only for a loopback registry).' },
                    { name: 'namespace', type: SettingType.String, source: 'PRAGMATIC_RELEASE_NAMESPACE', default: 'pragmatic-tech-ai', description: 'The registry namespace of the release repositories.' },
                    { name: 'trustDir', type: SettingType.String, source: 'PRAGMATIC_RELEASE_TRUST_DIR', description: 'Folder of trusted release public keys (defaults to the shipped release-keys).' },
                    { name: 'pollSeconds', type: SettingType.Integer, source: 'PRAGMATIC_RELEASE_POLL_SECONDS', default: 300, description: 'Seconds between two catalogue refreshes (0 turns the poll off).' },
                    { name: 'credential', type: SettingType.String, source: 'PRAGMATIC_RELEASE_CREDENTIAL_FILE', secret: true, description: 'The registry read credential, JSON with username and token (a mounted secret file).' },
                ],
            },
            {
                name: 'controlPlane',
                description: 'The frontdoor control-plane self-upgrade action (Option A): it mints a signed upgrade order a host executor pulls, and (with the executor secret) serves the executor its pull/report routes on the internal listener. Off until a host executor id is set (and the release read credential, which resolves the target digest).',
                settings: [
                    { name: 'hostId', type: SettingType.String, source: 'PRAGMATIC_ADMIN_CONTROL_PLANE_HOST_ID', description: 'The frontdoor host executor the signed upgrade order is addressed to (its envelope audience). Unset, the self-upgrade action is absent.' },
                    { name: 'hiveHostId', type: SettingType.String, source: 'PRAGMATIC_ADMIN_CONTROL_PLANE_HIVE_HOST_ID', description: 'The hive-laptop host executor the host-agent upgrade order is addressed to (its own envelope audience, distinct from the frontdoor hostId). Unset, a host-agent order falls back to the frontdoor audience and sits pending until the hive executor is enrolled.' },
                    { name: 'executorSecret', type: SettingType.String, source: 'PRAGMATIC_ADMIN_CONTROL_PLANE_EXECUTOR_SECRET_FILE', secret: true, description: 'The shared secret the co-located host executor authenticates its pull/report link with (a mounted secret file, its own HMAC label). Unset, the executor routes are absent and the signed orders sit pending.' },
                    { name: 'edgeUrl', type: SettingType.Url, source: 'PRAGMATIC_ADMIN_EDGE_URL', description: 'The co-located edge\'s HTTP listener (loopback), where the console reads the relay flight recorder over the shared internal-API secret for the governed edge-relay-diagnostics read. Unset, that read (operator GET and the agent-callable action) is absent.' },
                ],
            },
            {
                name: 'tenantPlane',
                description: 'The tenant plane co-hosted with the operator listener (on when port and baseDomain are set).',
                settings: [
                    { name: 'port', type: SettingType.Integer, source: 'PRAGMATIC_TENANT_ADMIN_PORT', required: true, description: 'Port of the tenant listener.' },
                    { name: 'baseDomain', type: SettingType.String, source: 'PRAGMATIC_TENANT_ADMIN_BASE_DOMAIN', required: true, description: 'Tenants are served at <tenant>.<baseDomain>.' },
                    { name: 'bind', type: SettingType.String, source: 'PRAGMATIC_TENANT_ADMIN_BIND', default: '127.0.0.1', description: 'Address of the tenant listener.' },
                    { name: 'externalScheme', type: SettingType.String, source: 'PRAGMATIC_TENANT_ADMIN_EXTERNAL_SCHEME', default: 'https', description: 'Scheme browsers use for tenant origins.' },
                    { name: 'externalPort', type: SettingType.Integer, source: 'PRAGMATIC_TENANT_ADMIN_EXTERNAL_PORT', description: 'Port browsers use for tenant origins, when not the scheme default.' },
                    { name: 'trustedProxy', type: SettingType.Boolean, source: 'PRAGMATIC_TENANT_ADMIN_TRUSTED_PROXY', default: false, description: 'Whether the tenant listener sits behind a trusted proxy.' },
                    { name: 'desktopRealmSignIn', type: SettingType.String, source: 'PRAGMATIC_TENANT_ADMIN_DESKTOP_REALM_SIGN_IN', default: 'off', description: 'Whether Plexus signs in at the tenant realm itself (on, true or 1: /desktop/console names it and realm access tokens are desktop bearers) or through the console (off, false or 0; the co-hosted plane defaults off).' },
                    { name: 'secretTtlHours', type: SettingType.Integer, source: 'PRAGMATIC_TENANT_ADMIN_SECRET_TTL_HOURS', default: 168, description: 'Lifetime of issued tenant secrets, in hours.' },
                    { name: 'healthProbeMs', type: SettingType.Integer, source: 'PRAGMATIC_TENANT_ADMIN_HEALTH_PROBE_MS', default: 30000, description: 'Interval of environment health probes, in milliseconds.' },
                    { name: 'healthProbeTimeoutMs', type: SettingType.Integer, source: 'PRAGMATIC_TENANT_ADMIN_HEALTH_PROBE_TIMEOUT_MS', default: 60000, description: 'Timeout of one environment health probe, in milliseconds.' },
                ],
            },
        ],
        roles: [
            { name: OperatorRoleClaims.Full, description: 'A platform operator who may change the platform (Owner grant on the control-plane realm).' },
            { name: OperatorRoleClaims.ReadOnly, description: 'A platform operator who may only observe (Viewer grant, or no Owner grant).' },
        ],
        postgres: true,
        ports: [{ name: 'http', number: 7000 }, { name: 'internal', number: 7001 }],
        health: { port: 'http', path: '/healthz' },
    }

    public static Descriptor(): ComponentDescriptor
    {
        return ComponentDeclarations.Build(PlatformAdminComponent.Declaration)
    }
}
