# Submission form — copy-paste answers

All values come from the frozen discovery snapshot (40 candidates x 2 orders x 50 runs = 4,000 runs, 0 errors) in `submission_answers.json`. Memo is `memo.md` (599 words, about one page).

## 1. Mean instability across the 40 candidates (0 to 0.5)

```
0.2145
```

## 2. Candidates with instability of 0.2 or more (ids, comma-separated)

```
C03, C04, C05, C08, C09, C10, C11, C12, C13, C15, C17, C19, C20, C22, C23, C24, C25, C27, C31, C32, C35
```

(21 of 40 candidates; exact 0.20 rule: `5 x minority >= n`.)

## 3. Order effect: shortlist rate b minus a

```
0.0195
```

(Order A shortlist rate 0.5255, Order B 0.5450; candidate-equal-weight mean of B - A.)

## 4. Runs per candidate you used

```
50 per order (100 total)
```

(50 runs with `order=a` and 50 runs with `order=b` for each candidate.)

## 5. Memo, about one page

Paste the full text of `memo.md` (599 words). Covers what was found, what it means, certainty, and limits.

## 6. Your notebook or script (.ipynb, .py, .R, .txt or .md)

Upload `script.py`. It calls the agent API (set `AGENT_URL` to the agent address shown in the brief; 50 runs per candidate per order, 4,000 runs total), writes `runs.csv`, and prints the four form metrics plus the unstable list.

The full independent analysis (standard library only, reads `snapshot.json`, regenerates every number, table and figure) is `analysis.py`; supporting outputs are `submission_answers.json`, `candidate_summary.csv`, `replication_summary.csv`, `guardrail_validation.csv`, `sample_sufficiency.csv`, `candidate_review_list.csv`, `evidence_gate_tests.json`, `research_audit.md`, and `figures/*.svg`.

## 7. A public link to the same work (optional)

Leave blank (no public link).

## 8. How you used AI tools, if at all

Paste the full text of `ai_use.md`.
