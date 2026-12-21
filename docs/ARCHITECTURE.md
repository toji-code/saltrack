# SalTrack — System Architecture (`ARCHITECTURE.md`)

SalTrack uses a **local-first, adapter-driven single-codebase architecture**. All business logic, payroll math, validation, formatting, export generation, and UI live in the shared React + TypeScript layer (`src/`). Platform-specific concerns (encrypted storage, OS keychain, OAuth redirects, filesystem access, biometrics, auto-updates) sit behind strict TypeScript adapter interfaces implemented separately for **Tauri v2 (Desktop & Mobile)** and **Web/PWA (Cloudflare Pages)**.

---

## 1. High-Level Architecture Diagram

```mermaid
flowchart TD
    UI["React + TypeScript + Tailwind UI<br/>(Virtualized Tables, Keyboard Grid, Ctrl+K, i18n)"]
    State["State & Domain Layer<br/>(Zustand + TanStack Query + Zod)"]
    Engine["Deterministic Payroll Engine<br/>(Integer Minor-Unit / BigInt Math, 7 Work Modes)"]
    Exports["Client-Side Export Services<br/>(PDF A4/A5/80mm, CSV/Excel, wa.me Links)"]

    UI --> State
    State --> Engine
    State --> Exports

    State --> StorageIface["StorageAdapter Interface"]
    State --> KeyIface["KeyManagerAdapter Interface"]
    State --> OAuthIface["OAuthAdapter Interface"]
    State --> BackupIface["BackupAdapter Interface"]

    subgraph Tauri["Tauri v2 Shell (Windows, Linux, macOS, Android, iOS)"]
        SQLCipher["SQLite + SQLCipher (AES-256)<br/>via Rust / Tauri SQL Layer"]
        Keychain["OS Keychain / DPAPI / Keystore<br/>(+ Linux Passphrase Fallback)"]
        Loopback["Loopback (localhost:port) / Deep Link (saltrack://)"]
        FS["Local Filesystem (.saltrack USB/Folder) + Drive REST"]
    end

    subgraph Web["Web / PWA (https://saltracker.pages.dev/)"]
        IDB["IndexedDB (Dexie.js)<br/>+ Web Crypto API (AES-GCM)"]
        WebKey["Web Crypto Wrapped DEK<br/>(+ Passphrase / Recovery Methods)"]
        HTTPS["HTTPS OAuth Redirect<br/>(Google Identity Services)"]
        BrowserDL["Browser File Save/Import + Drive REST"]
    end

    StorageIface --> SQLCipher
    StorageIface --> IDB
    KeyIface --> Keychain
    KeyIface --> WebKey
    OAuthIface --> Loopback
    OAuthIface --> HTTPS
    BackupIface --> FS
    BackupIface --> BrowserDL
```

---

## 2. Local-First Adapter Pattern

Every domain module interacts exclusively with TypeScript interfaces—never directly with SQLite, IndexedDB, `window.crypto`, or Tauri IPC commands.

### Core Adapter Contracts

| Adapter | Responsibility | Tauri v2 Implementation | Web / PWA Implementation |
| :--- | :--- | :--- | :--- |
| `StorageAdapter` | Atomic CRUD, transactions, queries, FY rollover recalculations, soft-delete enforcement, migrations | Rust + SQLite + SQLCipher (AES-256) | Dexie.js (IndexedDB) with Web Crypto AES-GCM field/payload encryption |
| `KeyManagerAdapter` | Random DEK generation, secure wrapping/unwrapping, optional App Lock (PIN/Biometric), recovery verification | Windows Credential Manager (DPAPI), macOS Keychain, Android Keystore, Linux Secret Service + explicit passphrase prompt fallback | Web Crypto API key derivation (`PBKDF2`/`Argon2`) + session-scoped in-memory DEK + recovery wrap slots |
| `OAuthAdapter` | Google OAuth 2.0 authentication, token refresh, revocation handling | Loopback HTTP redirect (`http://localhost:<port>`) or custom URI scheme (`saltrack://`) | Google Identity Services standard HTTPS redirect |
| `BackupAdapter` | Export/import encrypted `.saltrack` snapshots, SHA-256 verification, Drive upload/list/prune | Native file picker / USB path + Google Drive REST API (`appDataFolder` + optional `SalTrack Backups/`) | File System Access / download-upload fallback + Google Drive REST API (`appDataFolder` + optional `SalTrack Backups/`) |
| `ClockGuardAdapter` | Compare system clock against max stored timestamp in `audit_log` / `work_logs` | Shared logic using latest DB timestamp | Shared logic using latest DB timestamp |
| `UpdateAdapter` | App version check & update delivery | GitHub Releases + Tauri Updater plugin | Service Worker / PWA update prompt via Cloudflare Pages |

### Parity Guarantee

- Every schema migration and repository method added to `StorageAdapter` **must** ship with matching Tauri SQLCipher and Web IndexedDB implementations plus unit tests running against a shared contract test suite.
- Transactions involving money (FY edits, cycle settlements, split payouts, migration upgrades) execute **atomically**—any failure rolls back cleanly to the prior state.

---

## 3. Domain Layer & Deterministic Calculation Pipeline

The payroll engine is a **pure, side-effect-free TypeScript package** operating strictly on integer minor units (`bigint` / safe scaled integers) and fixed-decimal quantity strings:

1. **Resolve Active Context:** Company currency, rounding rule (`0.01`, `0.50`, nearest `1`), locked transaction exchange rate, active FY.
2. **Resolve Effective Rate:** Strict hierarchy `Employee-Specific Rate > Role/Department Rate > Global Default Unit Rate`, matched by effective date (`effective_from <= entry_date`).
3. **Evaluate Earnings in Deterministic Order:**
   1. Fixed Base (pro-rated for mid-cycle joiners/exits)
   2. Attendance / Shift adjustment
   3. Unit / Piece-Rate & Task/Milestone earnings
   4. Overtime (daily or weekly threshold × configurable multiplier)
   5. Tiered Target / Quota Bonus
   6. Allowances / Additions
4. **Apply Deductions in Strict Priority Order:**
   1. Statutory / Fixed Deductions
   2. Loan EMIs
   3. Mid-Cycle Advances
   4. Fines / Adjustments
   *(Unrecovered balance rolls forward automatically as an opening debit in the next cycle.)*
5. **Compute Final Net Payable:**
   `Net Payable = Gross Earnings + Bonuses/Allowances - Advances/Deductions + Opening Balance Rollover`

---

## 4. Dual OAuth 2.0 Flow

```mermaid
sequenceDiagram
    participant User
    participant App as SalTrack (Desktop or Web)
    participant OAuth as OAuthAdapter
    participant Google as Google OAuth 2.0
    participant Drive as Google Drive REST API

    User->>App: Click "Connect Google Drive"
    App->>OAuth: startAuth()
    alt Tauri v2 Desktop / Mobile
        OAuth->>Google: Auth Code + PKCE (localhost:<port> or saltrack://)
        Google-->>OAuth: Authorization code via loopback / deep link
        OAuth->>Google: Exchange code for tokens
    else Web / PWA (Cloudflare Pages)
        OAuth->>Google: Auth request via HTTPS redirect (GIS)
        Google-->>OAuth: Token response
    end
    OAuth-->>App: Authenticated session
    App->>App: Encrypt snapshot (.saltrack) + SHA-256 checksum
    App->>Drive: Upload to appDataFolder and/or SalTrack Backups/
    Drive-->>App: Version metadata saved in backups_meta
```

> [!IMPORTANT]
> **Google OAuth Verification Checklist (Before Public Release):**
> - Google OAuth in *Testing* mode caps users at 100 and expires refresh tokens after 7 days.
> - Before wide public launch, complete Google verification: public homepage, privacy policy URL, authorized domain ownership, and a concise scope justification demo video for Drive access (`drive.appdata` / `drive.file`).

---

## 5. Safe Backup & Restore Staging Pipeline

```mermaid
flowchart LR
    Export["Live Encrypted DB"] --> Serialize["Export JSON/SQLite Snapshot<br/>+ Schema Version Header"]
    Serialize --> Hash["Compute SHA-256 Checksum"]
    Hash --> Encrypt["AES-256 Encrypt (.saltrack)"]
    Encrypt --> Dest["Local USB/Folder<br/>and/or Google Drive<br/>(Retain Last 5-10 Versions)"]

    Source["Selected .saltrack File"] --> Stage["Decrypt into Temp Staging Area<br/>(Never Touch Live DB)"]
    Stage --> Verify["Verify SHA-256 Checksum<br/>& Schema Compatibility"]
    Verify -->|Invalid| Abort["Abort Cleanly<br/>Zero Data Loss"]
    Verify -->|Valid| Compare["Show Compare Timestamps<br/>& Record Counts Dialog"]
    Compare -->|Cancel| Abort
    Compare -->|Keep Both| Fork["Save Incoming as Separate Snapshot"]
    Compare -->|Overwrite Local| PreBackup["Auto-Backup Current Live DB"]
    PreBackup --> Swap["Atomic Swap & Run Migrations if Needed"]
```

---

## 6. Deployment & Free-Tier Model

- **Windows Desktop (Phase 1):** Built via Tauri v2 into `.exe` / `.msi`; distributed via **GitHub Releases** with Tauri Updater manifests for free auto-updates. Early unsigned builds include clear documentation explaining SmartScreen prompts.
- **Web Showcase & Downloads ([`https://saltracker.pages.dev/`](https://saltracker.pages.dev/)):** SalTrack is **App-First** — native Windows, macOS, Linux, Android, and iOS builds (Tauri v2 + SQLCipher AES-256) are the primary deliverables. The Cloudflare Pages site serves product showcase, static `/privacy` and `/terms` pages for OAuth verification, GitHub Releases download links, and an optional local browser test bench. Configure build ignore rules / path filters so doc-only commits do not waste free-tier build minutes.
- **Linux & macOS (Phase 3):** Compiled via **GitHub Actions** matrix runners into `.AppImage`, `.deb`, and `.dmg` artifacts.
- **Android & iOS (Phase 4):** Packaged via **Tauri v2 Mobile** into `.apk` / `.aab` and iOS bundles.
- **Zero Recurring Infrastructure:** No custom backend server, no paid SMS/WhatsApp API (`wa.me` deep links only), no paid PDF rendering API (100% client-side).

---

## 7. Planned Repository Structure

```text
saltrack/
├── .github/                  # Issue/PR templates & CI workflows
├── docs/                     # Canonical specification, architecture, schema, security, roadmap
├── src/                      # Shared React + TypeScript + Vite frontend (to be scaffolded)
│   ├── app/                  # App shell, routing, providers, theme, i18n
│   ├── components/           # Reusable UI, virtualized tables, dialogs, banners
│   ├── features/             # Employees, Work Logs, Rates, Pay Cycles, Ledger, Backups, Settings
│   ├── engine/               # Pure integer/BigInt payroll calculation engine
│   ├── adapters/             # StorageAdapter, KeyManagerAdapter, OAuthAdapter, BackupAdapter
│   └── lib/                  # Zod schemas, formatting, PDF/CSV/WhatsApp exporters, ClockGuard
└── src-tauri/                # Tauri v2 Rust shell, SQLCipher integration, OS keychain (to be scaffolded)
```
