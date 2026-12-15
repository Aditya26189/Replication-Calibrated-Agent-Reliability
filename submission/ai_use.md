# AI use

AI coding assistant use was limited to software engineering and analysis support, and every reported number was verified against the stored runs:

- Built the Reliability Lab Next.js application (study runner, storage, metrics, guardrail, forensics UI, research sections) and the collection scripts with an AI coding assistant.
- Wrote and ran `scripts/collect-replication.ts` and `submission/script.py` for live data collection; the agent responses were produced by the provided HyperQuark shortlisting agent, not by an AI model used in this analysis.
- Implemented and cross-checked the statistical analysis twice: in the TypeScript app (`lib/assessment.ts`, `lib/policy.ts`, `lib/evidence.ts`, `lib/review.ts`) and independently in Python (`submission/analysis.py`, standard library only) reading the frozen snapshot. Both implementations agreed on all mandatory answers, candidate-level results, interval classifications, policy metrics and the review list.
- Drafted the memo and audit text with the assistant from computed outputs; factual claims were checked against `submission/submission_answers.json`, `candidate_summary.csv`, `replication_summary.csv`, `guardrail_validation.csv` and `evidence_gate_tests.json`.
- Tests were run and reported as executed; no test results were fabricated.
- No AI tool made hiring decisions, and no external candidates were processed.
