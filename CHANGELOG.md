# Changelog

All notable changes to this repository are recorded here. Versions follow semantic versioning once a tagged release exists; until then, sections describe repository milestones.

## Unreleased — Documentation and reproducibility pass (2026-12-17)

- Added research-grade documentation under `docs/` (methodology, statistics, validity, evaluation policies and failure modes, architecture, data model, API, testing, reproduction, artifacts, governance).
- Added root governance files: `CITATION.cff`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`.
- Fixed `submission-one/v3_analysis.py` to create `<out>/figures/` before writing SVGs so it runs on a clean output directory; refreshed its `manifest.sha256` entry.
- Documented verified checks and the one unverified check (full production build in the sandbox).

## v3 — Offline replication-calibrated analysis

- Added `submission-one/`: V3 offline analysis (`v3_analysis.py`), frozen snapshot, replication pack, outcome consistency, cross-wave effect decomposition, matched-compute policy comparison, exact binomial theory, zero-event bounds, trajectory consistency, claim-evidence matrix and benchmark comparison.
- Added reproducible Jupyter notebook and refreshed manifests (`57e6e12`).

## v2 — Discovery and replication submission pack

- Added `submission/`: 4,000-run discovery snapshot, independent Python analysis, wave-2 replication collection, guardrail validation, evidence-gate fixtures, review list, memo and figures (`3813fcb`, `5468fd3`, `4c61fef`).

## v1 — Reliability Lab application

- Scaffolded Next.js 16 workspace; added SQLite schema, agent protocol client, synthetic roster and seeding (`1d86f46`, `675120d`, `2e8a5a6`).
- Added study runner, reliability analysis, persistence service, API routes, UI shell, step forensics, k-of-n guardrail, release bundle and study plan (`141d831`, `0870b59`, `717f678`, `0afe29a`, `c7f797d`, `7ac75f4`, `3c502d9`).

## Release status

- No tagged release, no license declaration, and no Zenodo DOI exist. `package.json` reports `0.1.0` and remains private.
