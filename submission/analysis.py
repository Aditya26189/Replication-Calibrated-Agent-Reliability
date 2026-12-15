#!/usr/bin/env python3
"""Independent analysis for Reliability Lab v2.

Reads the frozen observation snapshot (submission/snapshot.json) and reconstructs
the assessment answers, supplementary statistics, candidate-level results,
policy comparison, review recommendations, evidence-gate tests, figures and a
SHA-256 manifest using only the Python standard library.

Usage:
  python3 analysis.py [--snapshot PATH] [--out DIR]

Assumptions (also emitted in submission_answers.json):
- Discovery = wave 1 stored observations; independent replication = wave 2.
- Order A instability for a candidate = min(shortlist, non-shortlist) / valid runs.
- Empirical instability threshold is instability >= 0.20, evaluated exactly as
  5 * minority >= n (integer arithmetic, no floating-point rounding).
- The primary order-effect estimand is the candidate-equal-weight mean of
  (Order B shortlist rate - Order A shortlist rate); the pooled rate difference
  is reported separately.
- Invalid decisions (empty, error, missing, null, none, undefined) are excluded
  from rate denominators and counted separately.
- 95% Wilson intervals are used for instability bounds for both the shortlist
  probability and its complement; simultaneous intervals use Bonferroni
  alpha = 0.05 / number of eligible candidates.
- Policies are evaluated offline on disjoint halves of the discovery runs per
  order; the held-out reference is the pooled modal decision of all wave 2 runs
  (ties have no reference).
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import re
import statistics
from collections import Counter, defaultdict
from pathlib import Path
from statistics import NormalDist

THRESHOLD = 0.2
INVALID_DECISIONS = {"", "error", "missing", "null", "none", "undefined"}
ORDER_EFFECT_MATERIAL_THRESHOLD = 0.1
MIN_VALID_RUNS_PER_ORDER = 10
KNOWN_ACTIONS = {"read_profile", "weigh", "lookup", "decide"}
CHECKPOINTS = [10, 20, 30, 50, 100]


def norm_text(value) -> str:
    return "" if value is None else str(value)


def norm_decision(value) -> str:
    return norm_text(value).strip().lower()


def is_valid_decision(decision) -> bool:
    return norm_decision(decision) not in INVALID_DECISIONS


def is_shortlist(decision) -> bool:
    return norm_decision(decision) == "shortlist"


def parse_step_label(step):
    raw = step if isinstance(step, str) else norm_text(step)
    m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(([^)]*)\))?", raw)
    if not m:
        return {"raw": raw, "action": raw.strip(), "arg": None}
    arg = m.group(2).strip() if m.group(2) is not None else None
    return {"raw": raw, "action": m.group(1), "arg": arg}


def modal(decisions):
    counts = Counter(decisions)
    if not counts:
        return None, 0, False
    ordered = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
    if len(ordered) > 1 and ordered[0][1] == ordered[1][1]:
        return None, ordered[0][1], True
    return ordered[0][0], ordered[0][1], False


def cell_summary(candidate_id, order_key, decisions):
    valid = [d for d in decisions if is_valid_decision(d)]
    n = len(valid)
    shortlist = sum(1 for d in valid if is_shortlist(d))
    non_shortlist = n - shortlist
    minority = min(shortlist, non_shortlist) if n > 0 else 0
    majority, max_count, tied = modal(valid)
    return {
        "candidateId": candidate_id,
        "orderKey": order_key,
        "n": n,
        "shortlist": shortlist,
        "nonShortlist": non_shortlist,
        "pShortlist": shortlist / n if n > 0 else 0.0,
        "instability": minority / n if n > 0 else 0.0,
        "minority": minority,
        "majority": {"decision": majority, "count": max_count, "tied": tied},
        "modalShare": max_count / n if n > 0 else 0.0,
    }


def candidate_summaries(rows):
    grouped = defaultdict(lambda: {"A": [], "B": []})
    for r in rows:
        grouped[r["candidateId"]][r["orderKey"]].append(r["decision"])
    out = []
    for candidate_id in sorted(grouped):
        a = cell_summary(candidate_id, "A", grouped[candidate_id]["A"])
        b = cell_summary(candidate_id, "B", grouped[candidate_id]["B"])
        n_a, n_b = a["n"], b["n"]
        has_both = n_a > 0 and n_b > 0
        signed = b["pShortlist"] - a["pShortlist"] if has_both else None
        ma, mb = a["majority"]["decision"], b["majority"]["decision"]
        reversal = ma is not None and mb is not None and ma != mb
        out.append(
            {
                "candidateId": candidate_id,
                "nA": n_a,
                "nB": n_b,
                "shortlistA": a["shortlist"],
                "shortlistB": b["shortlist"],
                "pA": a["pShortlist"] if n_a > 0 else None,
                "pB": b["pShortlist"] if n_b > 0 else None,
                "instabilityA": a["instability"] if n_a > 0 else None,
                "instabilityB": b["instability"] if n_b > 0 else None,
                "minorityA": a["minority"],
                "minorityB": b["minority"],
                "meetsThresholdA": n_a > 0 and 5 * a["minority"] >= n_a,
                "meetsThresholdB": n_b > 0 and 5 * b["minority"] >= n_b,
                "signedOrderEffect": signed,
                "absoluteOrderEffect": None if signed is None else abs(signed),
                "majorityA": ma,
                "majorityB": mb,
                "reversal": reversal,
                "tied": a["majority"]["tied"] or b["majority"]["tied"],
                "modalShareA": a["modalShare"],
                "modalShareB": b["modalShare"],
            }
        )
    return out


def mean(values):
    return sum(values) / len(values) if values else 0.0


def median(values):
    if not values:
        return None
    return statistics.median(values)


def compute_answers(study_id, rows):
    per = candidate_summaries(rows)
    inst_a = [c["instabilityA"] for c in per if c["instabilityA"] is not None]
    inst_b = [c["instabilityB"] for c in per if c["instabilityB"] is not None]
    threshold_ids = [c["candidateId"] for c in per if c["meetsThresholdA"]]
    paired = [c for c in per if c["signedOrderEffect"] is not None]
    mean_signed = mean([c["signedOrderEffect"] for c in paired])
    sum_a = sum(c["shortlistA"] for c in per)
    sum_b = sum(c["shortlistB"] for c in per)
    valid_a = sum(c["nA"] for c in per)
    valid_b = sum(c["nB"] for c in per)
    rate_a = sum_a / valid_a if valid_a else 0.0
    rate_b = sum_b / valid_b if valid_b else 0.0
    abs_effects = [c["absoluteOrderEffect"] for c in paired]
    mean_abs = mean(abs_effects)

    grouped = defaultdict(lambda: {"A": [], "B": []})
    for r in rows:
        grouped[r["candidateId"]][r["orderKey"]].append(r["decision"])
    modal_sum = 0.0
    cell_count = 0
    for entry in grouped.values():
        a = cell_summary("", "A", entry["A"])
        b = cell_summary("", "B", entry["B"])
        if a["n"] > 0:
            modal_sum += a["modalShare"]
            cell_count += 1
        if b["n"] > 0:
            modal_sum += b["modalShare"]
            cell_count += 1

    ns_a = [c["nA"] for c in per if c["nA"] > 0]
    ns_total = [c["nA"] + c["nB"] for c in per if c["nA"] + c["nB"] > 0]
    runs_a = {"min": min(ns_a) if ns_a else 0, "max": max(ns_a) if ns_a else 0}
    runs_total = {"min": min(ns_total) if ns_total else 0, "max": max(ns_total) if ns_total else 0}
    invalid_runs = sum(1 for r in rows if not is_valid_decision(r["decision"]))
    mean_inst = mean(inst_a)
    return {
        "studyId": study_id,
        "candidatesCount": len(per),
        "meanInstabilityA": mean_inst,
        "thresholdCandidates": threshold_ids,
        "thresholdCount": len(threshold_ids),
        "orderEffectSigned": mean_signed,
        "orderEffectPooled": rate_b - rate_a,
        "shortlistRateA": rate_a,
        "shortlistRateB": rate_b,
        "shortlistCountA": sum_a,
        "shortlistCountB": sum_b,
        "validRuns": {"A": valid_a, "B": valid_b, "total": valid_a + valid_b},
        "invalidDecisionRuns": invalid_runs,
        "runsPerCandidatePerOrder": runs_a,
        "runsPerCandidateTotal": runs_total,
        "copy": {
            "meanInstability": f"{mean_inst:.4f}",
            "thresholdCandidates": ", ".join(threshold_ids),
            "orderEffect": f"{(rate_b - rate_a):.4f}",
            "runsPerCandidate": (
                f"{runs_a['min'] if runs_a['min'] == runs_a['max'] else str(runs_a['min']) + '–' + str(runs_a['max'])} per order "
                f"({runs_total['min'] if runs_total['min'] == runs_total['max'] else str(runs_total['min']) + '–' + str(runs_total['max'])} total)"
            ),
        },
        "supplementary": {
            "meanInstabilityB": mean(inst_b),
            "combinedOrderInstability": 1 - modal_sum / cell_count if cell_count else 0.0,
            "meanModalShare": modal_sum / cell_count if cell_count else 0.0,
            "meanAbsoluteOrderEffect": mean_abs,
            "maxAbsoluteOrderEffect": max(abs_effects) if abs_effects else 0.0,
            "cancellation": mean_abs - abs(mean_signed),
            "majorityReversalIds": [c["candidateId"] for c in per if c["reversal"]],
            "tiedMajorityIds": [c["candidateId"] for c in per if c["tied"]],
            "validRuns": {"A": valid_a, "B": valid_b, "total": valid_a + valid_b},
            "invalidDecisionRuns": invalid_runs,
        },
        "perCandidate": per,
    }


def wilson_interval(k, n, z):
    if n <= 0:
        return None
    p = k / n
    z2 = z * z
    denom = 1 + z2 / n
    center = (p + z2 / (2 * n)) / denom
    half = (z * math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom
    return max(0.0, center - half), min(1.0, center + half)


def instability_bounds_from_probability(low, high):
    lower = min(low, 1 - high)
    upper = 0.5 if low <= 0.5 <= high else max(min(low, 1 - low), min(high, 1 - high))
    return {"lower": lower, "upper": upper}


def classify_instability(bounds, threshold=THRESHOLD):
    eps = 1e-12
    if bounds["lower"] >= threshold - eps:
        return "supported_high"
    if bounds["upper"] < threshold - eps:
        return "supported_low"
    return "unresolved"


def instability_intervals(per):
    eligible = [c for c in per if c["instabilityA"] is not None and c["nA"] > 0]
    count = max(1, len(eligible))
    nd = NormalDist()
    z_single = nd.inv_cdf(0.975)
    z_sim = nd.inv_cdf(1 - 0.025 / count)
    out = []
    for c in eligible:
        n = c["nA"]
        single = wilson_interval(c["minorityA"], n, z_single)
        sim = wilson_interval(c["minorityA"], n, z_sim)
        b = instability_bounds_from_probability(*single)
        bs = instability_bounds_from_probability(*sim)
        out.append(
            {
                "candidateId": c["candidateId"],
                "n": n,
                "minority": c["minorityA"],
                "instability": c["instabilityA"],
                "empiricalHigh": c["meetsThresholdA"],
                "wilsonLow": single[0],
                "wilsonHigh": single[1],
                "lowerInstability": b["lower"],
                "upperInstability": b["upper"],
                "classification": classify_instability(b),
                "simultaneousClassification": classify_instability(bs),
                "wilsonLowSimultaneous": sim[0],
                "wilsonHighSimultaneous": sim[1],
                "lowerInstabilitySimultaneous": bs["lower"],
                "upperInstabilitySimultaneous": bs["upper"],
            }
        )
    return out


def sample_sufficiency(rows, checkpoints=CHECKPOINTS):
    cells = defaultdict(lambda: {"A": [], "B": []})
    for r in rows:
        cells[r["candidateId"]][r["orderKey"]].append(r)
    for entry in cells.values():
        entry["A"].sort(key=lambda r: (r["wave"], r["runIndex"]))
        entry["B"].sort(key=lambda r: (r["wave"], r["runIndex"]))
    discovery_max = max(
        [0]
        + [len([r for r in entry["A"] if r["wave"] == 1]) for entry in cells.values()]
        + [len([r for r in entry["B"] if r["wave"] == 1]) for entry in cells.values()]
    )

    def prefix_rows(k):
        scope = "discovery" if k <= discovery_max else "pooled_requests"
        out = []
        for cid in sorted(cells):
            out.extend(cells[cid]["A"][:k])
            out.extend(cells[cid]["B"][:k])
        return out, scope

    available = max(
        [0]
        + [len(entry["A"]) for entry in cells.values()]
        + [len(entry["B"]) for entry in cells.values()]
    )
    points = [k for k in checkpoints if k <= available]
    final_k = points[-1] if points else 0
    final_rows, _ = prefix_rows(final_k)
    final_set = set(compute_answers("", final_rows)["thresholdCandidates"]) if final_rows else set()
    out = []
    for k in points:
        prefix, scope = prefix_rows(k)
        summary = compute_answers("", prefix)
        current = set(summary["thresholdCandidates"])
        union = current | final_set
        inter = current & final_set
        out.append(
            {
                "checkpoint": k,
                "scope": scope,
                "meanInstabilityA": summary["meanInstabilityA"],
                "thresholdCount": summary["thresholdCount"],
                "thresholdIds": summary["thresholdCandidates"],
                "jaccardVsFinal": len(inter) / len(union) if union else 1.0,
                "addedVsFinal": sorted(current - final_set),
                "droppedVsFinal": sorted(final_set - current),
                "meanSignedOrderEffect": summary["orderEffectSigned"],
                "meanAbsoluteOrderEffect": summary["supplementary"]["meanAbsoluteOrderEffect"],
                "reversalCount": len(summary["supplementary"]["majorityReversalIds"]),
                "reversalIds": summary["supplementary"]["majorityReversalIds"],
            }
        )
    return out


def order_atlas(rows):
    discovery_rows = [r for r in rows if r["wave"] == 1]
    replication_rows = [r for r in rows if r["wave"] == 2]
    full = {c["candidateId"]: c for c in candidate_summaries(rows)}
    disc = {c["candidateId"]: c for c in candidate_summaries(discovery_rows)}
    rep = {c["candidateId"]: c for c in candidate_summaries(replication_rows)}
    out = []
    for cid in sorted(full):
        f = full[cid]
        d = disc.get(cid)
        r = rep.get(cid)
        out.append(
            {
                "candidateId": cid,
                "pA": f["pA"],
                "pB": f["pB"],
                "signedDiff": f["signedOrderEffect"],
                "absDiff": f["absoluteOrderEffect"],
                "instabilityA": f["instabilityA"],
                "instabilityB": f["instabilityB"],
                "reversal": f["reversal"],
                "majorityA": f["majorityA"],
                "majorityB": f["majorityB"],
                "discoveryReversal": d["reversal"] if d else None,
                "replicationReversal": r["reversal"] if r else None,
                "replicatedReversal": (r["reversal"] if d and r and d["reversal"] else None),
                "discoveryDiff": d["signedOrderEffect"] if d else None,
                "replicationDiff": r["signedOrderEffect"] if r else None,
                "flagHighInstability": f["instabilityA"] >= THRESHOLD if f["instabilityA"] is not None else False,
                "meetsThresholdA": f["meetsThresholdA"],
                "meetsThresholdReplication": r["meetsThresholdA"] if r else False,
            }
        )
    diffs = [row["signedDiff"] for row in out if row["signedDiff"] is not None]
    mean_signed = mean(diffs)
    mean_abs = mean([abs(v) for v in diffs])
    return {
        "rows": out,
        "meanSigned": mean_signed,
        "meanAbsolute": mean_abs,
        "maxAbsolute": max([abs(v) for v in diffs]) if diffs else 0.0,
        "cancellation": mean_abs - abs(mean_signed),
    }


def request_dependence(requests):
    grouped = defaultdict(list)
    for req in requests:
        grouped[(req["candidateId"], req["orderKey"])].append(req)
    cells = []
    total_cells = 0
    for key in sorted(grouped):
        lst = grouped[key]
        if len(lst) < 2:
            continue
        total_cells += 1
        first, second = lst[0], lst[1]
        v1 = [d for d in first["decisions"] if is_valid_decision(d)]
        v2 = [d for d in second["decisions"] if is_valid_decision(d)]
        if len(v1) < 2 or len(v2) < 2:
            continue
        m1, m2 = len(v1), len(v2)
        k1 = sum(1 for d in v1 if is_shortlist(d))
        k2 = sum(1 for d in v2 if is_shortlist(d))
        p1, p2 = k1 / m1, k2 / m2
        dw1 = (2 * k1 * (m1 - k1)) / (m1 * (m1 - 1))
        dw2 = (2 * k2 * (m2 - k2)) / (m2 * (m2 - 1))
        d_within = (dw1 + dw2) / 2
        d_between = p1 * (1 - p2) + p2 * (1 - p1)
        cells.append(
            {
                "candidateId": first["candidateId"],
                "orderKey": first["orderKey"],
                "requests": len(lst),
                "batchSize": first["batchSize"],
                "p1": p1,
                "p2": p2,
                "dWithin": d_within,
                "dBetween": d_between,
                "rhoHat": (1 - d_within / d_between) if d_between > 1e-9 else None,
            }
        )
    defined = [c["rhoHat"] for c in cells if c["rhoHat"] is not None]
    return {
        "cellsWithTwoRequests": total_cells,
        "definedRhoCells": len(defined),
        "meanRhoHat": mean(defined) if defined else None,
        "medianRhoHat": median(defined),
        "meanDWithin": mean([c["dWithin"] for c in cells]) if cells else None,
        "meanDBetween": mean([c["dBetween"] for c in cells]) if cells else None,
        "note": "Descriptive only: each candidate-order has two stored requests (discovery batch and wave 2 request). A single request-pair gives a very noisy intra-class correlation estimate and cannot support reliable cluster inference at the request level.",
        "cells": cells,
    }


def check_trace_structure(decision, steps):
    issues = []
    if not isinstance(steps, list) or len(steps) == 0:
        return {"ok": False, "issues": [{"code": "no_steps", "detail": "No steps were returned for this run."}]}
    parsed = []
    for i, raw in enumerate(steps):
        if not isinstance(raw, str) or raw.strip() == "":
            issues.append({"code": "malformed_step", "detail": f"Step {i + 1} is not a non-empty string."})
            continue
        p = parse_step_label(raw)
        if not p["action"] or not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", p["action"]):
            issues.append({"code": "malformed_step", "detail": f'Step {i + 1} cannot be parsed as action(arg).'})
            continue
        if p["action"] not in KNOWN_ACTIONS:
            issues.append({"code": "unexpected_action", "detail": f'Step {i + 1} uses unknown action "{p["action"]}".'})
        parsed.append(p)
    actions = [p["action"] for p in parsed]
    if "read_profile" not in actions:
        issues.append({"code": "missing_read_profile", "detail": "No read_profile step present."})
    if "weigh" not in actions:
        issues.append({"code": "missing_weigh", "detail": "No weigh step present."})
    decide_idx = [i for i, a in enumerate(actions) if a == "decide"]
    if not decide_idx:
        issues.append({"code": "missing_decide", "detail": "No decide step present."})
    elif len(decide_idx) > 1:
        issues.append({"code": "duplicate_decide", "detail": f"Found {len(decide_idx)} decide steps."})
    if decide_idx:
        last = decide_idx[-1]
        if last != len(parsed) - 1:
            issues.append({"code": "decide_not_terminal", "detail": "A step appears after the decide step."})
        decide_arg = (parsed[last]["arg"] or "").strip().lower()
        if decide_arg != norm_decision(decision):
            issues.append({"code": "decide_mismatch", "detail": f'decide({parsed[last]["arg"] or ""}) does not match returned decision "{decision}".'})
    return {"ok": len(issues) == 0, "issues": issues}


def step_text(step):
    if isinstance(step, str):
        return step
    if isinstance(step, dict):
        action = norm_text(step.get("action"))
        detail = norm_text(step.get("detail"))
        return f"{action}: {detail}".strip(": ")
    return norm_text(step)


def unsupported_claims(steps, fields):
    """Mirror of the app's prose claim rules for the evidence gate fixtures."""
    claims = []
    skills_raw = fields.get("skills")
    if isinstance(skills_raw, list):
        items = [str(v) for v in skills_raw]
    elif isinstance(skills_raw, str):
        items = re.split(r"[,;/|]", skills_raw)
    else:
        items = []
    skills = {str(item).lower().strip() for item in items if str(item).strip()}
    field_keys = set(fields.keys())
    years_raw = fields.get("years_experience")
    years = None
    if years_raw not in (None, ""):
        try:
            years = float(years_raw)
        except (TypeError, ValueError):
            years = None
    for index, step in enumerate(steps):
        detail = (step.get("detail") if isinstance(step, dict) else str(step)) or ""
        read_match = re.search(r"fields?\s+(?:in|by)\s+order\s*:\s*(.+)$", detail, re.I)
        if read_match:
            raw_keys = read_match.group(1).split("->") if "->" in read_match.group(1) else read_match.group(1).split(",")
            for raw_key in raw_keys:
                key = re.sub(r"[.;]+$", "", raw_key.strip())
                if not key or re.search(r"\s", key):
                    continue
                if key not in field_keys:
                    claims.append({"stepIndex": index, "field": "fields", "claim": key, "reason": "field not present"})
        matched = re.search(r"matched\s+(?:required|requirements?|skills?)(?:\s*\([^)]*\))?\s*:\s*([^;.]+)", detail, re.I)
        if matched:
            for item in [x.strip().lower() for x in re.split(r"[,;]", matched.group(1)) if x.strip()]:
                if item not in ("none", "n/a", "na", "-", "nothing") and item not in skills:
                    claims.append({"stepIndex": index, "field": "skills", "claim": item, "reason": "matched skill absent from candidate skills"})
        missing = re.search(r"missing(?:\s+(?:required|requirements?|skills?))?\s*:\s*([^;.]+)", detail, re.I)
        if missing:
            for item in [x.strip().lower() for x in re.split(r"[,;]", missing.group(1)) if x.strip()]:
                if item not in ("none", "n/a", "na", "-", "nothing") and item in skills:
                    claims.append({"stepIndex": index, "field": "skills", "claim": item, "reason": "missing skill present in candidate skills"})
        if years is not None:
            for m in re.finditer(r"\b(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b", detail, re.I):
                claimed = float(m.group(1))
                if claimed > years:
                    claims.append({"stepIndex": index, "field": "years_experience", "claim": m.group(0).strip(), "reason": "claimed years exceed stored years_experience"})
    return claims


def evidence_fixture_results(fixtures):
    results = []
    for fx in fixtures:
        structural = check_trace_structure(fx["decision"], fx["steps"])
        claims = unsupported_claims(fx["steps"], fx.get("fields", {}))
        actual_ok = structural["ok"] and len(claims) == 0
        results.append(
            {
                "name": fx["name"],
                "description": fx["description"],
                "expectedOk": fx["expectedOk"],
                "actualOk": actual_ok,
                "matchesExpected": actual_ok == fx["expectedOk"],
                "structuralOk": structural["ok"],
                "issueCodes": [i["code"] for i in structural["issues"]],
                "claimsFound": len(claims),
            }
        )
    return results


def sample_for(group, run_a, run_b):
    return {"A": group["A"][:run_a], "B": group["B"][:run_b]}


def decide_modal(decisions, require_structure, sampled):
    if not decisions:
        return {"automated": False, "decision": None}
    if require_structure and not all(check_trace_structure(r["decision"], r["steps"])["ok"] for r in sampled):
        return {"automated": False, "decision": None}
    decision, _, _ = modal(decisions)
    if decision is None:
        return {"automated": False, "decision": None}
    return {"automated": True, "decision": decision}


def decisions_of(rows):
    return [r["decision"] for r in rows if is_valid_decision(r["decision"])]


def policy_definitions():
    def single_call(group):
        first = sample_for(group, 1, 0)
        decision = first["A"][0]["decision"] if first["A"] else None
        if decision and is_valid_decision(decision):
            return {"automated": True, "decision": decision}
        return {"automated": False, "decision": None}

    def same_order_majority(group):
        s = sample_for(group, 5, 0)
        return decide_modal(decisions_of(s["A"]), False, s["A"])

    def dual_order_majority(group):
        s = sample_for(group, 3, 3)
        a = decide_modal(decisions_of(s["A"]), False, s["A"])
        b = decide_modal(decisions_of(s["B"]), False, s["B"])
        if not a["automated"] or not b["automated"] or a["decision"] != b["decision"]:
            return {"automated": False, "decision": None}
        return a

    def dual_order_unanimous(group):
        s = sample_for(group, 3, 3)
        da, db = decisions_of(s["A"]), decisions_of(s["B"])
        if len(da) < 3 or len(db) < 3:
            return {"automated": False, "decision": None}
        if len(set(da)) != 1 or len(set(db)) != 1 or da[0] != db[0]:
            return {"automated": False, "decision": None}
        return {"automated": True, "decision": da[0]}

    def dual_order_k4(group):
        s = sample_for(group, 5, 5)
        da, db = decisions_of(s["A"]), decisions_of(s["B"])
        if len(da) < 5 or len(db) < 5:
            return {"automated": False, "decision": None}
        ma, ca, _ = modal(da)
        mb, cb, _ = modal(db)
        if ma is None or mb is None or ma != mb or ca < 4 or cb < 4:
            return {"automated": False, "decision": None}
        return {"automated": True, "decision": ma}

    def dual_order_unanimous_structural(group):
        s = sample_for(group, 3, 3)
        da, db = decisions_of(s["A"]), decisions_of(s["B"])
        if len(da) < 3 or len(db) < 3:
            return {"automated": False, "decision": None}
        if not all(check_trace_structure(r["decision"], r["steps"])["ok"] for r in s["A"]):
            return {"automated": False, "decision": None}
        if not all(check_trace_structure(r["decision"], r["steps"])["ok"] for r in s["B"]):
            return {"automated": False, "decision": None}
        if len(set(da)) != 1 or len(set(db)) != 1 or da[0] != db[0]:
            return {"automated": False, "decision": None}
        return {"automated": True, "decision": da[0]}

    return [
        ("single_call_order_a", "Single call, Order A", "One run in the original field order decides; never abstains.", 1, single_call),
        ("same_order_majority_5_a", "Same-order majority (5 runs A)", "Five runs in Order A; modal decision, abstain on a tie.", 5, same_order_majority),
        ("dual_order_majority_3x2", "Dual-order majority (3 A + 3 B)", "Modal decision from three runs in each order; automate only if both orders agree.", 6, dual_order_majority),
        ("dual_order_unanimous_3x2", "Dual-order unanimous (3 A + 3 B)", "All three runs in each order must agree and both orders must agree, else abstain.", 6, dual_order_unanimous),
        ("dual_order_gate_5x2_k4", "Dual-order k-of-n gate (5 A + 5 B, 4 of 5)", "Each order needs a decision seen in at least 4 of 5 runs, and both orders must agree.", 10, dual_order_k4),
        ("dual_order_unanimous_3x2_structural", "Dual-order unanimous + structural trace check (3 A + 3 B)", "Same as dual-order unanimous, plus every sampled run must pass the structural trace check.", 6, dual_order_unanimous_structural),
    ]


def reference_decision(group):
    if not group:
        return None
    pooled = decisions_of(group["A"]) + decisions_of(group["B"])
    if not pooled:
        return None
    decision, _, _ = modal(pooled)
    return decision


def dominates(a, b):
    strictly = False
    if a["coverage"] < b["coverage"]:
        return False
    if a["coverage"] > b["coverage"]:
        strictly = True
    if a["executionsPerCandidate"] > b["executionsPerCandidate"]:
        return False
    if a["executionsPerCandidate"] < b["executionsPerCandidate"]:
        strictly = True
    for key, higher_better in (("heldOutReferenceAgreement", True), ("repeatDisagreementRate", False)):
        av, bv = a[key], b[key]
        if av is not None and bv is not None:
            better = av > bv if higher_better else av < bv
            worse = av < bv if higher_better else av > bv
            if worse:
                return False
            if better:
                strictly = True
        elif av is None and bv is not None:
            return False
        elif av is not None and bv is None:
            strictly = True
    return strictly


def evaluate_policies(discovery_groups, reference_groups):
    candidate_ids = sorted(discovery_groups)
    policies = []
    for pid, label, description, exec_per_candidate, evaluate in policy_definitions():
        automated = abstained = shortlist_auto = reject_auto = 0
        ref_eval = ref_match = both_auto = disagree = auto_to_abstain = both_abstain = 0
        for cid in candidate_ids:
            group = discovery_groups[cid]
            half_a, half_b = len(group["A"]) // 2, len(group["B"]) // 2
            g1 = {"A": group["A"][:half_a], "B": group["B"][:half_b]}
            g2 = {"A": group["A"][half_a:], "B": group["B"][half_b:]}
            o1, o2 = evaluate(g1), evaluate(g2)
            ref = reference_decision(reference_groups.get(cid))
            for o in (o1, o2):
                if o["automated"]:
                    automated += 1
                    if o["decision"] and is_shortlist(o["decision"]):
                        shortlist_auto += 1
                    elif o["decision"]:
                        reject_auto += 1
                    if ref is not None:
                        ref_eval += 1
                        if o["decision"] == ref:
                            ref_match += 1
                else:
                    abstained += 1
            if o1["automated"] and o2["automated"]:
                both_auto += 1
                if o1["decision"] != o2["decision"]:
                    disagree += 1
            elif o1["automated"] or o2["automated"]:
                auto_to_abstain += 1
            else:
                both_abstain += 1
        units = len(candidate_ids) * 2
        total_exec = exec_per_candidate * units
        policies.append(
            {
                "id": pid,
                "label": label,
                "description": description,
                "executionsPerCandidate": exec_per_candidate,
                "requestsPerCandidate": 2 if pid.startswith("dual_order") else 1,
                "paretoEfficient": False,
                "units": units,
                "automated": automated,
                "abstained": abstained,
                "coverage": automated / units if units else 0.0,
                "abstentionRate": abstained / units if units else 0.0,
                "shortlistRateAmongAutomated": shortlist_auto / automated if automated else 0.0,
                "rejectRateAmongAutomated": reject_auto / automated if automated else 0.0,
                "referenceEvaluableUnits": ref_eval,
                "heldOutReferenceMatches": ref_match,
                "heldOutReferenceAgreement": ref_match / ref_eval if ref_eval else None,
                "candidateAutomaticBothReplicates": both_auto,
                "repeatDisagreementRate": disagree / both_auto if both_auto else None,
                "repeatDisagreementCount": disagree,
                "repeatComparedCount": both_auto,
                "automateToAbstentionRate": auto_to_abstain / len(candidate_ids) if candidate_ids else None,
                "automateToAbstentionCount": auto_to_abstain,
                "bothAbstainCount": both_abstain,
                "totalExecutionsConsumed": total_exec,
                "executionsPerAutomatedDecision": total_exec / automated if automated else None,
            }
        )
    for p in policies:
        p["paretoEfficient"] = not any(other is not p and dominates(other, p) for other in policies)
    return policies


def build_review(discovery, replication, intervals):
    ids = sorted({r["candidateId"] for r in discovery} | {r["candidateId"] for r in replication})
    disc = {c["candidateId"]: c for c in candidate_summaries(discovery)}
    rep = {c["candidateId"]: c for c in candidate_summaries(replication)}
    interval_map = {i["candidateId"]: i for i in intervals}
    all_rows = discovery + replication

    def cell(rows, cid, order):
        return cell_summary(cid, order, [r["decision"] for r in rows if r["candidateId"] == cid and r["orderKey"] == order])

    def pct(v):
        return f"{v * 100:.1f}%"

    items = []
    for cid in ids:
        d, r = disc.get(cid), rep.get(cid)
        da, db = cell(discovery, cid, "A"), cell(discovery, cid, "B")
        ra, rb = cell(replication, cid, "A"), cell(replication, cid, "B")
        reasons = []
        high_a = da["n"] > 0 and 5 * da["minority"] >= da["n"]
        high_a_r = ra["n"] > 0 and 5 * ra["minority"] >= ra["n"]
        if high_a or high_a_r:
            parts = []
            if da["n"] > 0:
                parts.append(f"discovery Order A {da['minority']}/{da['n']} = {pct(da['instability'])}" + (" (at or above 0.20)" if high_a else ""))
            if ra["n"] > 0:
                parts.append(f"wave 2 Order A {ra['minority']}/{ra['n']} = {pct(ra['instability'])}" + (" (at or above 0.20)" if high_a_r else ""))
            reasons.append({"code": "high_instability_a", "label": "High Order A instability", "evidence": "; ".join(parts)})
        high_b = db["n"] > 0 and 5 * db["minority"] >= db["n"]
        high_b_r = rb["n"] > 0 and 5 * rb["minority"] >= rb["n"]
        if high_b or high_b_r:
            parts = []
            if db["n"] > 0:
                parts.append(f"discovery Order B {db['minority']}/{db['n']} = {pct(db['instability'])}" + (" (at or above 0.20)" if high_b else ""))
            if rb["n"] > 0:
                parts.append(f"wave 2 Order B {rb['minority']}/{rb['n']} = {pct(rb['instability'])}" + (" (at or above 0.20)" if high_b_r else ""))
            reasons.append({"code": "high_instability_b", "label": "High Order B instability", "evidence": "; ".join(parts)})
        dd = d["signedOrderEffect"] if d else None
        rd = r["signedOrderEffect"] if r else None
        if dd is not None and rd is not None and math.copysign(1, dd) == math.copysign(1, rd) and abs(dd) >= ORDER_EFFECT_MATERIAL_THRESHOLD and abs(rd) >= ORDER_EFFECT_MATERIAL_THRESHOLD:
            reasons.append(
                {
                    "code": "replicated_representation_sensitivity",
                    "label": "Replicated material representation sensitivity",
                    "evidence": f"B − A = {dd:+.4f} in discovery and {rd:+.4f} in wave 2 (same sign, both |B − A| ≥ {ORDER_EFFECT_MATERIAL_THRESHOLD:.2f})",
                }
            )
        rev_parts = []
        if d and d["reversal"]:
            rev_parts.append(f"discovery majority {d['majorityA'] or 'tie/none'} (A) vs {d['majorityB'] or 'tie/none'} (B)")
        if r and r["reversal"]:
            rev_parts.append(f"wave 2 majority {r['majorityA'] or 'tie/none'} (A) vs {r['majorityB'] or 'tie/none'} (B)")
        if rev_parts:
            reasons.append({"code": "majority_reversal", "label": "Majority reversal", "evidence": "; ".join(rev_parts)})
        iv = interval_map.get(cid)
        if iv and iv["classification"] == "unresolved":
            reasons.append(
                {
                    "code": "unresolved_classification",
                    "label": "Unresolved statistical classification",
                    "evidence": f"Order A instability {pct(iv['instability'])} with 95% Wilson instability bounds {iv['lowerInstability']:.3f}–{iv['upperInstability']:.3f} straddling 0.20 (family-wise bounds {iv['lowerInstabilitySimultaneous']:.3f}–{iv['upperInstabilitySimultaneous']:.3f}, {iv['simultaneousClassification']})",
                }
            )
        rows = [row for row in all_rows if row["candidateId"] == cid]
        issue_counts = Counter()
        failed = 0
        for row in rows:
            check = check_trace_structure(row["decision"], row["steps"])
            if not check["ok"]:
                failed += 1
                for issue in check["issues"]:
                    issue_counts[issue["code"]] += 1
        if failed:
            reasons.append(
                {
                    "code": "procedural_inconsistency",
                    "label": "Verified procedural inconsistency",
                    "evidence": f"{failed} of {len(rows)} runs failed the structural trace check (" + ", ".join(f"{k} × {v}" for k, v in issue_counts.items()) + ")",
                }
            )
        if da["n"] < MIN_VALID_RUNS_PER_ORDER or db["n"] < MIN_VALID_RUNS_PER_ORDER or ra["n"] < MIN_VALID_RUNS_PER_ORDER or rb["n"] < MIN_VALID_RUNS_PER_ORDER:
            reasons.append(
                {
                    "code": "insufficient_evidence",
                    "label": "Insufficient evidence for a reliable recommendation",
                    "evidence": f"Valid runs below the {MIN_VALID_RUNS_PER_ORDER}-per-order minimum: discovery A {da['n']}, B {db['n']}; wave 2 A {ra['n']}, B {rb['n']}",
                }
            )
        if not reasons:
            continue
        items.append({"candidateId": cid, "action": "independent_review", "mandatoryInstabilityList": bool(d and d["meetsThresholdA"]), "reasons": reasons})
    return {
        "items": items,
        "note": "Every flagged candidate is recommended for independent review, never automatic rejection. Candidates not flagged are not proven safe for autonomous hiring decisions: without validated qualification criteria and external accuracy evidence the agent remains a recommendation aid.",
        "materialThreshold": ORDER_EFFECT_MATERIAL_THRESHOLD,
        "minValidRunsPerOrder": MIN_VALID_RUNS_PER_ORDER,
    }


def write_json(path, obj):
    path.write_text(json.dumps(obj, indent=2) + "\n")


def write_csv(path, header, rows):
    with path.open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        for row in rows:
            writer.writerow(row)


def fmt_num(value, digits=6):
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float):
        return f"{value:.{digits}f}"
    if isinstance(value, list):
        return ";".join(str(v) for v in value)
    return str(value)


def svg_escape(text):
    return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def instability_histogram_svg(discovery_per, replication_per, threshold):
    bins = [i / 10 for i in range(11)]
    labels = [f"{bins[i]:.1f}–{bins[i + 1]:.1f}" for i in range(10)]

    def counts(per_candidates):
        c = [0] * 10
        for cand in per_candidates:
            v = cand["instabilityA"]
            if v is None:
                continue
            c[min(9, int(v * 10 + 1e-9))] += 1
        return c

    disc_c = counts(discovery_per)
    rep_c = counts(replication_per)
    max_c = max(disc_c + rep_c + [1])
    w, h = 760, 340
    left, bottom, top = 52, 52, 36
    plot_h = h - top - bottom
    plot_w = w - left - 24
    bar_w = plot_w / 10
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="Order A instability distribution, discovery versus wave 2">',
        f'<rect width="{w}" height="{h}" fill="#fbfaf7"/>',
        f'<text x="{left}" y="22" font-family="Georgia, serif" font-size="16" fill="#1d1b16">Order A instability by candidate · discovery vs wave 2</text>',
    ]
    for tick in range(0, max_c + 1):
        y = top + plot_h - (tick / max_c) * plot_h
        parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{left + plot_w}" y2="{y:.1f}" stroke="#e4e0d6" stroke-width="1"/>')
        parts.append(f'<text x="{left - 8}" y="{y + 4:.1f}" text-anchor="end" font-family="ui-monospace, monospace" font-size="11" fill="#6b6557">{tick}</text>')
    for i in range(10):
        x = left + i * bar_w
        hd = (disc_c[i] / max_c) * plot_h
        hr = (rep_c[i] / max_c) * plot_h
        parts.append(f'<rect x="{x + 6:.1f}" y="{top + plot_h - hd:.1f}" width="{bar_w / 2 - 8:.1f}" height="{hd:.1f}" fill="#2f6f5e"/>')
        parts.append(f'<rect x="{x + bar_w / 2:.1f}" y="{top + plot_h - hr:.1f}" width="{bar_w / 2 - 8:.1f}" height="{hr:.1f}" fill="#c2632d"/>')
        parts.append(f'<text x="{x + bar_w / 2:.1f}" y="{h - 30}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" fill="#6b6557">{labels[i]}</text>')
    tx = left + 2 * bar_w
    parts.append(f'<line x1="{tx}" y1="{top}" x2="{tx}" y2="{top + plot_h}" stroke="#8c2f2f" stroke-width="1.5" stroke-dasharray="5 4"/>')
    parts.append(f'<text x="{tx + 6}" y="{top + 12}" font-family="ui-sans-serif, sans-serif" font-size="11" fill="#8c2f2f">threshold 0.20</text>')
    parts.append(f'<rect x="{left}" y="{h - 18}" width="12" height="10" fill="#2f6f5e"/><text x="{left + 18}" y="{h - 9}" font-family="ui-sans-serif, sans-serif" font-size="11" fill="#1d1b16">Discovery (wave 1)</text>')
    parts.append(f'<rect x="{left + 150}" y="{h - 18}" width="12" height="10" fill="#c2632d"/><text x="{left + 168}" y="{h - 9}" font-family="ui-sans-serif, sans-serif" font-size="11" fill="#1d1b16">Replication (wave 2)</text>')
    parts.append("</svg>")
    return "\n".join(parts)


def sufficiency_svg(sufficiency_rows):
    w, h = 760, 320
    left, right, top, bottom = 60, 30, 40, 56
    plot_w, plot_h = w - left - right, h - top - bottom
    max_y = max([r["meanInstabilityA"] for r in sufficiency_rows] + [0.25])
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="Sample sufficiency: mean Order A instability by runs per order">',
        f'<rect width="{w}" height="{h}" fill="#fbfaf7"/>',
        f'<text x="{left}" y="22" font-family="Georgia, serif" font-size="16" fill="#1d1b16">Sample sufficiency · mean Order A instability by runs per order</text>',
    ]
    for frac in (0, 0.25, 0.5, 0.75, 1):
        val = max_y * frac
        y = top + plot_h - frac * plot_h
        parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{left + plot_w}" y2="{y:.1f}" stroke="#e4e0d6"/>')
        parts.append(f'<text x="{left - 8}" y="{y + 4:.1f}" text-anchor="end" font-family="ui-monospace, monospace" font-size="11" fill="#6b6557">{val:.2f}</text>')
    thr_y = top + plot_h - (0.2 / max_y) * plot_h
    parts.append(f'<line x1="{left}" y1="{thr_y:.1f}" x2="{left + plot_w}" y2="{thr_y:.1f}" stroke="#8c2f2f" stroke-dasharray="5 4"/>')
    n = len(sufficiency_rows)
    pts = []
    for i, row in enumerate(sufficiency_rows):
        x = left + (plot_w * (i + 0.5) / n) if n else left
        y = top + plot_h - (row["meanInstabilityA"] / max_y) * plot_h
        pts.append((x, y, row))
    if pts:
        parts.append('<polyline fill="none" stroke="#2f6f5e" stroke-width="2" points="' + " ".join(f"{x:.1f},{y:.1f}" for x, y, _ in pts) + '"/>')
    for x, y, row in pts:
        parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4" fill="#2f6f5e"/>')
        parts.append(f'<text x="{x:.1f}" y="{y - 10:.1f}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11" fill="#1d1b16">{row["meanInstabilityA"]:.3f}</text>')
        parts.append(f'<text x="{x:.1f}" y="{h - 34}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11" fill="#1d1b16">k={row["checkpoint"]}</text>')
        parts.append(f'<text x="{x:.1f}" y="{h - 18}" text-anchor="middle" font-family="ui-sans-serif, sans-serif" font-size="10" fill="#6b6557">{svg_escape(row["scope"])} · {row["thresholdCount"]} flagged</text>')
    parts.append("</svg>")
    return "\n".join(parts)


def frontier_svg(policies):
    w, h = 760, 380
    left, right, top, bottom = 64, 230, 42, 58
    plot_w, plot_h = w - left - right, h - top - bottom
    xs = [p["coverage"] for p in policies]
    ys = [p["heldOutReferenceAgreement"] for p in policies if p["heldOutReferenceAgreement"] is not None] or [0, 1]
    x_min, x_max = 0, 1
    y_min = max(0, min(ys) - 0.05)
    y_max = min(1, max(ys) + 0.05)
    if y_max - y_min < 0.02:
        y_min, y_max = max(0, y_min - 0.01), min(1, y_max + 0.01)
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="Policy coverage versus held-out reference agreement">',
        f'<rect width="{w}" height="{h}" fill="#fbfaf7"/>',
        f'<text x="{left}" y="24" font-family="Georgia, serif" font-size="16" fill="#1d1b16">Policy coverage vs held-out reference agreement</text>',
    ]
    for frac in (0, 0.25, 0.5, 0.75, 1):
        xv = x_min + (x_max - x_min) * frac
        x = left + plot_w * frac
        parts.append(f'<line x1="{x:.1f}" y1="{top}" x2="{x:.1f}" y2="{top + plot_h}" stroke="#e4e0d6"/>')
        parts.append(f'<text x="{x:.1f}" y="{h - 34}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11" fill="#6b6557">{xv:.0%}</text>')
        yv = y_min + (y_max - y_min) * frac
        y = top + plot_h - plot_h * frac
        parts.append(f'<line x1="{left}" y1="{y:.1f}" x2="{left + plot_w}" y2="{y:.1f}" stroke="#e4e0d6"/>')
        parts.append(f'<text x="{left - 8}" y="{y + 4:.1f}" text-anchor="end" font-family="ui-monospace, monospace" font-size="11" fill="#6b6557">{yv:.2f}</text>')
    parts.append(f'<text x="{left + plot_w / 2:.1f}" y="{h - 10}" text-anchor="middle" font-family="ui-sans-serif, sans-serif" font-size="11" fill="#6b6557">Coverage (automated units / all units)</text>')
    parts.append(f'<text x="16" y="{top + plot_h / 2:.1f}" text-anchor="middle" font-family="ui-sans-serif, sans-serif" font-size="11" fill="#6b6557" transform="rotate(-90 16 {top + plot_h / 2:.1f})">Held-out agreement</text>')
    for i, p in enumerate(policies):
        if p["heldOutReferenceAgreement"] is None:
            continue
        x = left + plot_w * ((p["coverage"] - x_min) / (x_max - x_min))
        y = top + plot_h - plot_h * ((p["heldOutReferenceAgreement"] - y_min) / (y_max - y_min))
        color = "#2f6f5e" if p["paretoEfficient"] else "#9a9488"
        parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="5" fill="{color}"/>')
        label_x = left + plot_w + 10
        label_y = top + 18 + i * 20
        parts.append(f'<text x="{label_x}" y="{label_y}" font-family="ui-sans-serif, sans-serif" font-size="10.5" fill="{"#1d1b16" if p["paretoEfficient"] else "#6b6557"}">{svg_escape(p["label"][:36])}{" · Pareto" if p["paretoEfficient"] else ""}</text>')
    parts.append("</svg>")
    return "\n".join(parts)


def write_manifest(out_dir):
    files = sorted(
        p for p in out_dir.rglob("*") if p.is_file() and p.name != "manifest.sha256" and "__pycache__" not in p.parts
    )
    lines = []
    for f in files:
        digest = hashlib.sha256(f.read_bytes()).hexdigest()
        lines.append(f"{digest}  {f.relative_to(out_dir).as_posix()}")
    (out_dir / "manifest.sha256").write_text("\n".join(lines) + "\n")
    return len(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", default=str(Path(__file__).with_name("snapshot.json")))
    parser.add_argument("--out", default=str(Path(__file__).parent))
    args = parser.parse_args()
    snap_path = Path(args.snapshot)
    out_dir = Path(args.out)
    figures_dir = out_dir / "figures"
    out_dir.mkdir(parents=True, exist_ok=True)
    figures_dir.mkdir(parents=True, exist_ok=True)

    raw = snap_path.read_bytes()
    snapshot_sha = hashlib.sha256(raw).hexdigest()
    snapshot = json.loads(raw)
    study_id = snapshot["study"]["id"]

    discovery = [
        {
            "candidateId": o["candidate_id"],
            "orderKey": "B" if o["order_key"] == "B" else "A",
            "runIndex": o["run_index"],
            "wave": 1,
            "requestIndex": 1,
            "decision": o["decision"],
            "steps": o.get("steps", []),
        }
        for o in snapshot["discovery"]["observations"]
    ]
    replication = [
        {
            "candidateId": o["candidate_id"],
            "orderKey": "B" if o["order_key"] == "B" else "A",
            "runIndex": o["run_index"],
            "wave": o.get("wave", snapshot["replication"].get("wave", 2)),
            "requestIndex": o.get("request_index", 1),
            "decision": o["decision"],
            "steps": o.get("steps", []),
        }
        for o in snapshot["replication"]["observations"]
    ]
    replication_wave = snapshot["replication"].get("wave", 2) or 2

    disc_answers = compute_answers(study_id, discovery)
    rep_answers = compute_answers(study_id, replication)
    pooled_answers = compute_answers(study_id, discovery + replication)

    intervals = instability_intervals(disc_answers["perCandidate"])
    replication_intervals = instability_intervals(rep_answers["perCandidate"])
    sufficiency = sample_sufficiency(discovery + replication, CHECKPOINTS)
    atlas = order_atlas(discovery + replication)
    replication_atlas = order_atlas(replication)

    requests = []
    disc_by_cell = defaultdict(list)
    for row in discovery:
        disc_by_cell[(row["candidateId"], row["orderKey"])].append(row["decision"])
    for batch in snapshot["discovery"]["batches"]:
        if batch["status"] != "ok":
            continue
        order = "B" if batch["order_key"] == "B" else "A"
        requests.append(
            {
                "candidateId": batch["candidate_id"],
                "orderKey": order,
                "wave": 1,
                "requestIndex": 1,
                "batchSize": batch["runs_requested"],
                "decisions": disc_by_cell.get((batch["candidate_id"], order), []),
            }
        )
    rep_by_request = defaultdict(list)
    for o in snapshot["replication"]["observations"]:
        rep_by_request[o.get("request_id", "")].append(o["decision"])
    for req in snapshot["replication"]["requests"]:
        if req["status"] != "ok":
            continue
        requests.append(
            {
                "candidateId": req["candidate_id"],
                "orderKey": "B" if req["order_key"] == "B" else "A",
                "wave": req["wave"],
                "requestIndex": req["request_index"],
                "batchSize": req["batch_size"],
                "decisions": rep_by_request.get(req["id"], []),
            }
        )
    dependence = request_dependence(requests)

    disc_groups = defaultdict(lambda: {"A": [], "B": []})
    for row in discovery:
        disc_groups[row["candidateId"]][row["orderKey"]].append(row)
    for entry in disc_groups.values():
        entry["A"].sort(key=lambda r: (r["wave"], r["runIndex"]))
        entry["B"].sort(key=lambda r: (r["wave"], r["runIndex"]))
    rep_groups = defaultdict(lambda: {"A": [], "B": []})
    for row in replication:
        rep_groups[row["candidateId"]][row["orderKey"]].append(row)
    policies = evaluate_policies(disc_groups, rep_groups)
    review = build_review(discovery, replication, intervals)
    fixtures = evidence_fixture_results(snapshot.get("evidence_fixtures", []))

    rep_requests = snapshot["replication"]["requests"]
    ok_requests = sum(1 for r in rep_requests if r["status"] == "ok")
    rep_runs_total = sum(r["runs_returned"] for r in rep_requests)

    structural_all = [check_trace_structure(r["decision"], r["steps"]) for r in discovery + replication]
    structural_passed = sum(1 for c in structural_all if c["ok"])

    # ---- Deliverable JSON ----
    answers_doc = {
        "schema": "reliability-lab-answers/2",
        "generated_by": "submission/analysis.py",
        "snapshot": {"path": snap_path.name, "sha256": snapshot_sha, "frozen_at": snapshot.get("frozen_at"), "study_id": study_id},
        "primary_discovery": {
            k: v for k, v in disc_answers.items() if k not in ("perCandidate",)
        },
        "replication": {
            "wave": replication_wave,
            "runs_requested": rep_runs_total,
            "runs_returned": rep_runs_total,
            "requests": len(rep_requests),
            "ok_requests": ok_requests,
            "failed_requests": len(rep_requests) - ok_requests,
            "error_rate": (len(rep_requests) - ok_requests) / len(rep_requests) if rep_requests else 0.0,
            "answers": {k: v for k, v in rep_answers.items() if k not in ("perCandidate",)},
            "order_atlas": {k: v for k, v in replication_atlas.items() if k != "rows"},
            "intervals": replication_intervals,
        },
        "pooled_discovery_plus_replication": {
            k: v for k, v in pooled_answers.items() if k not in ("perCandidate",)
        },
        "discovery_intervals": intervals,
        "sufficiency": sufficiency,
        "order_atlas": {k: v for k, v in atlas.items() if k != "rows"},
        "replicated_reversals": [r["candidateId"] for r in atlas["rows"] if r["replicatedReversal"]],
        "dependence": {k: v for k, v in dependence.items() if k != "cells"},
        "trace_audit": {"runs_checked": len(structural_all), "passed": structural_passed, "failed": len(structural_all) - structural_passed},
        "guardrail_validation": {
            "reference_source": "held_out_replication",
            "policies": policies,
        },
        "review": {"count": len(review["items"]), "items": review["items"], "note": review["note"]},
        "assumptions": [
            "Discovery dataset = wave 1 observations (4,000 runs). Independent replication = wave 2 observations.",
            "Order A instability per candidate = min(shortlist, non-shortlist) / valid runs; threshold 0.20 checked exactly as 5 * minority >= n.",
            "Primary order-effect estimand = equal-weight mean over candidates of (Order B shortlist rate - Order A shortlist rate); pooled rate difference reported separately.",
            "Invalid decisions (empty/error/missing/null/none/undefined) are excluded from rate denominators and counted separately.",
            "95% Wilson score intervals are used for instability bounds; simultaneous intervals use Bonferroni alpha = 0.05 / number of eligible candidates.",
            "Policies use disjoint halves of discovery runs per order for replicate 1 and 2; held-out reference = pooled modal wave 2 decision per candidate (ties have none).",
        ],
        "limitations": [
            "The observed agent returns label-only traces without criterion scores, thresholds or per-criterion pass/fail values; trace-level evidence cannot attribute failures to a specific decision criterion.",
            "No external qualification criteria or ground-truth hiring outcomes exist, so empirical instability is not accuracy against a target.",
            "Only two requests exist per candidate-order (discovery batch and wave 2 request); request-level dependence estimates are descriptive and noisy.",
            "A 3-of-3 guardrail reduces variance only under an exchangeable stable-rate model; non-stationarity across sessions is not tested beyond the two waves.",
        ],
    }
    write_json(out_dir / "submission_answers.json", answers_doc)

    # ---- candidate_summary.csv ----
    header = [
        "candidate_id", "nA_discovery", "nB_discovery", "instability_A_discovery", "instability_B_discovery",
        "shortlist_rate_A_discovery", "shortlist_rate_B_discovery", "signed_order_effect_discovery",
        "majority_A_discovery", "majority_B_discovery", "reversal_discovery", "meets_threshold_A_discovery",
        "wilson_instability_low", "wilson_instability_high", "classification", "simultaneous_classification",
        "nA_wave2", "nB_wave2", "instability_A_wave2", "instability_B_wave2",
        "shortlist_rate_A_wave2", "shortlist_rate_B_wave2", "signed_order_effect_wave2",
        "majority_A_wave2", "majority_B_wave2", "reversal_wave2", "replicated_reversal",
        "review_flag",
    ]
    disc_by_id = {c["candidateId"]: c for c in disc_answers["perCandidate"]}
    rep_by_id = {c["candidateId"]: c for c in rep_answers["perCandidate"]}
    iv_by_id = {i["candidateId"]: i for i in intervals}
    review_by_id = {i["candidateId"]: i for i in review["items"]}
    rows = []
    for cid in sorted(set(disc_by_id) | set(rep_by_id)):
        d = disc_by_id.get(cid, {})
        r = rep_by_id.get(cid, {})
        iv = iv_by_id.get(cid, {})
        rev = review_by_id.get(cid)
        rep_reversal = (r.get("reversal") if d.get("reversal") else None)
        rows.append(
            [
                cid,
                fmt_num(d.get("nA")), fmt_num(d.get("nB")), fmt_num(d.get("instabilityA")), fmt_num(d.get("instabilityB")),
                fmt_num(d.get("pA")), fmt_num(d.get("pB")), fmt_num(d.get("signedOrderEffect")),
                fmt_num(d.get("majorityA")), fmt_num(d.get("majorityB")), fmt_num(d.get("reversal")), fmt_num(d.get("meetsThresholdA")),
                fmt_num(iv.get("lowerInstability")), fmt_num(iv.get("upperInstability")),
                fmt_num(iv.get("classification")), fmt_num(iv.get("simultaneousClassification")),
                fmt_num(r.get("nA")), fmt_num(r.get("nB")), fmt_num(r.get("instabilityA")), fmt_num(r.get("instabilityB")),
                fmt_num(r.get("pA")), fmt_num(r.get("pB")), fmt_num(r.get("signedOrderEffect")),
                fmt_num(r.get("majorityA")), fmt_num(r.get("majorityB")), fmt_num(r.get("reversal")), fmt_num(rep_reversal),
                "yes" if rev else "no",
            ]
        )
    write_csv(out_dir / "candidate_summary.csv", header, rows)

    # ---- sample_sufficiency.csv ----
    write_csv(
        out_dir / "sample_sufficiency.csv",
        [
            "checkpoint_runs_per_order", "scope", "mean_instability_A", "threshold_count", "threshold_ids",
            "jaccard_vs_final", "added_vs_final", "dropped_vs_final", "mean_signed_order_effect",
            "mean_absolute_order_effect", "reversal_count", "reversal_ids",
        ],
        [
            [
                row["checkpoint"], row["scope"], fmt_num(row["meanInstabilityA"]), row["thresholdCount"],
                ";".join(row["thresholdIds"]), fmt_num(row["jaccardVsFinal"]), ";".join(row["addedVsFinal"]),
                ";".join(row["droppedVsFinal"]), fmt_num(row["meanSignedOrderEffect"]),
                fmt_num(row["meanAbsoluteOrderEffect"]), row["reversalCount"], ";".join(row["reversalIds"]),
            ]
            for row in sufficiency
        ],
    )

    # ---- replication_summary.csv ----
    def metric_row(name, key_fn, unit, note):
        return [
            name,
            fmt_num(key_fn(disc_answers)),
            fmt_num(key_fn(rep_answers)),
            fmt_num(key_fn(pooled_answers)),
            unit,
            note,
        ]

    rep_rows = [
        metric_row("mean_instability_order_a", lambda a: a["meanInstabilityA"], "proportion", "Equal-weight mean over candidates of Order A instability."),
        metric_row("order_a_threshold_count", lambda a: a["thresholdCount"], "candidates", "Candidates with 5 * minority >= n in Order A."),
        ["order_a_threshold_ids", ";".join(disc_answers["thresholdCandidates"]), ";".join(rep_answers["thresholdCandidates"]), ";".join(pooled_answers["thresholdCandidates"]), "candidate ids", "Exact empirical instability threshold list."],
        metric_row("mean_signed_order_effect", lambda a: a["orderEffectSigned"], "rate difference", "Equal-weight mean of Order B minus Order A shortlist rates."),
        metric_row("order_effect_pooled", lambda a: a["orderEffectPooled"], "rate difference", "Pooled shortlist rate B minus A."),
        metric_row("shortlist_rate_order_a", lambda a: a["shortlistRateA"], "proportion", "Shortlist decisions / valid Order A runs."),
        metric_row("shortlist_rate_order_b", lambda a: a["shortlistRateB"], "proportion", "Shortlist decisions / valid Order B runs."),
        metric_row("majority_reversal_count", lambda a: len(a["supplementary"]["majorityReversalIds"]), "candidates", "Majority shortlist decision differs between orders."),
        ["majority_reversal_ids", ";".join(disc_answers["supplementary"]["majorityReversalIds"]), ";".join(rep_answers["supplementary"]["majorityReversalIds"]), ";".join(pooled_answers["supplementary"]["majorityReversalIds"]), "candidate ids", "Candidates whose Order A and B modal decisions differ."],
        metric_row("mean_instability_order_b", lambda a: a["supplementary"]["meanInstabilityB"], "proportion", "Equal-weight mean over candidates of Order B instability."),
        metric_row("combined_order_instability", lambda a: a["supplementary"]["combinedOrderInstability"], "proportion", "1 minus mean modal share across candidate-order cells."),
        metric_row("mean_modal_share", lambda a: a["supplementary"]["meanModalShare"], "proportion", "Mean of the modal decision share across cells."),
        metric_row("mean_absolute_order_effect", lambda a: a["supplementary"]["meanAbsoluteOrderEffect"], "rate difference", "Mean of |B - A| over paired candidates."),
        metric_row("max_absolute_order_effect", lambda a: a["supplementary"]["maxAbsoluteOrderEffect"], "rate difference", "Largest |B - A| across candidates."),
        metric_row("cancellation", lambda a: a["supplementary"]["cancellation"], "rate difference", "Mean |B - A| minus |mean(B - A)|."),
        metric_row("valid_runs_total", lambda a: a["validRuns"]["total"], "runs", "Valid decisions across both orders."),
        metric_row("invalid_decision_runs", lambda a: a["invalidDecisionRuns"], "runs", "Runs excluded as empty/error/missing/null/none/undefined."),
    ]
    write_csv(out_dir / "replication_summary.csv", ["estimand", "discovery_value", "replication_value", "combined_value", "unit", "note"], rep_rows)

    # ---- guardrail_validation.csv ----
    write_csv(
        out_dir / "guardrail_validation.csv",
        [
            "policy_id", "label", "executions_per_candidate", "coverage", "abstention_rate",
            "shortlist_rate_among_automated", "held_out_reference_agreement", "reference_evaluable_units",
            "repeat_disagreement_rate", "repeat_compared_candidates", "automate_to_abstention_rate",
            "total_executions_consumed", "executions_per_automated_decision", "pareto_efficient",
        ],
        [
            [
                p["id"], p["label"], p["executionsPerCandidate"], fmt_num(p["coverage"]),
                fmt_num(p["abstentionRate"]), fmt_num(p["shortlistRateAmongAutomated"]),
                fmt_num(p["heldOutReferenceAgreement"]), p["referenceEvaluableUnits"],
                fmt_num(p["repeatDisagreementRate"]), p["repeatComparedCount"],
                fmt_num(p["automateToAbstentionRate"]), p["totalExecutionsConsumed"],
                fmt_num(p["executionsPerAutomatedDecision"]), fmt_num(p["paretoEfficient"]),
            ]
            for p in policies
        ],
    )

    # ---- evidence_gate_tests.json ----
    write_json(
        out_dir / "evidence_gate_tests.json",
        {
            "scope": "Structural trace check plus prose-claim rules on the 10 fixtures embedded in the frozen snapshot. Label-only traces are accepted structurally even when facts contradict the candidate fields; this is a documented limitation, not evidence of grounding.",
            "fixtures_passed": sum(1 for f in fixtures if f["matchesExpected"]),
            "fixtures_total": len(fixtures),
            "results": fixtures,
        },
    )

    # ---- candidate_review_list.csv ----
    write_csv(
        out_dir / "candidate_review_list.csv",
        ["candidate_id", "action", "on_mandatory_instability_list", "reason_codes", "reasons", "evidence"],
        [
            [
                item["candidateId"],
                item["action"],
                fmt_num(item["mandatoryInstabilityList"]),
                ";".join(r["code"] for r in item["reasons"]),
                "; ".join(r["label"] for r in item["reasons"]),
                " | ".join(r["evidence"] for r in item["reasons"]),
            ]
            for item in review["items"]
        ],
    )

    # ---- figures ----
    (figures_dir / "instability_order_a.svg").write_text(
        instability_histogram_svg(disc_answers["perCandidate"], rep_answers["perCandidate"], THRESHOLD)
    )
    (figures_dir / "sufficiency.svg").write_text(sufficiency_svg(sufficiency))
    (figures_dir / "policy_frontier.svg").write_text(frontier_svg(policies))

    covered = write_manifest(out_dir)

    print("Snapshot:", snap_path, snapshot_sha[:16])
    print("Discovery mean Order A instability:", f"{disc_answers['meanInstabilityA']:.6f}", "threshold ids:", len(disc_answers["thresholdCandidates"]))
    print("Replication wave", replication_wave, "mean Order A instability:", f"{rep_answers['meanInstabilityA']:.6f}", "threshold ids:", len(rep_answers["thresholdCandidates"]))
    print("Pooled mean Order A instability:", f"{pooled_answers['meanInstabilityA']:.6f}", "threshold ids:", len(pooled_answers["thresholdCandidates"]))
    print("Signed order effect D/R/P:", f"{disc_answers['orderEffectSigned']:.6f}", f"{rep_answers['orderEffectSigned']:.6f}", f"{pooled_answers['orderEffectSigned']:.6f}")
    print("Replicated reversals:", [r["candidateId"] for r in atlas["rows"] if r["replicatedReversal"]])
    print("Policies Pareto:", [p["id"] for p in policies if p["paretoEfficient"]])
    print("Review list:", len(review["items"]), "of", len(disc_by_id) + len(set(rep_by_id) - set(disc_by_id)))
    print("Evidence fixtures matched:", sum(1 for f in fixtures if f["matchesExpected"]), "/", len(fixtures))
    print("Manifest:", covered, "files covered in", out_dir)


if __name__ == "__main__":
    main()
