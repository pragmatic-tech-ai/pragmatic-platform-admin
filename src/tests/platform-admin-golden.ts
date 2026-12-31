import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.35 with the parentIdp provisioning option group (T-B2: the provisioning seam into the public/parent
     *  IdP), including publicIssuerBase (T-B4) and the operatorGroup/groupsClaim parent-link settings (T-B5); the
     *  descriptor's option groups are part of the signed descriptor, so a settings change re-pins it. Re-pinned when the
     *  dead `realm` setting was dropped (the parent realm is derived per-org `org-<clientId>`, not configured; T-B1 gap).
     *  Re-pinned at 0.1.38 for the version bump alone (object-tag automation ceilings, B-tag-2): no settings changed.
     *  Re-pinned at 0.1.39 for the version bump alone (org-level entitlement fallback for a statement-less tenant): no
     *  settings changed. Re-pinned at 0.1.40 for the version bump alone (operator remove decommissions the placement so
     *  the host frees the slot, #28): no settings changed. Re-pinned at 0.1.41 for the version bump alone (the scheduler
     *  completes a never-published removal and an unplaceable tenant id is refused, so a removal can never leak a host
     *  slot): no settings changed. Re-pinned at 0.1.42 for the version bump alone (set the parent broker redirect to the
     *  real serving host after enrolment, #32): no settings changed. Re-pinned for the controlPlane option group
     *  (frontdoor control-plane self-upgrade, Task 3b): the new hostId setting (PRAGMATIC_ADMIN_CONTROL_PLANE_HOST_ID).
     *  Re-pinned at Task 4 for the executorSecret setting (PRAGMATIC_ADMIN_CONTROL_PLANE_EXECUTOR_SECRET_FILE) added to
     *  the controlPlane group (the host executor's pull/report link) and that group's description. Re-pinned at 0.1.43
     *  for the version bump alone (first release carrying the gated-off control-plane self-upgrade, Tasks 1–4): no
     *  settings changed. Re-pinned at 0.1.44 for the version bump alone (the roll target for the first live governed
     *  control-plane self-upgrade): no settings changed. Re-pinned at 0.1.45 for the version bump alone (carries the
     *  #40 executor strand fix; the roll-proof target above the live 0.1.44): no settings changed. Re-pinned at 0.1.46
     *  for the version bump alone (carries the #43 digest-format fix: executor reports the bare running digest and pulls
     *  the pinned repository on self-upgrade; the roll-proof target above the live 0.1.44): no settings changed. Re-pinned
     *  at 0.1.47 for the version bump alone (extend the governed self-upgrade action to platform-edge and ledger, gated
     *  off — no descriptor settings changed): no settings changed. Re-pinned at 0.1.48 for the version bump alone (adds
     *  the governed control-plane order-status read and roll failure-reason capture #47 + the executor free-disk gate and
     *  image reaper #48 — no descriptor settings changed): no settings changed. Re-pinned at 0.1.49 for the version bump
     *  alone (the executor's fail-closed dump guard #52 — no descriptor settings changed): no settings changed. Re-pinned
     *  at 0.1.50 for the version bump alone (carries the governed federated-login test-setup actions #56 — new action
     *  routes only, no descriptor settings changed): no settings changed. Re-pinned at 0.1.51 for the version bump alone
     *  (carries fix check C: the governed owner-password reset for hosted realms, the Owner→admin realm mapping at
     *  provision, and the per-capability disposable gate #61, plus #59/#60 — new action routes and handler-side gating
     *  only): no settings changed. Re-pinned at 0.1.52 for the version bump alone (carries the real break-glass Owner
     *  sign-in address from the hosted owner-password reset and the governed platform.tenant.federate action #62 — new
     *  action route and handler-side logic only): no settings changed. Re-pinned at 0.1.53 for the version bump alone
     *  (carries the governed platform.environment.create action #64 — a new action route and handler only, no descriptor
     *  settings changed): no settings changed. Re-pinned at 0.1.54 for the version bump alone (the Hosted-hive
     *  environment-intent gate — publisher and pull-handler logic only, no descriptor settings changed): no settings changed. Re-pinned at 0.1.55 for the version bump alone (shared deps bumped to 0.56.0 — the unified-intent protocol that fixes Hosted env-create; no descriptor settings changed): no settings changed.
     *  Re-pinned at 0.1.56 for the version bump alone (shared deps bumped to 0.57.0 — the create-graph console-intent
     *  that fixes Hosted graph-create; a new action route and handler only, no descriptor settings changed): no settings
     *  changed. Re-pinned at 0.1.57 for the version bump (autonomous disposable-tenant teardown #68 — owning-tenant tag
     *  fold into hive/env + a governed ?cascade=true on tenant/hive delete; gate and route/handler logic only, the
     *  descriptor ToJson is unchanged, only the version-driven content digest moved): no settings changed.
     *  Re-pinned at 0.1.58 for the version bump (first-class platform.tenant.teardown catalogued action #70 — a new
     *  action route/handler and action-catalogue entry only; the descriptor ToJson is version-only on top of #69's
     *  hiveHostId variable, so only the version-driven content digest moved): no settings changed.
     *  Re-pinned at 0.1.59 for the version bump (the host-agent unservable-order audience guard + order-durability
     *  regression tests #71 — a new refusal code and a signer configuration check only; the descriptor ToJson is
     *  version-only, so only the version-driven content digest moved): no settings changed.
     *  Re-pinned at 0.1.60 for the version bump (the governed e2e-runner mint action — a new action route/handler only,
     *  not part of the signed descriptor, which stays ports/health; the descriptor ToJson is version-only, so only the
     *  version-driven content digest moved): no settings changed.
     *  Re-pinned at 0.1.62 for the version bump alone (the IdP admin client trusts public roots + the supplied CA,
     *  fixing the reset-owner-password 502; a TLS-trust change only, no descriptor settings changed): no settings changed.
     *  Re-pinned at 0.1.63 for the version bump alone (parent-IdP admin failures now map to meaningful statuses — an
     *  upstream 404/409 passes through, a transport timeout is 504, everything else stays 502 — carrying the upstream
     *  status/code; a handler-side error-mapping change only, no descriptor settings changed): no settings changed.
     *  Re-pinned for the controlPlane group's new `edgeUrl` setting (PRAGMATIC_ADMIN_EDGE_URL): the co-located edge's
     *  listener the console reads the relay flight recorder from for the governed edge-relay-diagnostics read. A settings
     *  change, so the descriptor ToJson (and its content digest) moved.
     *  Re-pinned at 0.1.65 for the version bump alone (the Hive Templates Library: new internal catalog/source routes and
     *  a DB-backed library option, no descriptor settings; the descriptor ToJson is version-only, so only the
     *  version-driven content digest moved): no settings changed.
     *  Re-pinned at 0.1.66 for the version bump alone (the multi-component template editor in the Hive Templates
     *  library — a portal-only change, no control-plane routes or descriptor settings; the descriptor ToJson is
     *  version-only, so only the version-driven content digest moved): no settings changed.
     *  Re-pinned at 0.1.67 for the version bump alone (the Docker Hub predefined source + the editor's component
     *  source picker — a computed built-in source plus a portal-only editor change, no control-plane routes or
     *  descriptor settings; the descriptor ToJson is version-only, so only the version-driven content digest
     *  moved): no settings changed.
     *  Re-pinned at 0.1.68 for the version bump alone (phase 3 W2: emit deploy-template intents for non-engine
     *  templates and the generalised platform.hive.deploy-template action — new action routes and handler-side
     *  logic only, no descriptor settings; the descriptor ToJson is version-only, so only the version-driven
     *  content digest moved): no settings changed.
     *  Re-pinned at 0.1.69 for the version bump alone (#89: disposable deploys run autonomously — deploy-template is now
     *  an Autonomous-ceiling action folded with the target hive's tags; the governed catalogue read platform.templates.list;
     *  and a built-in global proof-app template — new action routes/handler logic plus catalogue metadata only, none of it
     *  part of the signed descriptor, so the descriptor ToJson is version-only and only the version-driven content digest
     *  moved): no settings changed.
     *  Re-pinned at 0.1.70 for the version bump alone (#90: placement/enrolment honours the version-gating allowlist —
     *  InstallReleaseFor pins a gated tenant to its allowlist instead of serving the newest policy-admitted release;
     *  release-selection logic only, not part of the signed descriptor, so the descriptor ToJson is version-only and only
     *  the version-driven content digest moved): no settings changed.
     *  Re-pinned at 0.1.71 for the version bump alone (#91: platform.instance.delete — the undeploy-template consumer
     *  that publishes an undeploy-template intent when an instance is deleted; a new action route and handler-side logic
     *  only, not part of the signed descriptor, so the descriptor ToJson is version-only and only the version-driven
     *  content digest moved): no settings changed. */
    public static readonly Digest = 'sha256:3851245e4b20c50784e2fe95c86983acf47260fcff849ae104f9692513830503'
}
