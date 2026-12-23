# Autonomous teardown of disposable tenants

Status: accepted (2026-12-23)
Repo: pragmatic-platform-admin

## Problem

Eugene's rule: disposable (`temporary` / `teardown`-tagged) tenants, hives and
environments run **fully autonomously** — an e2e run must be able to create,
exercise and tear down its own throwaway infrastructure with no human taps, while
production (untagged) objects stay supervised. The object-tag automation-ceiling
model (B-tag-2) delivers that for most of the lifecycle, but the Journey-1 graph
run hit two teardown gaps that forced supervised taps / manual steps:

### Gap 1 — a placed hive is untagged, so its teardown gates as production

Hive `hv6iksefv5vv` (enrolled 2026-12-22 by the placement of temporary tenant
`j1-graph-20261222`) carries **no tags** in the control-plane directory. The gate
resolves a hive's disposability from the hive record's own `tags` (via
`PlatformObjectTagSource`), so an untagged hive reads as production and
`platform.hive.delete` (TagGovernance Delete) and `platform.graphs.delete`
(TagGovernance Delete on the owning environment) both fold to Supervised —
breaking autonomous teardown.

**Why the tags did not land.** PR #63 ("inherit tenant tags at enrolment") is the
intended fix, but it is **still open / unmerged**, so it was never live when
`hv6iksefv5vv` enrolled. Enrol-time inheritance alone is also *insufficient on its
own*: it leaves two permanent windows —
1. a hive that enrolled **before** the fix deployed (exactly `hv6iksefv5vv`), and
2. a tenant tagged (or re-tagged) disposable **after** its hive enrolled.
In both the stored hive record stays untagged and its teardown gates as production.

### Gap 2 — `tenant.delete` 409s while a hive is up, and does not cascade

`platform.tenant.delete` runs `AssertTenantDeletable`, which throws
`TenantHasHivesError` (409) while the tenant still owns any hive record. So tearing
down a disposable tenant is a hand-ordered sequence of separate actions — delete
each graph, delete each environment, delete the hive, then the tenant — instead of
one governed call. There is no cascading teardown action.

## Design

### Part 1 — the gate resolves a hive's / environment's tags through its owning tenant

Make tenant disposability **load-bearing at decision time**, not a copy made once at
enrolment. `PlatformObjectTagSource.TagsOf` folds the owning tenant's tags into the
resolved set:

- **Tenant** → its own tags (unchanged).
- **Hive** → `known(hive.tags) ∪ known(tenant(hive.tenantId).tags)`.
- **Environment** → `known(env.tags) ∪ known(tenant(env.tenantId ?? hive(env.hiveId).tenantId).tags)`.

`ObjectTags.GrantFor` already makes this safe:
- An untagged tenant contributes nothing, so an object under a production tenant
  resolves exactly as today (empty → supervised floor). **Fail-closed preserved.**
- A disposable tenant's child inherits its disposability live, with **no window**
  and **no backfill** — this alone unblocks the already-enrolled `hv6iksefv5vv`.
- If a child is *explicitly* tagged `production`, the union contains `production`,
  and `GrantFor` floors it to Supervised regardless of the tenant — an explicitly
  protected object stays protected even under a disposable tenant (the safe
  direction). A disposable tenant never contributes a `production` tag (an untagged
  tenant contributes nothing), so the only way `production` enters the union is an
  explicit child tag.

Because the tenant is the root of disposability and it can only *become* disposable
through the governed `set-tags` path (re-tagging a production tenant requires a
justification), inheriting its disposability onto its own children can never
escalate beyond what the tenant already legitimately holds.

This supersedes PR #63 as the load-bearing fix. We **keep** enrol-time inheritance
as well (folded in here, not a separate PR) so new hive records are self-descriptive
for display and any direct reader — but the gate no longer depends on the stored
copy, so **no backfill/reconcile of existing records is required**.

### Part 2 — governed cascading teardown on `?cascade=true`

Add a `cascade` query flag to the tenant and hive delete routes. The flag is the
only behavioural change; **governance is unchanged** — `platform.tenant.delete`
stays TagGovernance(Delete) on the tenant, `platform.hive.delete` on the hive — so
the single gate decision on the tenant covers the whole cascade: autonomous on a
`teardown`-tagged tenant (now resolved correctly for its hives via Part 1),
supervised (one approval) on production.

- `DELETE /api/tenants/ID?cascade=true` → before `AssertTenantDeletable`, delete
  every hive the tenant owns (`DeleteHiveEverywhere`, each under the per-hive write
  lock, each cascading its environments). Then the existing tenant teardown
  (decommission placements → IdP teardown → record removal) runs with no hives
  left, so `AssertTenantDeletable` passes.
- `DELETE /api/hives/ID?cascade=true` → before `AssertHiveDeletable`, delete every
  environment record the hive owns in the platform registry
  (`IEnvironmentService.Delete`, which drops the env's graphs with it). Then the
  existing hive teardown runs.

Without `cascade=true` the routes behave exactly as today (409 on a non-empty
tenant/hive), preserving the safety net against an accidental one-call mass delete.
The flag is recorded in the audit note (like `force`); the query string itself is
never audited.

**Infra reality.** For a hosted disposable hive (a kind cluster on the hive
laptop), `DeleteHiveEverywhere` already begins removal of the placement, and the
host-agent destroys the whole cluster — every environment and graph on the hive's
own console dies with it. Hosted-hive environments live on that console, not in the
platform registry, so the hive-level env cascade cleans up only platform-registry
env records (level-less / directly-placed hives); the graphs→envs chain on a hosted
hive is satisfied by cluster destruction. The cascade is the control-plane
record-level counterpart that lets the single governed call succeed end to end.

### Non-goals / guards

- No per-child production re-check inside the cascade: the tenant-level tag decision
  is the governance point, and the cascade is bounded to the tenant's own children.
- `cascade` is opt-in; a bare delete still fails closed on a non-empty object.
- No change to `ObjectTags`, the gate, or the ceiling model — Part 1 is entirely
  within `PlatformObjectTagSource`, Part 2 entirely within the delete handlers.

## Addendum (2026-12-23, after 0.1.57 went live)

The live check on 0.1.57 confirmed the tag fold: a new temporary tenant's hive
enrolled with inherited `[temporary, teardown]`, and direct `hive.delete` then
`tenant.delete` ran autonomously. But the `?cascade=true` **query flag is not
reachable through the automation client** (pragmatic-act): a catalogued action
carries path and body params, not arbitrary query flags, so an agent got
`unknown param: cascade`. That is an agentic-actions gap — the cascade existed
but no agent could drive it in one call.

**Fix:** a first-class catalogued action `platform.tenant.teardown`
(`POST /api/tenants/:id/teardown`) that runs the same cascade. Code ceiling
Autonomous, TagGovernance(Delete) on the tenant — Autonomous on a disposable
tenant, Supervised on production — identical governance to `platform.tenant.delete`.
The `?cascade=true` flag stays for a human operator; the action is the agent path.
(Project #1 PVTI_lADOE0Zc984Biu4ozhUX51Y.)

## Rollout

platform-admin is a frontdoor control-plane component: release (4-item version bump
+ golden regen on the hive) then a manual frontdoor padmin pod roll. Once live,
`hv6iksefv5vv`'s `platform.hive.delete` and the j1-graph tenant's cascading
`platform.tenant.delete` run autonomously with no record backfill.
