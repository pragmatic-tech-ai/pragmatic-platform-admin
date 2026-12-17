# Plan: keep a group approval when the redeemed group fails

Spec: ../specs/2026-12-17-keep-group-approvals-on-failure.md
Branch from origin/main. CI (reusable container-ci on PR) is the green bar.

## Steps

1. **`group-approval-repository.ts`** — `IGroupApprovalRepository`: add
   `Restore(id): Promise<boolean>` (Used → Approved, keeping TicketExpiresAt; true
   only if currently Used). Implement in `InMemoryGroupApprovalRepository` as a
   synchronous check-and-write (the mirror of `Consume`). Update the interface doc.

2. **`group-approval-gate.ts`** — `Redeem`: after `Consume` succeeds, run `Execute`
   in try/catch. On throw, `Restore` then rethrow. On a returned report, `Restore`
   when `report.Executed === 0 && report.Failed > 0`; otherwise leave it spent.
   Update the class ONE-SHOT-REDEEM invariant and the `Redeem` docstring.

3. **`tests/group-approval-gate.test.ts`** — add: all-attempts-fail restores +
   retry-then-commit; partial stays spent (no re-run); all-skipped stays spent.
   Existing tests unchanged (none asserted the post-redeem stored status).

4. **PR** on platform-admin; let CI run build + tests. No shared change, no
   migration. A platform-admin release + engine release to deploy is a separate
   step on Eugene's go (and will naturally fold into the billing P3 console phase
   that bumps shared).
