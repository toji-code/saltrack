# Security Policy

SalTrack handles sensitive workforce and payroll data. Security is a foundational design constraint of the repository, not an afterthought.

For the full threat model, SQLCipher/DEK wrapping architecture, optional App Lock + 2FA recovery design, backup integrity verification, and clock skew protection, see **[docs/SECURITY.md](docs/SECURITY.md)**.

## Supported Versions

SalTrack is currently in pre-release initialization (`main` branch). Security fixes target the latest commit on `main` and the latest tagged release once published.

## Reporting a Vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Instead, report vulnerabilities privately via one of the following channels:

1. **GitHub Private Vulnerability Reporting** (preferred): Navigate to the repository's **Security** tab and click **Report a vulnerability**.
2. **Direct Maintainer Contact**: Contact `toji-code` (Saltrix) via GitHub profile messaging if private reporting is not yet enabled on the repository.

Please include:
- A clear description of the vulnerability and potential impact.
- Affected platform(s) (Windows, Web/PWA, Linux, macOS, Android, iOS) and commit/version.
- Minimal reproduction steps or proof-of-concept.
- Any suggested remediation (optional).

## Response Expectations

- **Initial acknowledgment:** Within 72 hours.
- **Triage & severity assessment:** Within 7 days.
- **Remediation & coordinated disclosure:** As soon as a verified fix is prepared and tested.

## Security Commitments

- Never commit `.db`, `.sqlite`, `.saltrack`, `.env*`, API keys, or OAuth client secrets to this repository.
- All security-critical changes (encryption, key wrapping, backup staging, RBAC, clock skew guard) must be reviewed against [docs/SECURITY.md](docs/SECURITY.md) and [docs/SCOPE.md](docs/SCOPE.md).
