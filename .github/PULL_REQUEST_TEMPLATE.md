## Summary
Briefly explain what this PR changes and why.

## Related Docs / Issues
- Closes #
- Related spec section: `docs/SCOPE.md` (Pass #...) / `docs/ARCHITECTURE.md` / `docs/DATABASE_SCHEMA.md`

## Type of Change
- [ ] Documentation / Specification
- [ ] Feature (MVP scope)
- [ ] Bug Fix
- [ ] Security Hardening
- [ ] Architecture / Refactor / CI

## Hardening & Compliance Checklist
- [ ] **No raw floats for money:** All currency calculations use scaled integer minor units / `BigInt` helpers.
- [ ] **No hard deletes on money:** Financial history uses soft deletes (`is_deleted = 1`) and linked reversals; departing staff use `status = 'inactive'`.
- [ ] **Adapter parity:** Storage/schema changes keep SQLite (SQLCipher) and IndexedDB (Web Crypto) adapters aligned (or N/A for docs-only PRs).
- [ ] **Security & privacy:** No `.env*`, `.db*`, `.saltrack`, OAuth secrets, or real payroll data included.
- [ ] **Past-FY & audit integrity:** Any past-FY edit flow preserves the Preview Impact & Confirm Diff dialog, atomic transaction, Active FY Banner, and `audit_log`.
- [ ] **Zero-cost & scope discipline:** No V2-deferred items or paid backend services introduced into MVP.
- [ ] **Verification:** Typecheck, lint, and relevant tests pass (once code scaffold exists).

## Notes for Reviewers
Highlight trade-offs, migration impacts, or follow-ups.
