# platform-admin tenant-plane fold-in — decisions (Task 1)

Date: 2026-12-05
Branch: `platform-admin-tenant-plane-foldin`
Scope: Task 1 of the fold-in — recover the retired `@pragmatic-tech-ai/pragmatic-tenant-plane` source, re-point it onto the 0.35 shared line, and make the vendored tree compile and pass its own tests. The console's own 152 import sites of the package specifier are Task 2 and are deliberately left broken here.

## 1. Source of truth

The vendored tenant-plane tree under `src/tenant-plane/**` was recovered VERBATIM from the authoritative, complete 0.29.0 TypeScript source in the sibling repo `pragmatic-shared` at commit `cf7a759^` (the state immediately before the package was deleted in the fold-back):

```
git -C ../pragmatic-shared archive cf7a759^ packages/pragmatic-tenant-plane/src | tar -x
git -C ../pragmatic-shared archive cf7a759^ packages/pragmatic-tenant-plane/environments packages/pragmatic-tenant-plane/templates | tar -x
```

178 `.ts` files were taken, including the barrel `index.ts` (preserved exactly — its export set is the union the package exposed at 0.29.0; the 168 symbols platform-admin consumes are a subset). This is the full source, NOT tenant-admin's pruned copy — the in-cluster / kind modules (`in-cluster-registry.ts`, `kind-cluster-name.ts`, `local-dev-cluster.ts`, `kubectl-hive-orchestrator.ts`, …) are kept because the co-hosted console may need them.

### Asset reorganisation

At 0.29 the runtime assets lived at the package root (`environments/`, `templates/`) and were resolved by three files via `import.meta.url` as `../../environments` (from `dist/seed/…`) and `..` (package root). In the fold they move under `src/tenant-plane/assets/` (matching tenant-admin's layout), and the three resolver files were re-pointed (adaptation only — the resolved target is unchanged at runtime because the assets move with them):

| File | 0.29 path fragment | Re-pointed to |
| --- | --- | --- |
| `seed/bundle.ts` | `('..','..','environments')` | `('..','assets','environments')` |
| `seed/compile.ts` | `('..','..','environments','sample-apps','northwind','northwind.todl')` | `('..','assets','environments','sample-apps','northwind','northwind.todl')` |
| `template-catalog.ts` | `('..')` (PackageRoot) | `('assets')` |

`scripts/copy-tenant-plane-assets.mjs` copies `src/tenant-plane/assets` → `dist/tenant-plane/assets` after `tsc` (which does not carry non-TS files), so compiled code resolves the same relative layout at runtime. The `build` script is now `tsc -p tsconfig.build.json && node scripts/copy-tenant-plane-assets.mjs`.

## 2. Dependency train ruling

platform-admin's kept ranges are deliberately NOT moved: `pragmatic-release-toolkit ^0.32.0` (with the self-`overrides` entry), `pragmatic-protocol ^0.14.0`, `pragmatic-hive-protocol ^0.29.0`, and `mural` / `todl` / `todl-runtime` as-is. These 14 were bumped `^0.24.0` → `^0.35.0`: app-host, component, configuration-runtime, customer-api-contract, entitlements-contract, identity, identity-source-local, identity-source-oidc, identity-source-pragmatic, identity-store, kube, platform-link, realm-adapters, realm-custom. Added `pragmatic-configuration ^0.35.0` (the vendored code imports it; the console lacked it). Removed `pragmatic-tenant-plane`.

**Ruling: keep release-toolkit on 0.32; move nothing.** The vendored code compiles against the kept ranges — `release-toolkit ^0.32.0` + `kube ^0.35.0` + `protocol ^0.14.0` + `hive-protocol ^0.29.0` — after the one adaptation in §3. There was no need to move `release-toolkit`, `protocol`, or `hive-protocol` onto 0.35. Moving `release-toolkit` back to the vendored 0.29 pin was rejected: the console pins 0.32 with a self-reference `overrides`, so a single version is forced workspace-wide, and 0.29 would resurrect the retired signed-UI image.

`npm install` produced a single consistent install at the top level (every direct `@pragmatic-tech-ai/*` dep the vendored code resolves is at one version). The one nested duplicate — `pragmatic-component@0.32.0` under `release-toolkit@0.32.0` — is an expected, isolated transitive consequence of keeping release-toolkit on its 0.32 train; the vendored tree resolves `pragmatic-component` to the hoisted top-level 0.35.0 (verified via `npm ls`), so there is no split in what tenant-plane actually links against.

## 3. The one 0.29 → 0.35 drift: `ReleaseApp.UiUnpack`

`release-toolkit` dropped the `ReleaseApp.UiUnpack = "pragmatic-ui-unpack"` enum member at 0.32 (the signed-UI-artifact route retirement; `EnvGateway` was added, `UiUnpack` removed). `src/tenant-plane/k8s-manifest-builder.ts` referenced it when rendering the UI-unpack init container for an app deployment, which failed to type-check against the kept 0.32 toolkit (`TS2339: Property 'UiUnpack' does not exist on type 'typeof ReleaseApp'`).

Retiring the whole in-cluster UI-unpack route (as the separate `2026-12-04-retire-signed-ui-artifact-route` plan does across six repos, and as tenant-admin's folded copy already has) is explicitly out of scope for this task, and the vendored suite still exercises that route (`tests/k8s-manifest-builder-ui-unpack.test.ts` asserts the second init container, its env and trust volume). So the route is kept and the reference adapted **behavior-identically**:

- `Component` on the `components` array passed to `ComponentConfigurationMounts.Attach` is typed `string`, so `ReleaseApp.UiUnpack` was only ever used for its string value. Substituted the exact literal it resolved to at 0.29 as a new `private static readonly UiUnpackComponent = 'pragmatic-ui-unpack'` on `K8sManifestBuilder` (matching the file's existing no-inline-literal convention), referenced at the one use site. The emitted manifest is byte-for-byte unchanged.
- The `components` array's element type had been inferred as `ReleaseApp` from its first element; widened its declaration to `{ Container: string; Component: string }[]` (exactly `Attach`'s parameter type). Type annotation only, no behavior change.

No tenant-plane test expectation was changed — all 606 non-skipped tests pass unmodified (the 2 skips are pre-existing `skip: process.platform === 'win32'` guards in `tests/atomic-json-file.test.ts`).

## 4. Gates

- `npx tsc --noEmit -p tsconfig.tenant-plane.json` → exit 0, 0 errors (scoped typecheck; `tsconfig.tenant-plane.json` extends the base, `include: ["src/tenant-plane"]`, `noEmit` — a full `tsc` fails on the not-yet-rewritten console imports, which is Task 2).
- `npx tsx --test "src/tenant-plane/**/*.test.ts"` → 608 tests, 606 pass, 0 fail, 2 skipped.
