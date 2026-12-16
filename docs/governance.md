# Governance

## Publication and confidentiality gate (blocking)

Before any release, publication, or external share, all of the following must hold. This gate is blocking: no exception process is defined.

1. **Secret scan clean.** `git grep` for credential patterns over tracked files, and a history scan, return nothing. `.env*` is untracked; no API keys, tokens, or agent URLs in any artifact.
2. **Snapshot hygiene.** `snapshot.json` files exclude target URLs, credentials, raw responses, and any personal data; they contain only synthetic candidates, parsed decisions, and label-only steps.
3. **Manifest integrity.** `sha256sum -c manifest.sha256` passes in both packs.
4. **Claims traceable.** Every number in README/docs maps to a row in `claim_evidence_matrix.csv` with correct confirmatory/exploratory status.
5. **Checks recorded.** Typecheck, tests, analysis reruns, and (on a normal machine) the production build are recorded with real results, including anything *not* verified.
6. **License decision made.** See below.

Current gate status (2026-12-17): items 1–5 verified in this repository's documentation pass; item 6 is **open** — no license has been declared, so the repository is all-rights-reserved by default and must not be redistributed.

## Responsible use

- This is research tooling for measuring agent reliability. It must not be used to make or inform real hiring, evaluation, or access decisions about people.
- The calibration target is a deterministic synthetic fixture explicitly labelled as not the live agent; never report its output as agent behaviour.
- Stability is not accuracy: a stable wrong decision is still wrong. Reports derived from this repository must carry that caveat.

## Citation and authorship

Author information is derived from the repository commit history (`Aditya <Aditya26189@users.noreply.github.com>`). No ORCID, affiliation, funding statement, or DOI exists; none is fabricated. Cite via [CITATION.cff](../CITATION.cff) or the BibTeX entry in the [README](../README.md#citation). No Zenodo DOI has been minted; obtaining one is future work.

## License status

No `LICENSE` file exists. Until one is added with maintainer approval, default copyright applies: others may view and fork for review but not redistribute or reuse. Adding a license (e.g. MIT or CC-BY-4.0 for docs/data separately) is a maintainer decision, not an automatic one.

## AI assistance disclosure

Development used AI assistance (see `submission/ai_use.md`, `submission-one/ai_use.md`). All numbers were computed by the committed scripts from the frozen snapshot; no result was manually authored.

## Release and changelog policy

- Releases are repository milestones recorded in [CHANGELOG.md](../CHANGELOG.md); no git tags or GitHub releases exist yet.
- Version strings stay at `package.json` `0.1.0` until a tagged release; the package remains `"private": true`.
- Corrections to any published claim are recorded in the changelog and in `claim_evidence_matrix.csv` in the same commit as the evidence change; errors are documented, not hidden (see [evaluation/evaluation-failure-modes.md](evaluation/evaluation-failure-modes.md)).

## Security policy

See [SECURITY.md](../SECURITY.md) for reporting, scope, and handling guarantees.
