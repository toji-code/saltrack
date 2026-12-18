# Contributing to SalTrack

Thank you for your interest in contributing to **SalTrack** (by **Saltrix**).

Before opening a pull request, please review:
- [docs/SCOPE.md](docs/SCOPE.md) — The complete 10-pass adversarial-hardened specification.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Local-first adapter architecture and cross-platform parity rules.
- [docs/DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) — Logical schema, precision rules, and audit trail design.
- [docs/SECURITY.md](docs/SECURITY.md) — Threat model and cryptographic invariants.
- [docs/ANTIGRAVITY_WORKFLOW.md](docs/ANTIGRAVITY_WORKFLOW.md) — Non-negotiable engineering guardrails.

## Development Principles

1. **Precision Over Shortcuts:** Never use raw IEEE-754 floating-point math for money. Use scaled integer minor units (or exact fixed-decimal parsing via `BigInt`/decimal library).
2. **Immutable Financial History:** Never hard-delete settled ledger rows or employees with payroll history. Use soft deletes (`is_deleted = 1`) and linked reversal/adjustment entries.
3. **Cross-Platform Parity:** Every data-layer change must keep the Storage Adapter contract aligned between Desktop/Mobile (SQLite + SQLCipher) and Web/PWA (IndexedDB/Dexie.js + Web Crypto AES-GCM).
4. **Zero Paid Infrastructure for MVP:** Do not introduce mandatory paid APIs, servers, or recurring backend dependencies for MVP features.
5. **Security & Privacy First:** Never commit `.env*`, `.db`, `.saltrack`, OAuth secrets, or real payroll data.

## Workflow

1. Fork the repository and create a descriptive feature branch from `main`:
   - `feat/<short-description>`
   - `fix/<short-description>`
   - `docs/<short-description>`
   - `chore/<short-description>`
   - `sec/<short-description>`
2. Keep pull requests focused and tied to a single scope item.
3. Follow [Conventional Commits](https://www.conventionalcommits.org/) for commit messages (e.g., `feat(ledger): add split payout validation`).
4. Ensure type checks, lint checks, and relevant tests pass locally once the project scaffold is initialized.
5. Fill out the Pull Request template completely, including the **Hardening Checklist**.

## Reporting Issues

- For bugs, use the **Bug Report** issue template.
- For feature requests, use the **Feature Request** issue template. Check [docs/ROADMAP.md](docs/ROADMAP.md) first to verify whether an item is already planned or deferred to V2.
- For security issues, **do not** open a public issue—follow [SECURITY.md](SECURITY.md).

## License

By contributing to SalTrack, you agree that your contributions will be licensed under the [MIT License](LICENSE).
