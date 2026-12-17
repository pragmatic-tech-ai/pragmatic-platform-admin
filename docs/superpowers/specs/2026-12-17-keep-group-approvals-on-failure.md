# Spec: keep a group approval when the redeemed group fails

Package: `pragmatic-platform-admin` (`GroupApprovalGate`, `IGroupApprovalRepository`).
Sibling of the app-host fix shipped in `@pragmatic-tech-ai/pragmatic-shared` 0.49.0
(docs there: `docs/superpowers/.../2026-12-16-keep-approvals-on-action-failure`).

## Problem

`GroupApprovalGate.Redeem` spends the group's single-use ticket (`Consume`:
Approved → Used) **before any item runs**. If the redeem accomplishes nothing —
every attempted item fails, or execution throws wholesale — the operator's one
approval is burned and they must re-approve the whole group to retry. Same class
of bug Eugene hit on single approvals (burned ~5 during the tenant-create hang).

## Constraint

`GroupApproval.Stored` uses `ApprovalStatus` from `@pragmatic-tech-ai/pragmatic-app-host`.
platform-admin is pinned to shared `^0.46.0`, which has no `InFlight` state, and
can't move to 0.49.0 yet without pulling the 0.47/0.48 entitlement-contract split
(billing) that platform-admin's code isn't on. So the fix must work on 0.46's enum:
**no new status value** — reuse Approved/Used with a restore step.

## Design: claim, then restore only on a failed run

A group redeem has no rollback and runs many items, so it can't be released for a
full retry once any item has executed. The rule, keyed on the execution report:

- `Consume` (Approved → Used) before any item runs — unchanged; keeps the atomic
  single-winner claim so concurrent/repeat redeems still conflict `used`.
- After execution: **keep it Used (spent)** when the group did real work
  (`Executed > 0`) or had nothing to do (all skipped — a deliberate policy
  decision, not a failure).
- **Restore (Used → Approved, keeping the ticket's original expiry)** only when the
  group executed nothing *and at least one item failed* (`Executed === 0 &&
  Failed > 0`), or when `Execute` throws wholesale (restore, then propagate). Then
  the same group redeems again without a new human decision; a still-live ticket
  works, an expired one conflicts `expired`.

`IGroupApprovalRepository` gains `Restore(id)` (Used → Approved, true only if Used),
beside the existing `Consume`. Only the in-memory repo implements the interface
(groups are process-local; no SQL group store), so no migration.

## Acceptance

- All attempts fail (Executed 0, Failed > 0) → group returns to Approved; a retry
  redeems again and, on success, commits (Used); items are re-run on the retry only
  because none executed the first time.
- Partial (Executed > 0, Failed > 0) → stays Used; second redeem conflicts `used`;
  executed item is never re-run.
- All skipped (Executed 0, Failed 0) → stays Used; second redeem conflicts.
- Existing invariants unchanged: freeze/ceiling checks, one human approval, digest
  binding, per-item re-check with no rollback, conflict reasons.
