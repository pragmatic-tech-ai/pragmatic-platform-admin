# Push-based create-environment for Hosted hives

Design note — e2e Journey 1 (author in TODL, view the graph in Plexus). 2026-12-22.

## Problem

Creating a runtime environment (the publish target for an app/graph) returns **409
`HiveTakesNoIntents`** on a hive-laptop hive. Both entry points —
`platform.environment.create` (governed action) and the customer API
`request-environment` — publish a **pull intent** via
`OperatorIntentRoutes`/`intents.PublishInTurn` → `RequireTakesIntents`.
`PlatformHiveRecords.TakesIntents(hive)` is true only for `Enrolled`/`Delegated`
hives. Every hive-laptop hive enrols at `level=Hosted` (push-managed), so the gate
refuses it. There is no push-based env-create anywhere.

## Why Hosted differs (confirmed in code)

The platform deliberately bifurcates the environment model by hive level:

- **Enrolled / Delegated** (customer hives, pulls-managed): the **console**
  (`pragmatic-tenant-admin`) owns environments. The hive-agent runs an `IntentLoop`,
  pulls signed intents, and forwards env intents to the console's
  `/internal/environment-intents` endpoint, where `EnvironmentIntentApplier` calls the
  console's `IEnvironmentService.Create` (namespace + runtime-postgres + runtime).
  (`connected-agent.ts` uses `ConsoleEnvironmentSource` + composes `IntentLoop`.)
- **Hosted** (our machines, push-managed): `connected-agent.ts:279` — *"a Hosted one
  by push, so it runs no intent loop"* (`loop = hosted ? undefined : IntentLoop`).
  Environments are **k8s deployments** read via `DeploymentEnvironmentSource`
  (`connected-agent.ts:312`). The platform reaches Hosted hives by push
  (`HiveReach.Push`, as component rollouts do in `PlatformDeploymentRegistry.SelectTarget`).

So a Hosted hive has **no path that creates a runtime environment today** — the pull
applier is disabled, and nothing pushes an environment in.

## Goal (owner chose this: option 2)

A push-based create-environment for Hosted hives, parity with the pull applier, so
env-create is agent-drivable on our own fleet.

## Correction after reading `IEnvironmentService.Create`

Env-create is **not** a template deploy. `EnvironmentService.Create` (tenant-admin,
`tenant-plane/environment-service.ts`) provisions a realm + OIDC client/secret
(`IIdpService`), a Postgres database and role on the hive's `pragmatic-postgres`, the k8s
manifests (`K8sManifestBuilder`: namespace, env-server Deployment, Service, ingress,
Secrets), and a seed bundle from on-disk template assets (`TemplateCatalog`). It is a rich
**in-cluster console subsystem**. The host-agent cannot reasonably replicate it, and the
original D1 ("host-agent deploys the env workloads from a shared template") is therefore
not viable. The console already runs on **every** hive (Hosted included) and already owns
`Create`. So the design must **trigger the console**, not rebuild env-create elsewhere.

The console's create is reachable only in-cluster: the Enrolled/Delegated path is
`hive-agent IntentLoop → EnvironmentIntentForwarder → console /internal/environment-intents
(7211, agent SA token) → EnvironmentIntentApplier → IEnvironmentService.Create`. On a
Hosted hive the connected agent runs **no** intent loop (`connected-agent.ts:279`), so
nothing delivers a `CreateEnvironment` to the console. That delivery is the whole problem.

## The real fork (delivery to the in-cluster console)

- **A — scoped console-intent pull on Hosted.** Let a Hosted hive be *published* and
  *pull* console/environment intents (`CreateEnvironment`/`Update`/`Delete`/cert), while
  component rollouts stay push. The connected agent runs a console-only intent loop on
  Hosted and forwards to its own console (reusing `EnvironmentIntentForwarder` +
  `EnvironmentIntentApplier` + `IEnvironmentService` unchanged). **Smallest** change
  (platform gate in `HiveIntentPulls`/`PublishNow` scoped to console intents for Hosted;
  `connected-agent` runs the scoped loop + wire `ConsoleIntentUrl`/token on Hosted).
  **But it crosses the documented push-only invariant** (`HiveReach`, `platform-records`:
  Hosted is push-only, "managed only by the intents it pulls" is Enrolled/Delegated).
- **B — host-agent bridges a trigger to the in-cluster console.** Keep Hosted push-only:
  the platform enqueues a create-environment on the **host-channel**; the host-agent
  (cluster credential) delivers the trigger in-cluster — e.g. applies a watched request
  resource the console (or the connected agent) consumes and turns into
  `IEnvironmentService.Create`. Respects the invariant, but adds a new in-cluster delivery
  path (watch + resource, or an agent relay) in addition to the host-channel item.

Both route into the **same** console `Create`; they differ only in how the trigger
reaches the in-cluster console. The choice hinges on **why Hosted is push-only** — a
reachability/convenience choice (then A is fine and minimal) or a deliberate trust
boundary (then B is required). That rationale is the owner's to confirm.

**Recommendation:** if push-only is convenience, **A** (minimal, reuses everything); if it
is a trust boundary, **B**. Leaning A pending that rationale.

### Decided: A

`hive-reach.ts:19` states the rationale: push-only applies to Hosted and level-less hives
because "every such hive **is on our machines**"; Enrolled/Delegated pull because the
platform cannot reach customer machines. So push-only is **reachability/ownership, not a
trust boundary** — a scoped environment-intent pull on our own Hosted hives does not cross
a security line. And placement/engine-install never auto-creates an environment (the
engine chart only installs the console that creates them on demand), so the console's
`IEnvironmentService.Create` is the sole birth path. Option **A** reuses that whole chain;
B would build a parallel delivery for no invariant gain. Building A. Component rollouts to
Hosted stay on push (`HiveReach`); only console-owned environment/cert intents are pulled.

## Scope

- **A:** `platform-admin` (scope the intent gate so Hosted takes console/env intents;
  keep components on push) + `hive-agent` (`connected-agent` runs a console-only intent
  loop on Hosted, wire console-intent settings). No protocol change, no template work.
- **B:** `hive-protocol` (host-channel create-environment item) + `platform-admin` (route
  Hosted env-create to the host outbox) + `host-agent` (deliver the trigger in-cluster) +
  `tenant-admin` (a watched request path into `Create`).
- Either: release the changed components + governed rolls, then run Journey 1 live.

## Note on scope vs option 1

Whichever of A/B, this is a real platform feature (owner chose to build it properly). The
Enrolled/Delegated pull path is already complete, so option 1 (a Delegated hive) remains
the fast path to a green journey if the feature is ever wanted decoupled from it.

## Unification decision (2026-12-23, owner)

The owner refined the direction: this is **not** a special Hosted env-intent case bolted
beside push management — it is **one intent mechanism for every managed hive**. The
earlier build over-engineered it by making Hosted a push-only, intent-refusing level and
then adding a parallel "environment-intents-only" exception. The real axis is just the
**apply decision**, which the hive's own level already carries:

- **Enrolled** — waits for the customer admin's approval (the customer owns the hive and
  wants to decide each change).
- **Delegated** — applies directly (the customer owns the hive but delegated the decision).
- **Hosted** — applies directly, automatically: the hive is on our machines, so the
  control plane is the owner and there is no admin to wait for.

So Hosted is a first-class intent level that **auto-applies**, exactly like Delegated.
`IntentAdmission` reduces to: *await approval iff either the hive's own level or the
issued level is Enrolled; otherwise apply directly*. Standalone alone takes no intents.

**What actually shipped vs. what was broken.** The whole delivery path for Hosted
environment intents was already built — platform-admin publishes them
(`TakesEnvironmentIntents`, `AcceptsAction`), and the hive-agent runs the environment-only
intent loop (`IntentLoop.ComposeEnvironmentOnly` → `EnvironmentIntentExecutor` → the
in-cluster console). It was **dead code**: the shared `hive-protocol` refused the `hosted`
level — `Intent.Parse` rejected it and `IntentAdmission.ModeFor(hosted)` threw
`IntentNotAcceptedError` — so `platform.environment.create` stamped a `hosted`-level intent
and got a 500. The fix is therefore confined to the protocol: make Hosted an
intent-carrying level that auto-applies (`HiveLevels.IntentCarrying`, split from the
self-enrolment set `HiveLevels.SelfEnrolling`), and the already-built path lights up.
Transport is unchanged and remains a detail: a Hosted hive still pulls only its console's
environment intents; its components still reach it by push (`HiveReach`). No component
rollout changes.
