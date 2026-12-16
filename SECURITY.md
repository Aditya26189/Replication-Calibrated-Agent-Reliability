# Security policy

## Reporting a vulnerability

Report suspected vulnerabilities through the repository's GitHub issue tracker or privately to the maintainer listed in [CITATION.cff](CITATION.cff) at the email/address there. Do not open a public issue containing exploit details or secrets. No formal response SLA is declared for this exploratory research repository.

## Scope and threat model

Reliability Lab is a local research application. It stores study state in a local SQLite file (`data/reliability.db`) and sends HTTP requests to a user-configured target URL. Relevant risks:

- **Credential leakage.** Target API keys or headers may be embedded in `requestTemplate` or target configuration. They must stay in local configuration and never enter the frozen snapshot, logs, exported data, or git.
- **SSRF-style target calls.** The app calls a user-supplied HTTP(S) URL. Only configure targets you trust; there is no authentication layer on the UI/API, so do not expose the app to untrusted networks.
- **Prompt/response content.** Raw target responses may contain personal or confidential data. The snapshot exporter deliberately excludes raw responses; verify exports before sharing.
- **Dependencies.** Third-party npm packages run with the application's privileges.

## Data handling guarantees in the repository

- No credentials, API keys, or `.env` files are tracked; `.env*` is ignored except `.env.example`.
- `submission/snapshot.json` and `submission-one/snapshot.json` exclude agent URLs, keys, and raw responses. They contain synthetic candidates, parsed decisions, and label-only steps.
- Published artifacts are synthetic-data research outputs; no real applicant data is included.

## Hardening recommendations for deployments

- Put the app behind authentication and a network boundary before any multi-user or remote use.
- Do not expose it publicly as-is; API routes have no authorization.
- Run with a dedicated local `DATABASE_PATH` and restrict filesystem permissions on exported data.
- Rotate any target credential used during data collection.
- Prefer HTTPS target URLs. The protocol layer validates HTTP(S) URLs to avoid non-HTTP schemes, but does not block private network addresses.

## Dependency and secret checks

Before release, run a secret scan over tracked files and history, review dependency advisories (`npm audit`), and confirm exported artifacts exclude credentials and personal data.
