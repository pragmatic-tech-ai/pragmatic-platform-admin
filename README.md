# pragmatic-platform-admin

The platform admin console (`server.ts`, image `ghcr.io/pragmatic-tech-ai/pragmatic-platform-admin`): the operator
plane (operators, clients, tenants, hives, the tenants' IdPs, email domains, releases), the release catalogue it
imports signed platform releases into, and the co-hosted tenant plane (vendored in `src/tenant-plane/`, folded in from
the retired `pragmatic-tenant-plane` package). Its operator UI is `portal/`.

Split out of pragmatic-server (seed commit `chore: seed from pragmatic-server@2a2e8138`). Ports: 7000 (the operator
listener) and 7001 (the internal listener, loopback or mesh only). `tests/descriptor-golden.test.ts` pins the component
descriptor's digest (D4 added the `entitlements` and `customerApi` options).

## Roles

The console runs one role, `admin` (the default and the image's value): the operator host, the internal API for the
edge (when `PRAGMATIC_ADMIN_INTERNAL_PORT` is set) and the tenant plane. It never listens on the agent channel: the
platform edge (`pragmatic-platform-edge`) serves it and answers through the internal API, and
`PRAGMATIC_AGENT_CHANNEL_PORT` / `PRAGMATIC_AGENT_CHANNEL_URL` only name that channel in hive bundles.
`PRAGMATIC_CONTROL_PLANE_ROLE=edge` and the retired `all` (the former single dev process that also served the agent
channel) are refused at start. Local stacks run the console and the edge as two processes (pragmatic-e2e's live loop).

## The internal listener

`PRAGMATIC_ADMIN_INTERNAL_PORT` (with `PRAGMATIC_ADMIN_INTERNAL_BIND`, default `127.0.0.1`) turns on the internal
listener (`internal/internal-host.ts`, an AppHost answering only the loopback host names, a non-wildcard bind address
and `PRAGMATIC_ADMIN_INTERNAL_ALLOWED_HOSTS`, comma-separated). It carries one link per
caller, each with its own secret file (at least 32 bytes; a refusal names the setting, never the content):

| Link | Setting | Routes |
|---|---|---|
| The edge's internal API (agent channel, desktop discovery) | `PRAGMATIC_INTERNAL_API_SECRET_FILE` (required) | `POST /internal/v1/agent`, `POST /internal/v1/desktop/discover`, `GET /internal/v1/healthz` |
| The clients ledger's entitlement statements | `PRAGMATIC_ADMIN_ENTITLEMENTS_SECRET_FILE` (the ledger's `PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE`) | `POST /internal/entitlements/v1/statements` |
| The customer API the edge relays for the personal cabinet | `PRAGMATIC_ADMIN_CUSTOMER_API_SECRET_FILE` (the edge's `PRAGMATIC_EDGE_CUSTOMER_API_SECRET_FILE`) | `POST /internal/customer/v1/<operation>` |
| The agents' tunnel admission (C5.2; with the signed exchange) | `PRAGMATIC_INTERNAL_API_SECRET_FILE` | `POST /internal/v1/tunnel/admit` (the edge relays an agent's signed `TunnelHello`; admitted names only) |
| The image proxy's authorisation (C3.5) | `PRAGMATIC_INTERNAL_API_SECRET_FILE` | `POST /internal/v1/registry/authorize` `{ HiveId, Repository, Digest }` → `{ Allowed, Reason? }` (the edge's read-only OCI proxy asks per manifest digest; the hive's signed `RegistryGrantRequest` is answered with a 24 h `RegistryGrant`; operators revoke or restore a hive's pulls with `POST /api/hives/:id/registry/revoke` and `.../restore`, `operator.full`) |

Hive subdomains (C5.2): `PRAGMATIC_ADMIN_CLOUDFLARE_TOKEN_FILE` (a Cloudflare token with DNS Write on the hive zone only),
`PRAGMATIC_ADMIN_HIVES_ZONE_ID` and `PRAGMATIC_ADMIN_RELAY_ADDRESS` (the frontdoor's address, where relayed names point) turn
on the zone's records (`<label>.hives.pragmatic-tech.ai` and `<label>-idp...`, DNS only, TTL 300; only records the console
wrote are ever changed) and the ACME DNS-01 answers for a hive's own two names (`_acme-challenge.<name>` TXT, at most 4 open per
hive, swept after 10 minutes). All three or none; none leaves both off with a start warning. One name belongs to one hive:
an enrolment whose console or sign-in name another hive or placement holds is refused `mismatch`.

Without a link's setting its routes answer 404. The customer API verifies the customer admin's own central-login token
(header `x-pragmatic-customer-token`): issuer `PRAGMATIC_ADMIN_CENTRAL_ISSUER` (default the central realm), audience
`PRAGMATIC_ADMIN_CENTRAL_AUDIENCE` (default `pragmatic-cabinet`), CA bundle `PRAGMATIC_ADMIN_OIDC_CA_BUNDLE` (optional).
The statements land in `records_entitlements` (`entitlements/sql-entitlement-sink.ts`, newest version per client) and
derive the client records (`entitlements/client-projection.ts`).

The clients ledger owns the clients: operators read them (`GET /api/clients`, `GET /api/clients/<id>`, each with its
statement's summary: plan, state, limits, version, customer admins; never a price) and can neither create, edit nor
delete one (those methods answer 405); provisioning takes an existing client. Operators still create tenants and hives,
and each create passes the same entitlement decision as a customer's (`entitlements/operator-entitlement-gate.ts`:
`create-tenant`, `enrol-hive`; a client without a statement allows nothing; a refusal is 403 `not-entitled` with its
`reason`).

The customer API (`customer/platform-customer-api-service.ts`) checks the caller against the client's newest statement
before every operation (one of its customer admins; a gated operation allowed at the current usage, decided and written
in one per-client section shared with the operator side, `customer/client-lock.ts`): `create-tenant` and `list-tenants`;
`start-enrolment` (Standalone: the public install command only; Enrolled and Delegated: the command and a one-time
enrolment code, `pe1-` plus 26 base32 characters, stored as its SHA-256, valid 30 minutes, `enrolment/`; Hosted: a
requested placement, `placement/`), `list-hives` (hives with their health from their last report, and open placements as
pending) and `leave-hive` (the hive is marked gone, its console advert forgotten and its agent registration revoked);
`start-domain-verification` and `check-domain-verification` (the TXT record
`_pragmatic-verification.<domain>` = `pragmatic-domain-verification=<token>`; `domain-taken` when another tenant holds
it). Usage (`customer/client-usage.ts`): tenants; hives not gone plus unexpired codes and open placements; domains
pending or verified. The install command names the newest verified platform release the tenant's release policy admits.

The co-hosted tenant plane serves its SPA from `PRAGMATIC_TENANT_PORTAL_DIR` when set, else from
`<repository root>/tenant-portal/dist` (`server.ts`), a folder this repository does not hold (the tenant portal lives in
`pragmatic-tenant-admin`). The image never shipped it either, so nothing changes there; pragmatic-e2e's dev and
live-loop stacks point the variable at the tenant-admin checkout's build. Without it, the tenant plane's API works but
no tenant SPA is served.

## Approvals: email, link and badge (agentic identities, Lane F2)

When an agent's Supervised request is queued (a 202 with an approval), the console tells its resolvers
(`operator.full`) through three channels. None of them carries the request: the approval page shows the redacted
preview to a signed-in resolver only.

- **The link.** The 202 and every approval view carry `link` = `<publicUrl>/?approval=<id>`
  (`PRAGMATIC_ADMIN_PUBLIC_URL`, the operator sign-in's public URL; without operator sign-in there is no link). The link
  carries no authority. Opening it signed out shows the sign-in page; staff sign-in returns to it (begin's `return`,
  admitted under `/`, is bound into the sign-in's flow cookie and never sent to the realm; a tampered or refused one
  lands on `/`). A staff sign-in that is refused or fails keeps the approval id on its sign-in page, so signing in
  again still returns to it. A resolver lands on that approval's detail and can approve or refuse it there; an id the console does
  not have lands on the Approvals list with a not-found notice; anyone else gets nothing.
- **The badge.** The portal header shows "N agent approvals" to resolvers (hidden at none). It counts
  `GET /api/automation/approvals?status=pending` every 30 s and after each decision, pauses while the tab is hidden,
  and opens Approvals on click.
- **Email** (optional). The `approvalEmail` settings mail the recipients the action id, the agent, the console, when
  it was submitted and when it expires (UTC), and the link. The subject is `Approval needed: <action>`. The mail never
  carries the preview, the method, the path or the body.

| Setting | Meaning |
|---|---|
| `PRAGMATIC_ADMIN_SMTP_HOST` | the SMTP relay's host name or IPv4 address |
| `PRAGMATIC_ADMIN_SMTP_PORT` | its port (465 with `implicit`, 587 with `starttls`) |
| `PRAGMATIC_ADMIN_SMTP_TLS` | `implicit` or `starttls` (plaintext SMTP is not offered) |
| `PRAGMATIC_ADMIN_SMTP_USER` | the SMTP account |
| `PRAGMATIC_ADMIN_SMTP_PASSWORD_FILE` | a mounted secret file holding its password (read once at start; never logged) |
| `PRAGMATIC_ADMIN_SMTP_FROM` | the from address (`noreply@example.com` or `Name <noreply@example.com>`) |
| `PRAGMATIC_ADMIN_SMTP_CA_FILE` | optional, for a relay on a private CA only: a PEM CA trusted *in addition to* the public roots |
| `PRAGMATIC_ADMIN_APPROVAL_NOTIFY_TO` | the recipients: an explicit address list, comma or space separated (never derived from roles) |

They are all or none. With none set, approval email is off and the start logs `approval email: off (no SMTP
settings)`. With some set, the start is refused, naming the missing settings. With all set, the start logs the relay,
the From address and the recipient count (never the user, the password or the recipient addresses). A malformed value
refuses the start, naming its setting (a malformed recipient by its position). Email is best effort: it is sent after the 202, never delays or fails
the agent's request, and is never retried. A failed send is one log line (`ApprovalNotifyError`, naming the SMTP
failure, never the password). An identical re-send of a pending request does not mail again. The badge and the
Approvals page remain the durable signal.

## Development

Packages come from GitHub Packages (`@pragmatic-tech-ai` scope; `.npmrc` reads the token from `CI_TOKEN`).

    npm ci
    npm run build
    npm test
    npm run typecheck
    npx pragmatic-closure-check
    cd portal && npm ci && npm test && npm run build

Postgres-backed tests read `PRAGMATIC_TEST_PG_URL` (others run on pg-mem). `src/environments/` holds the local
Docker dev and demo environment definitions and the seed CLI (`src/environments/README.md`).

The image is built from `Dockerfile` with `docker-bake.hcl` in two steps (the header of either file shows the
commands); it carries `dist/`, `portal/dist/`, `release-keys/` (the default `PRAGMATIC_RELEASE_TRUST_DIR`), the
production `node_modules` and the kubectl, kind and docker CLIs. CI and the image release (tag `v<version>`, equal to
`package.json`'s version) run pragmatic-shared's reusable container workflows. The build files are rendered by
`pragmatic-container-template` (`@pragmatic-tech-ai/pragmatic-release-toolkit`):

    npx pragmatic-container-template render --app pragmatic-platform-admin --entry src/server.ts --ui portal --copy release-keys --writable dist/data --out .

## License

Apache-2.0.
