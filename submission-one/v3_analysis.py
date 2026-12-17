#!/usr/bin/env python3
"""Reliability Lab V3: replication-calibrated statistical assurance.

Reads the same frozen snapshot as analysis.py and computes the V3 research
layer from the existing 8,000 observations (no API calls, no new data):

- Published-style outcome-consistency metrics (plug-in, unbiased, cross-wave).
- Cross-wave squared order-effect estimation with the exact decomposition
  0.5*(d1^2 + d2^2) = d1*d2 + 0.5*(d1-d2)^2 and leave-one-out sensitivity.
- Discovery-replication order-effect atlas statistics (Pearson, Spearman,
  sign agreement, wave-to-wave change).
- Pooled (100 runs per order) instability classification with Wilson bounds.
- Matched-compute policy battery at 10 total executions against strong
  baselines (same-order, balanced, selective, random abstention, fixed-roster).
- Three-state (S/R/H) transition matrices, conditional contradiction,
  automation instability, full disagreement, repeated coverage.
- Exact binomial policy probabilities for the dual-order k-of-n gate, an
  offline-resampling validation, and a beta-binomial overdispersion sensitivity.
- Zero-event exact 95% upper bound for observed zero repeat disagreements.
- Action-level distributional (JSD) and sequential (normalized Levenshtein)
  trajectory consistency on sampled pairs.

Everything is deterministic (fixed seeds). Standard library only.

Usage: python3 v3_analysis.py [--snapshot PATH] [--out DIR]
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
import sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import NormalDist

sys.path.insert(0, str(Path(__file__).parent))
import analysis as A  # noqa: E402

SEED = 20260207
STATES = ("S", "R", "H")


# ---------- generic stats ----------

def variance(values):
    n = len(values)
    if n < 2:
        return 0.0
    m = A.mean(values)
    return sum((v - m) ** 2 for v in values) / (n - 1)


def pearson(xs, ys):
    n = len(xs)
    if n < 3:
        return None
    mx, my = A.mean(xs), A.mean(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    syy = sum((y - my) ** 2 for y in ys)
    if sxx <= 0 or syy <= 0:
        return None
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    return sxy / math.sqrt(sxx * syy)


def ranks(values):
    order = sorted(range(len(values)), key=lambda i: values[i])
    out = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        avg = (i + j) / 2 + 1
        for k in range(i, j + 1):
            out[order[k]] = avg
        i = j + 1
    return out


def spearman(xs, ys):
    if len(xs) < 3:
        return None
    rx, ry = ranks(xs), ranks(ys)
    if len(set(rx)) < 2 or len(set(ry)) < 2:
        return None
    return pearson(rx, ry)


def binom_pmf(n, k, p):
    if p <= 0 or p >= 1:
        return 1.0 if (k == 0 and p <= 0) or (k == n and p >= 1) else 0.0
    return math.comb(n, k) * p**k * (1 - p) ** (n - k)


def binom_ge(n, k, p):
    return sum(binom_pmf(n, i, p) for i in range(k, n + 1))


def betabinom_pmf(n, k, p, rho):
    if rho <= 0 or rho >= 1 or p <= 0 or p >= 1:
        return binom_pmf(n, k, p)
    a = p * (1 / rho - 1)
    b = (1 - p) * (1 / rho - 1)
    log = (
        math.lgamma(n + 1) - math.lgamma(k + 1) - math.lgamma(n - k + 1)
        + math.lgamma(k + a) - math.lgamma(a)
        + math.lgamma(n - k + b) - math.lgamma(b)
        + math.lgamma(a + b) - math.lgamma(n + a + b)
    )
    return math.exp(log)


def betabinom_ge(n, k, p, rho):
    return sum(betabinom_pmf(n, i, p, rho) for i in range(k, n + 1))


def zero_event_upper_bound(n, alpha=0.05):
    """Exact one-sided upper bound after zero events in n Bernoulli trials."""
    if n <= 0:
        return None
    return 1 - alpha ** (1 / n)


def jsd(p, q, base=2):
    """Jensen-Shannon divergence with given log base (bits when base=2)."""
    half = 0.5
    def kl(x, y):
        s = 0.0
        for xi, yi in zip(x, y):
            if xi > 0 and yi > 0:
                s += xi * math.log(xi / yi, base)
        return s
    m = [half * (pi + qi) for pi, qi in zip(p, q)]
    return half * kl(p, m) + half * kl(q, m)


def levenshtein(a, b):
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


# ---------- data loading (mirrors analysis.main) ----------

def load_rows(snapshot):
    discovery = [
        {
            "candidateId": o["candidate_id"],
            "orderKey": "B" if o["order_key"] == "B" else "A",
            "runIndex": o["run_index"],
            "wave": 1,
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
            "wave": 2,
            "decision": o["decision"],
            "steps": o.get("steps", []),
        }
        for o in snapshot["replication"]["observations"]
    ]
    return discovery, replication


def cell_p(rows, cid, order):
    decisions = A.decisions_of([r for r in rows if r["candidateId"] == cid and r["orderKey"] == order])
    n = len(decisions)
    k = sum(1 for d in decisions if A.is_shortlist(d))
    return k, n


def groups_of(rows):
    g = defaultdict(lambda: {"A": [], "B": []})
    for r in rows:
        g[r["candidateId"]][r["orderKey"]].append(r)
    for entry in g.values():
        entry["A"].sort(key=lambda r: (r["wave"], r["runIndex"]))
        entry["B"].sort(key=lambda r: (r["wave"], r["runIndex"]))
    return g


# ---------- outcome consistency ----------

def consistency_metrics(discovery, replication):
    out = {}
    for name, rows in (("discovery", discovery), ("replication", replication)):
        per_cell = []
        for cid in sorted({r["candidateId"] for r in rows}):
            for order in ("A", "B"):
                k, n = cell_p(rows, cid, order)
                if n == 0:
                    continue
                p = k / n
                plugin = (2 * p - 1) ** 2
                unbiased = 1 - 4 * k * (n - k) / (n * (n - 1)) if n > 1 else None
                per_cell.append({"candidateId": cid, "order": order, "n": n, "k": k,
                                 "p": p, "plugin": plugin, "unbiased": unbiased})
        out[name] = {
            "mean_plugin": A.mean([c["plugin"] for c in per_cell]),
            "mean_unbiased": A.mean([c["unbiased"] for c in per_cell if c["unbiased"] is not None]),
            "order_a_plugin": A.mean([c["plugin"] for c in per_cell if c["order"] == "A"]),
            "order_b_plugin": A.mean([c["plugin"] for c in per_cell if c["order"] == "B"]),
            "per_candidate_combined": {
                cid: A.mean([c["plugin"] for c in per_cell if c["candidateId"] == cid])
                for cid in sorted({c["candidateId"] for c in per_cell})
            },
            "cells": per_cell,
        }
    # cross-wave: (2p1-1)(2p2-1) per cell, waves share marginal p under H0 of stability
    disc_cells = {(c["candidateId"], c["order"]): c for c in out["discovery"]["cells"]}
    rep_cells = {(c["candidateId"], c["order"]): c for c in out["replication"]["cells"]}
    cross = []
    for key in sorted(disc_cells):
        d, r = disc_cells[key], rep_cells.get(key)
        if r:
            cross.append((2 * d["p"] - 1) * (2 * r["p"] - 1))
    out["cross_wave"] = {
        "mean_cross": A.mean(cross),
        "n_cells": len(cross),
        "note": "Targets squared population consistency under independent waves with common marginals; not unbiased under arbitrary cross-wave dependence.",
    }
    # finite-sample bias illustration at n=50: E[(2p-1)^2] = (2p-1)^2 + 4p(1-p)/n
    out["bias_note"] = {
        "formula": "E[(2p-1)^2] = (2p-1)^2 + 4p(1-p)/n for IID Bernoulli, n runs",
        "inflation_at_p05_n50": 4 * 0.05 * 0.95 / 50,
        "inflation_at_p05_n100": 4 * 0.05 * 0.95 / 100,
    }
    return out


# ---------- cross-wave squared order effects ----------

def cross_wave_effects(disc_per, rep_per):
    ids = sorted({c["candidateId"] for c in disc_per} & {c["candidateId"] for c in rep_per})
    rows = []
    for cid in ids:
        d = next(c for c in disc_per if c["candidateId"] == cid)
        r = next(c for c in rep_per if c["candidateId"] == cid)
        if d["signedOrderEffect"] is None or r["signedOrderEffect"] is None:
            continue
        d1, d2 = d["signedOrderEffect"], r["signedOrderEffect"]
        rows.append({
            "candidateId": cid,
            "d1": d1, "d2": d2,
            "product": d1 * d2,
            "mean_sq": 0.5 * (d1 * d1 + d2 * d2),
            "between": 0.5 * (d1 - d2) ** 2,
            "sign_agree": (d1 > 0) == (d2 > 0),
        })
    n = len(rows)
    theta_cross = A.mean([r["product"] for r in rows])
    theta_naive1 = A.mean([r["d1"] ** 2 for r in rows])
    theta_naive2 = A.mean([r["d2"] ** 2 for r in rows])
    theta_pooled = A.mean([r["mean_sq"] for r in rows])
    between = A.mean([r["between"] for r in rows])
    # leave-one-out sensitivity (drop the largest absolute contributor)
    biggest = max(rows, key=lambda r: abs(r["product"]))
    loo = [r for r in rows if r["candidateId"] != biggest["candidateId"]]
    loo_cross = A.mean([r["product"] for r in loo])
    xs = [r["d1"] for r in rows]
    ys = [r["d2"] for r in rows]
    mean_sq_diff = A.mean([(r["d1"] - r["d2"]) ** 2 for r in rows])
    return {
        "rows": rows,
        "n_candidates": n,
        "theta_cross": theta_cross,
        "theta_naive_discovery": theta_naive1,
        "theta_naive_replication": theta_naive2,
        "theta_pooled": theta_pooled,
        "mean_between_wave": between,
        "mean_squared_wave_difference": mean_sq_diff,
        "identity_check": abs(0.5 * (theta_naive1 + theta_naive2) - (theta_cross + between)),
        "pooled_minus_cross_check": abs((theta_pooled - theta_cross) - between),
        "half_mean_sq_diff_check": abs((theta_pooled - theta_cross) - 0.5 * mean_sq_diff),
        "identity_note": "pooled - cross = 0.5 * mean((d1-d2)^2) = 0.5 * mean(d1^2 + d2^2) - mean(d1*d2); the brief's 'one-quarter' would require a different pooled definition",
        "largest_contributor": biggest["candidateId"],
        "theta_cross_loo": loo_cross,
        "pearson": pearson(xs, ys),
        "spearman": spearman(xs, ys),
        "sign_agreement": sum(1 for r in rows if r["sign_agree"]) / n if n else None,
        "mean_abs_wave_change": A.mean([abs(r["d1"] - r["d2"]) for r in rows]),
        "negative_products": [r["candidateId"] for r in rows if r["product"] < 0],
    }


# ---------- pooled classification (100 runs per order) ----------

def pooled_classification(discovery, replication, z=1.96):
    pooled = discovery + replication
    out = []
    for cid in sorted({r["candidateId"] for r in pooled}):
        k, n = cell_p(pooled, cid, "A")
        if n == 0:
            continue
        minority = min(k, n - k)
        inst = minority / n
        lo, hi = A.wilson_interval(k, n, z)
        bounds = A.instability_bounds_from_probability(lo, hi)
        inst_lo, inst_hi = bounds["lower"], bounds["upper"]
        # exact integer threshold: 5*minority >= n
        above = 5 * minority >= n
        # Wilson-based classification of the instability interval vs 0.20
        if inst_lo > 0.2:
            cls = "above"
        elif inst_hi < 0.2:
            cls = "below"
        else:
            cls = "unresolved"
        out.append({
            "candidateId": cid, "n": n, "shortlist": k,
            "instability": inst, "instability_low": inst_lo, "instability_high": inst_hi,
            "integer_threshold_above": above, "classification": cls,
        })
    return out


# ---------- three-state policy battery ----------

def three_state(evaluate_fn, group):
    o = evaluate_fn(group)
    if not o["automated"]:
        return "H"
    return "S" if A.is_shortlist(o["decision"]) else "R"


def maj(decisions, need_frac):
    """Modal decision if its share >= need_frac and no tie, else abstain."""
    d, c, tied = A.modal(decisions)
    if d is None or tied or len(decisions) == 0:
        return {"automated": False, "decision": None}
    if c / len(decisions) < need_frac:
        return {"automated": False, "decision": None}
    return {"automated": True, "decision": d}


def take(group, a, b):
    return {"A": group["A"][:a], "B": group["B"][:b]}


def policy_battery():
    """(id, label, budget, family, evaluate(group)->{automated,decision})."""
    def same_majority(a, need=0.5):
        def f(g):
            return maj(A.decisions_of(take(g, a, 0)["A"]), need)
        return f

    def balanced_majority(n_per, need=0.5):
        def f(g):
            s = take(g, n_per, n_per)
            return maj(A.decisions_of(s["A"]) + A.decisions_of(s["B"]), need)
        return f

    def same_selective(a, need):
        def f(g):
            return maj(A.decisions_of(take(g, a, 0)["A"]), need)
        return f

    def balanced_selective(n_per, need):
        def f(g):
            s = take(g, n_per, n_per)
            return maj(A.decisions_of(s["A"]) + A.decisions_of(s["B"]), need)
        return f

    def separate_consensus(n_per, need=0.5):
        def f(g):
            s = take(g, n_per, n_per)
            ra = maj(A.decisions_of(s["A"]), need)
            rb = maj(A.decisions_of(s["B"]), need)
            if ra["automated"] and rb["automated"] and ra["decision"] == rb["decision"]:
                return ra
            return {"automated": False, "decision": None}
        return f

    def gate_kofn(n_per, k):
        def f(g):
            s = take(g, n_per, n_per)
            da, db = A.decisions_of(s["A"]), A.decisions_of(s["B"])
            if len(da) < n_per or len(db) < n_per:
                return {"automated": False, "decision": None}
            ra = maj(da, k / n_per)
            rb = maj(db, k / n_per)
            if ra["automated"] and rb["automated"] and ra["decision"] == rb["decision"]:
                return ra
            return {"automated": False, "decision": None}
        return f

    return [
        ("maj_a10", "Majority, 10 x Order A", 10, "same", same_majority(10)),
        ("maj_b10", "Majority, 10 x Order B", 10, "same", same_majority(0) if False else (lambda g: maj(A.decisions_of(take(g, 0, 10)["B"]), 0.5))),
        ("bal_maj_5a5b", "Pooled majority, 5 A + 5 B", 10, "balanced", balanced_majority(5)),
        ("sel_a10_080", "Selective same-order, 10 x A, >=80% majority", 10, "same_selective", same_selective(10, 0.8)),
        ("sel_5a5b_080", "Selective pooled, 5 A + 5 B, >=80% majority", 10, "balanced_selective", balanced_selective(5, 0.8)),
        ("cons_5a5b", "Separate-order consensus, 5 A + 5 B", 10, "consensus", separate_consensus(5)),
        ("gate_5a5b_k4", "Dual-order 4-of-5 gate, 5 A + 5 B", 10, "gate", gate_kofn(5, 4)),
        ("maj_a4", "Majority, 4 x Order A", 4, "same", same_majority(4)),
        ("maj_a2", "Majority, 2 x Order A", 2, "same", same_majority(2)),
        ("maj_a6", "Majority, 6 x Order A", 6, "same", same_majority(6)),
        ("bal_maj_2a2b", "Pooled majority, 2 A + 2 B", 4, "balanced", balanced_majority(2)),
        ("bal_maj_3a3b", "Pooled majority, 3 A + 3 B", 6, "balanced", balanced_majority(3)),
        ("bal_maj_10a10b", "Pooled majority, 10 A + 10 B", 20, "balanced", balanced_majority(10)),
        ("sel_a20_080", "Selective same-order, 20 x A, >=80% majority", 20, "same_selective", same_selective(20, 0.8)),
        ("maj_a20", "Majority, 20 x Order A", 20, "same", same_majority(20)),
        ("single_a", "Single call, Order A", 1, "same", same_majority(1)),
    ]


def stable_subset(discovery, max_instability=0.1):
    """Fixed-roster baseline: candidates whose DISCOVERY instability is low.

    Uses discovery only; the reference wave never selects the subset.
    """
    per = A.candidate_summaries(discovery)
    return {c["candidateId"] for c in per
            if c["instabilityA"] is not None and c["instabilityA"] < max_instability}


def evaluate_policy_three_state(pid, label, budget, family, fn, disc_groups, reference, rng=None,
                                automate_mask=None, stable_ids=None):
    ids = sorted(disc_groups)
    trans = Counter()
    units = 0
    auto = ref_eval = ref_match = 0
    for cid in ids:
        group = disc_groups[cid]
        half_a, half_b = len(group["A"]) // 2, len(group["B"]) // 2
        g1 = {"A": group["A"][:half_a], "B": group["B"][:half_b]}
        g2 = {"A": group["A"][half_a:], "B": group["B"][half_b:]}
        if automate_mask is not None:
            o1 = fn(g1) if automate_mask[cid] else {"automated": False, "decision": None}
            o2 = fn(g2) if automate_mask[cid] else {"automated": False, "decision": None}
        elif stable_ids is not None:
            ok = cid in stable_ids
            o1 = fn(g1) if ok else {"automated": False, "decision": None}
            o2 = fn(g2) if ok else {"automated": False, "decision": None}
        else:
            o1, o2 = fn(g1), fn(g2)
        s1, s2 = three_state(lambda g: o1, None) if False else ("S" if o1["automated"] and A.is_shortlist(o1["decision"]) else ("R" if o1["automated"] else "H")), (
            "S" if o2["automated"] and A.is_shortlist(o2["decision"]) else ("R" if o2["automated"] else "H"))
        trans[(s1, s2)] += 1
        units += 1
        ref = reference.get(cid)
        for o in (o1, o2):
            if o["automated"]:
                auto += 1
                if ref is not None:
                    ref_eval += 1
                    ref_match += 1 if o["decision"] == ref else 0
    total = sum(trans.values())
    both_auto = sum(c for (s1, s2), c in trans.items() if s1 != "H" and s2 != "H")
    contradiction = trans[("S", "R")] + trans[("R", "S")]
    auto_switch = sum(c for (s1, s2), c in trans.items() if (s1 == "H") != (s2 == "H"))
    full_dis = sum(c for (s1, s2), c in trans.items() if s1 != s2)
    ref_uncertain = reference.get("__uncertain__", 0)
    return {
        "id": pid, "label": label, "executions": budget, "family": family,
        "units": units,
        "coverage": auto / (2 * units) if units else None,
        "transition_counts": {f"{a}->{b}": c for (a, b), c in sorted(trans.items())},
        "transition_matrix": {f"{a}->{b}": c / total for (a, b), c in sorted(trans.items())} if total else {},
        "contradictory_automated": contradiction / total if total else None,
        "conditional_contradiction": contradiction / both_auto if both_auto else None,
        "automation_instability": auto_switch / total if total else None,
        "full_disagreement": full_dis / total if total else None,
        "repeated_coverage": both_auto / total if total else None,
        "reference_agreement": ref_match / ref_eval if ref_eval else None,
        "automated_observations": auto,
        "reference_evaluable": ref_eval,
        "reference_matches": ref_match,
        "repeat_pairs": both_auto,
        "both_automated": both_auto,
    }


def matched_compute(disc_groups, reference, stable_ids):
    results = []
    for pid, label, budget, family, fn in policy_battery():
        results.append(evaluate_policy_three_state(pid, label, budget, family, fn, disc_groups, reference))
    # H: random abstention matched to gate coverage (~ gate coverage from discovery)
    gate = next(r for r in results if r["id"] == "gate_5a5b_k4")
    target = gate["coverage"]
    for frac_name, frac in (("rand_abstain_060", target), ("rand_abstain_050", 0.5)):
        rng = random.Random(SEED + 1)
        ids = sorted(disc_groups)
        mask = {cid: rng.random() < frac for cid in ids}
        single = next((f for f in policy_battery() if f[0] == "single_a"), None)
        results.append(evaluate_policy_three_state(
            frac_name, f"Random abstention ~{frac:.0%} + single call", 1, "random",
            single[4], disc_groups, reference, rng=rng, automate_mask=mask))
    # I: fixed-roster stable-candidate policy (discovery-selected subset)
    single = next(f for f in policy_battery() if f[0] == "single_a")
    results.append(evaluate_policy_three_state(
        "stable_roster_single", "Fixed stable roster + single call", 1, "roster",
        single[4], disc_groups, reference, stable_ids=stable_ids))
    return results


def matched_coverage(disc_groups, reference, targets=(0.35, 0.5, 0.6, 0.7, 0.85)):
    """Tune selective-vote thresholds on discovery replicate 1 only; evaluate on replicate 2."""
    out = []
    for budget_per, family, name in ((5, "balanced_selective", "sel_5a5b"), (10, "same_selective", "sel_a10")):
        for target in targets:
            # candidate thresholds; tune on replicate 1
            best_thr, best_cov = 0.5, None
            for thr in (0.5, 0.6, 0.7, 0.8, 0.9, 1.0):
                covs = []
                for cid in sorted(disc_groups):
                    g = disc_groups[cid]
                    half_a, half_b = len(g["A"]) // 2, len(g["B"]) // 2
                    g1 = {"A": g["A"][:half_a], "B": g["B"][:half_b]}
                    s = take(g1, budget_per, budget_per) if family == "balanced_selective" else take(g1, budget_per, 0)
                    dec = A.decisions_of(s["A"]) + (A.decisions_of(s["B"]) if family == "balanced_selective" else [])
                    o = maj(dec, thr)
                    covs.append(1 if o["automated"] else 0)
                cov = A.mean(covs)
                if best_cov is None or abs(cov - target) < abs(best_cov - target):
                    best_thr, best_cov = thr, cov
            # evaluate on replicate 2
            res = evaluate_policy_three_state(
                f"{name}_thr{int(best_thr*100)}_cov{int(target*100)}",
                f"{name} tuned thr={best_thr:.1f} (discovery target {target:.0%})",
                budget_per * (2 if family == "balanced_selective" else 1), "matched_coverage",
                (lambda bp, thr, fam: (lambda g: maj(
                    A.decisions_of(take(g, bp, bp)["A"]) + A.decisions_of(take(g, bp, bp)["B"])
                    if fam == "balanced_selective" else A.decisions_of(take(g, bp, 0)["A"]), thr)))(budget_per, best_thr, family),
                {cid: {"A": g["A"][len(g["A"]) // 2:], "B": g["B"][len(g["B"]) // 2:]} for cid, g in disc_groups.items()},
                reference)
            res["tuned_threshold"] = best_thr
            res["tuned_coverage_rep1"] = best_cov
            out.append(res)
    return out


def reference_wave(rep_groups):
    ref = {}
    uncertain = 0
    for cid in sorted(rep_groups):
        pooled = A.decisions_of(rep_groups[cid]["A"]) + A.decisions_of(rep_groups[cid]["B"])
        d, c, tied = A.modal(pooled)
        if d is None:
            ref[cid] = None
            uncertain += 1
            continue
        # reference uncertainty: majority share Wilson interval covers 0.5
        k = c
        n = len(pooled)
        iv = A.wilson_interval(k, n, 1.96)
        if iv[0] <= 0.5 <= iv[1]:
            uncertain += 1
        ref[cid] = d
    ref["__uncertain__"] = uncertain
    return ref


# ---------- exact binomial theory for the gate ----------

def exact_gate_theory(disc_groups, k=4, n=5, rho=0.0):
    """Plug-in exact probabilities per candidate, averaged equal-weight."""
    per = A.candidate_summaries([r for g in disc_groups.values() for r in (g["A"] + g["B"])])
    pmap = {c["candidateId"]: (c["pA"], c["pB"]) for c in per}
    qs = []
    ge = betabinom_ge if rho > 0 else (lambda nn, kk, p, rr: binom_ge(nn, kk, p))
    for cid, (pa, pb) in pmap.items():
        if pa is None or pb is None:
            continue
        ps_a = ge(n, k, pa, rho)
        ps_b = ge(n, k, pb, rho)
        pr_a = ge(n, k, 1 - pa, rho)
        pr_b = ge(n, k, 1 - pb, rho)
        qi_s = ps_a * ps_b
        qi_r = pr_a * pr_b
        qi_h = 1 - qi_s - qi_r
        qs.append((qi_s, qi_r, qi_h))
    m = len(qs)
    # same-candidate repeat estimand: mean over candidates of q_i q_i^T
    M = [[sum(q[a] * q[b] for q in qs) / m for b in range(3)] for a in range(3)]
    Ps = sum(q[0] for q in qs) / m
    Pr = sum(q[1] for q in qs) / m
    Ph = sum(q[2] for q in qs) / m
    contradiction = M[0][1] + M[1][0]
    full_disagreement = 1 - (M[0][0] + M[1][1] + M[2][2])
    automation_switch = 2 * (M[0][2] + M[1][2])
    return {
        "k": k, "n": n, "rho": rho,
        "P_S": Ps, "P_R": Pr, "P_H": Ph,
        "P_contradiction": contradiction,
        "P_contradiction_incorrect_cohort_product": 2 * Ps * Pr,
        "P_full_disagreement": full_disagreement,
        "P_automation_switch": automation_switch,
        "cohort_mean_transition_matrix": M,
        "model": "beta-binomial within-request" if rho > 0 else "binomial IID plug-in",
        "estimand": "mean over candidates of candidate-specific q_i q_i^T (conditional independence within candidate)",
    }


# ---------- trajectory consistency ----------

def action_seq(run):
    # Exclude the terminal decision label so process distances are outcome-blind.
    return [a for s in run.get("steps", [])
            for a in [A.parse_step_label(s)["action"]] if a != "decide"]


def trajectory_consistency(rows, sample_pairs=1500):
    rng = random.Random(SEED + 2)
    by_cell = defaultdict(list)
    for r in rows:
        if A.is_valid_decision(r["decision"]):
            by_cell[(r["candidateId"], r["orderKey"])].append(r)
    def sample_stats(keys_a, keys_b):
        # distributional: mean pairwise JSD of action-frequency vectors
        # sequential: mean normalized Levenshtein on sampled pairs
        jsds, dists = [], []
        action_universe = sorted({s for k in keys_a + keys_b for r in by_cell[k] for s in action_seq(r)})
        idx = {a: i for i, a in enumerate(action_universe)}
        def dist_vec(run):
            v = [0.0] * len(action_universe)
            seq = action_seq(run)
            if not seq:
                return None
            for s in seq:
                v[idx[s]] += 1
            t = sum(v)
            return [x / t for x in v] if t else None
        runs_a = [r for k in keys_a for r in by_cell[k]]
        runs_b = [r for k in keys_b for r in by_cell[k]]
        vecs_a = [(r, dist_vec(r)) for r in runs_a]
        vecs_b = [(r, dist_vec(r)) for r in runs_b]
        for _ in range(sample_pairs):
            ra, va = rng.choice(vecs_a)
            rb, vb = rng.choice(vecs_b)
            if va and vb:
                jsds.append(jsd(va, vb))
            sa, sb = action_seq(ra), action_seq(rb)
            m = max(len(sa), len(sb))
            if m > 0:
                dists.append(levenshtein(sa, sb) / m)
        return {"jsd_bits_mean": A.mean(jsds) if jsds else None,
                "norm_lev_mean": A.mean(dists) if dists else None,
                "pairs": len(dists)}
    all_keys = sorted(by_cell)
    same_keys = all_keys
    cross_pairs = [(k, (k[0], "B" if k[1] == "A" else "A")) for k in all_keys]
    within = sample_stats(same_keys, same_keys)
    cross = sample_stats([k for k, _ in cross_pairs], [k2 for _, k2 in cross_pairs])
    # same-decision vs different-decision comparison (within cells)
    same_dec, diff_dec = [], []
    for k in all_keys:
        runs = by_cell[k]
        if len(runs) < 2:
            continue
        for _ in range(min(60, len(runs) * 3)):
            ra, rb = rng.choice(runs), rng.choice(runs)
            if ra is rb:
                continue
            sa, sb = action_seq(ra), action_seq(rb)
            m = max(len(sa), len(sb))
            if m == 0:
                continue
            (same_dec if ra["decision"] == rb["decision"] else diff_dec).append(levenshtein(sa, sb) / m)
    identical = sum(1 for k in all_keys for i in range(len(by_cell[k]) - 1)
                    if action_seq(by_cell[k][i]) == action_seq(by_cell[k][i + 1]))
    total_adj = sum(max(0, len(by_cell[k]) - 1) for k in all_keys)
    return {
        "within_order": within,
        "cross_order": cross,
        "norm_lev_same_decision": A.mean(same_dec) if same_dec else None,
        "norm_lev_diff_decision": A.mean(diff_dec) if diff_dec else None,
        "identical_adjacent_pairs": identical,
        "adjacent_pairs": total_adj,
        "ceiling_note": "If adjacent action-label sequences are identical while decisions differ, the observable trace cannot diagnose the mechanism.",
    }


# ---------- sample-budget error ----------

def _instability_from(rows, cid, order):
    k, n = cell_p(rows, cid, order)
    return min(k, n - k) / n if n else 0.0


def budget_error(discovery, replication, checkpoints=(5, 10, 20, 30, 50)):
    """Mean absolute error vs (a) pooled 100-run reference (overlapping, includes the
    discovery runs used to form the estimate) and (b) disjoint wave-2 reference (50 runs)."""
    pooled = discovery + replication
    ids = sorted({r["candidateId"] for r in discovery})
    out = []
    for k in checkpoints:
        err_pool, err_rep = [], []
        for cid in ids:
            k1, n1 = cell_p(discovery, cid, "A")
            if n1 < k:
                continue
            est = cell_p_first(discovery, cid, "A", k)
            ref_pool = _instability_from(pooled, cid, "A")
            k2, n2 = cell_p(replication, cid, "A")
            if n2 > 0:
                ref_rep = _instability_from(replication, cid, "A")
                err_rep.append(abs(est - ref_rep))
            err_pool.append(abs(est - ref_pool))
        out.append({
            "runs_per_order": k,
            "n_candidates": len(err_pool),
            "mean_abs_error_pooled_overlapping": A.mean(err_pool) if err_pool else None,
            "mean_abs_error_replication_disjoint": A.mean(err_rep) if err_rep else None,
            "n_candidates_disjoint": len(err_rep),
        })
    return out


def cell_p_first(rows, cid, order, k):
    """Instability from the first k runs of a cell."""
    decisions = A.decisions_of([r for r in rows if r["candidateId"] == cid and r["orderKey"] == order][:k])
    n = len(decisions)
    s = sum(1 for d in decisions if A.is_shortlist(d))
    return min(s, n - s) / n if n else 0.0


# ---------- main ----------

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", default=str(Path(__file__).with_name("snapshot.json")))
    parser.add_argument("--out", default=str(Path(__file__).parent))
    args = parser.parse_args()
    snap_path = Path(args.snapshot)
    out_dir = Path(args.out)
    (out_dir / "figures").mkdir(parents=True, exist_ok=True)

    raw = snap_path.read_bytes()
    snapshot = json.loads(raw)
    discovery, replication = load_rows(snapshot)
    disc_per = A.candidate_summaries(discovery)
    rep_per = A.candidate_summaries(replication)

    # 1. outcome consistency
    consistency = consistency_metrics(discovery, replication)

    # 2. cross-wave squared effects
    effects = cross_wave_effects(disc_per, rep_per)

    # 3. pooled classification
    pooled_cls = pooled_classification(discovery, replication)
    pooled_above = [c["candidateId"] for c in pooled_cls if c["integer_threshold_above"]]
    cls_counts = Counter(c["classification"] for c in pooled_cls)
    family_size = len(pooled_cls)
    simultaneous_z = NormalDist().inv_cdf(1 - 0.05 / (2 * family_size)) if family_size else None
    pooled_sim = pooled_classification(discovery, replication, simultaneous_z) if family_size else []
    sim_counts = Counter(c["classification"] for c in pooled_sim)
    sim_by_candidate = {c["candidateId"]: c for c in pooled_sim}

    # 4. policies
    disc_groups = groups_of(discovery)
    rep_groups = groups_of(replication)
    reference = reference_wave(rep_groups)
    ref_n = len(reference) - 1
    stable_ids = stable_subset(discovery)
    policies = matched_compute(disc_groups, reference, stable_ids)
    coverage_policies = matched_coverage(disc_groups, reference)

    # 5. exact theory + overdispersion + zero-event bound
    gate = next(p for p in policies if p["id"] == "gate_5a5b_k4")
    theory_iid = exact_gate_theory(disc_groups, rho=0.0)
    theory_bb = exact_gate_theory(disc_groups, rho=0.05)
    theory_bb2 = exact_gate_theory(disc_groups, rho=0.15)
    for th in (theory_iid, theory_bb, theory_bb2):
        for key in ("P_S", "P_R", "P_H", "P_contradiction", "P_full_disagreement", "P_automation_switch"):
            assert -1e-9 <= th[key] <= 1 + 1e-9, f"theory probability out of range: {key}={th[key]}"
        assert abs(th["P_S"] + th["P_R"] + th["P_H"] - 1) < 1e-9
    from itertools import product as _product
    for p_ in (0.0, 0.05, 0.3, 0.5, 1.0):
        for rho_ in (0.0, 0.05, 0.15):
            pmf = [betabinom_pmf(5, k_, p_ if 0 < p_ < 1 else (1e-12 if p_ == 0 else 1 - 1e-12), rho_) for k_ in range(6)]
            assert abs(sum(pmf) - 1) < 1e-9
    for pol in policies:
        if pol["transition_matrix"]:
            assert abs(sum(pol["transition_matrix"].values()) - 1) < 1e-9
    n_zero = gate["both_automated"]
    zero_bound = zero_event_upper_bound(n_zero)

    # 6. trajectories
    traj = trajectory_consistency(discovery + replication)

    # 7. sample-budget error
    budget = budget_error(discovery, replication)

    doc = {
        "schema": "reliability-lab-v3/1",
        "generated_by": "submission-one/v3_analysis.py",
        "seed": SEED,
        "outcome_consistency": {
            "discovery": {k: v for k, v in consistency["discovery"].items() if k != "cells"},
            "replication": {k: v for k, v in consistency["replication"].items() if k != "cells"},
            "cross_wave": consistency["cross_wave"],
            "bias_note": consistency["bias_note"],
        },
        "cross_wave_effects": {k: v for k, v in effects.items() if k != "rows"},
        "pooled_classification": {
            "n_per_order": 100,
            "interval_type": "pointwise",
            "z": 1.96,
            "counts": dict(cls_counts),
            "above_integer_threshold": pooled_above,
            "per_candidate": pooled_cls,
            "simultaneous": {
                "adjustment": "Bonferroni",
                "family_alpha": 0.05,
                "family_size": family_size,
                "z": simultaneous_z,
                "counts": dict(sim_counts),
                "per_candidate": pooled_sim,
            },
        },
        "matched_compute": policies,
        "matched_coverage": coverage_policies,
        "reference": {
            "source": "wave 2 pooled modal decision per candidate (ties and unresolved excluded)",
            "candidates": ref_n,
            "uncertain_candidates": reference.get("__uncertain__"),
            "uncertainty_rule": "modal tie, or Wilson 95% interval of the majority share covers 0.5",
        },
        "exact_theory": {"iid": theory_iid, "beta_binomial_rho005": theory_bb, "beta_binomial_rho015": theory_bb2},
        "zero_event_bound": {
            "observed_repeat_disagreements": gate["transition_counts"].get("S->R", 0) + gate["transition_counts"].get("R->S", 0),
            "independent_evaluations_used": n_zero,
            "upper_bound_95": zero_bound,
            "caveat": "Applies only if the both-automated evaluations were independent Bernoulli trials; offline half-splits share request-level effects, so treat as an illustrative bound.",
        },
        "trajectory_consistency": traj,
        "sample_budget_error": budget,
        "assumptions": [
            "All V3 quantities are computed offline from the frozen snapshot; no new agent calls.",
            "Policies are evaluated on two disjoint halves of the discovery runs per order (replicates 1 and 2); the reference is the wave-2 pooled modal decision.",
            "The 4-of-5 policy was selected after wave 2 was inspected in V2; all policy comparisons are therefore retrospective, not confirmatory.",
            "Random-abstention and trajectory pair sampling use fixed seeds (20260207, 20260208, 20260209).",
            "Exact binomial theory assumes IID runs and independence across orders; beta-binomial rows quantify sensitivity to within-request overdispersion.",
        ],
    }
    A.write_json(out_dir / "v3_results.json", doc)

    # cross_wave_effects.csv
    A.write_csv(
        out_dir / "cross_wave_effects.csv",
        ["candidate_id", "d_discovery", "d_replication", "product", "mean_sq", "between_wave", "sign_agree"],
        [[r["candidateId"], A.fmt_num(r["d1"]), A.fmt_num(r["d2"]), A.fmt_num(r["product"]),
          A.fmt_num(r["mean_sq"]), A.fmt_num(r["between"]), "yes" if r["sign_agree"] else "no"]
         for r in effects["rows"]],
    )

    # replication_analysis.csv (pooled classification)
    A.write_csv(
        out_dir / "replication_analysis.csv",
        ["candidate_id", "n_order_a_pooled", "shortlist_pooled", "instability_pooled",
         "instability_wilson_low", "instability_wilson_high", "integer_threshold_above", "wilson_classification",
         "instability_wilson_bonferroni_low", "instability_wilson_bonferroni_high", "wilson_bonferroni_classification"],
        [[c["candidateId"], c["n"], c["shortlist"], A.fmt_num(c["instability"]),
          A.fmt_num(c["instability_low"]), A.fmt_num(c["instability_high"]),
          "yes" if c["integer_threshold_above"] else "no", c["classification"],
          A.fmt_num(sim_by_candidate[c["candidateId"]]["instability_low"]),
          A.fmt_num(sim_by_candidate[c["candidateId"]]["instability_high"]),
          sim_by_candidate[c["candidateId"]]["classification"]] for c in pooled_cls],
    )

    # policy_comparison.csv (matched compute + matched coverage)
    rows = []
    for p in policies + coverage_policies:
        rows.append([
            p["id"], p["label"], p["family"], p["executions"], A.fmt_num(p["coverage"]),
            A.fmt_num(p["contradictory_automated"]), A.fmt_num(p["conditional_contradiction"]),
            A.fmt_num(p["automation_instability"]), A.fmt_num(p["full_disagreement"]),
            A.fmt_num(p["repeated_coverage"]), A.fmt_num(p["reference_agreement"]),
            p["reference_evaluable"], p["reference_matches"], p["both_automated"],
            A.fmt_num(p.get("tuned_threshold")), A.fmt_num(p.get("tuned_coverage_rep1")),
        ])
    A.write_csv(
        out_dir / "policy_comparison.csv",
        ["policy_id", "label", "family", "executions", "coverage", "contradictory_automated",
         "conditional_contradiction", "automation_instability", "full_disagreement",
         "repeated_coverage", "reference_agreement", "reference_evaluable", "reference_matches",
         "both_automated", "tuned_threshold", "tuned_coverage_rep1"],
        rows,
    )

    # policy_transition_matrices.json
    A.write_json(
        out_dir / "policy_transition_matrices.json",
        {
            "states": list(STATES),
            "note": "Counts and empirical probabilities of (replicate 1 state, replicate 2 state) per policy; two disjoint discovery halves per candidate.",
            "policies": [
                {"id": p["id"], "label": p["label"], "units": p["units"],
                 "counts": p["transition_counts"], "probabilities": p["transition_matrix"]}
                for p in policies + coverage_policies
            ],
        },
    )

    # sample_budget_analysis.csv
    A.write_csv(
        out_dir / "sample_budget_analysis.csv",
        ["runs_per_order", "n_candidates", "mean_abs_error_pooled_overlapping", "mean_abs_error_replication_disjoint", "n_candidates_disjoint"],
        [[b["runs_per_order"], b["n_candidates"], A.fmt_num(b["mean_abs_error_pooled_overlapping"]),
          A.fmt_num(b["mean_abs_error_replication_disjoint"]), b["n_candidates_disjoint"]] for b in budget],
    )

    # benchmark_metrics.json + benchmark_comparison.md
    bench = {
        "metrics_ours": {
            "outcome_consistency_plugin_discovery": consistency["discovery"]["mean_plugin"],
            "outcome_consistency_unbiased_discovery": consistency["discovery"]["mean_unbiased"],
            "outcome_consistency_cross_wave": consistency["cross_wave"]["mean_cross"],
            "mean_instability_order_a_discovery": disc_per and A.mean([c["instabilityA"] for c in disc_per if c["instabilityA"] is not None]),
            "trajectory_jsd_bits_within": traj["within_order"]["jsd_bits_mean"],
            "trajectory_norm_lev_within": traj["within_order"]["norm_lev_mean"],
        },
        "sources": [
            {"title": "Towards a Science of AI Agent Reliability (Rabanser et al., ICML 2026)",
             "url": "https://arxiv.org/html/2602.16666",
             "metric": "Outcome consistency C=(2p-1)^2 per task; trajectory and resource consistency",
             "verification": "NOT independently verified: arxiv.org and proceedings.mlr.press are outside this workspace's network allowlist; definition adapted from the task brief, numbers not compared.",
             "comparison": "adapted (binary shortlist decision as outcome; agent tasks differ)"},
            {"title": "Consistency as a Testable Property (Raj et al.)",
             "url": "https://arxiv.org/abs/2605.10516",
             "metric": "Output-level U-statistics; kernel/MMD trajectory consistency",
             "verification": "NOT independently verified (network allowlist); U-statistic analogue of the unbiased consistency estimator implemented; MMD not implemented (action schema too coarse).",
             "comparison": "adapted"},
            {"title": "On Randomness in Agentic Evals (Bjarnason et al.)",
             "url": "https://arxiv.org/abs/2602.07150",
             "metric": "Repeated-run evaluation variance; power-analysis guidance",
             "verification": "NOT independently verified (network allowlist); our sample-budget error and sufficiency rows address the same question.",
             "comparison": "contextual"},
            {"title": "Selective Classification for Deep Neural Networks (Geifman & El-Yaniv)",
             "url": "https://arxiv.org/abs/1705.08500",
             "metric": "Risk-coverage trade-off; selective prediction",
             "verification": "NOT independently verified (network allowlist); our coverage/agreement frontier follows the same selective-classification shape but measures consistency agreement, not accuracy risk (no ground truth).",
             "comparison": "contextual"},
            {"title": "Resume-screening decision-basis audit (lead)",
             "url": "https://arxiv.org/abs/2612.17139",
             "metric": "unknown",
             "verification": "NOT verified; treated as an unverified lead per the brief; not reproduced.",
             "comparison": "not compared"},
        ],
        "limitations": "All sources were unreachable from this workspace (allowlist blocks arxiv.org, proceedings.mlr.press, hal.cs.princeton.edu). Comparisons are definitional adaptations from the task brief; no published numerical value is quoted as verified.",
    }
    A.write_json(out_dir / "benchmark_metrics.json", bench)
    lines = [
        "# Benchmark comparison",
        "",
        "Status: no primary source could be opened from this workspace (network allowlist).",
        "Every entry below records its verification status; no published number is quoted.",
        "",
    ]
    for s in bench["sources"]:
        lines += [f"## {s['title']}", f"- URL: {s['url']}", f"- Metric: {s['metric']}",
                  f"- Verification: {s['verification']}", f"- Comparison: {s['comparison']}", ""]
    lines += ["## Our corresponding metrics (computed, frozen snapshot)",
              f"- Plug-in outcome consistency (discovery): {consistency['discovery']['mean_plugin']:.4f}",
              f"- Unbiased outcome consistency (discovery): {consistency['discovery']['mean_unbiased']:.4f}",
              f"- Cross-wave consistency: {consistency['cross_wave']['mean_cross']:.4f}",
              f"- Within-order trajectory JSD (bits, decision label excluded): {traj['within_order']['jsd_bits_mean']:.4f}",
              f"- Within-order normalized Levenshtein (decision label excluded): {traj['within_order']['norm_lev_mean']:.4f}",
              "",
              "Comparability limits: different tasks (toy shortlisting vs benchmark agents), 40 fixed synthetic candidates, no ground truth, action-label-only traces."]
    (out_dir / "benchmark_comparison.md").write_text("\n".join(lines) + "\n")

    # statistical_assumptions.md
    (out_dir / "statistical_assumptions.md").write_text("\n".join([
        "# Statistical assumptions",
        "",
        "1. Waves: discovery = wave 1; replication = wave 2 (disjoint requests).",
        "2. Instability = minority-decision share; threshold 0.20 evaluated exactly as 5*minority >= n.",
        "3. The pooled table reports descriptive pointwise Wilson 95% intervals (z=1.96) and, separately, Bonferroni-adjusted Wilson intervals at family alpha 0.05 across eligible candidates. Both map the entire shortlist-probability interval through min(p, 1-p); its upper endpoint is 0.5 when the interval contains 0.5. Coverage is nominal and relies on binomial assumptions.",
        "4. Cross-wave squared-effect estimator assumes independent waves and a stable candidate-level expected order effect; within-wave dependence is allowed.",
        "5. Policy comparisons are retrospective: the 4-of-5 gate was chosen after wave 2 was inspected in V2. The discovery-half replicate structure does not create a confirmatory holdout.",
        "6. Reference = wave-2 pooled modal decision; ties excluded; 'uncertain' = tie or majority-share Wilson interval covering 0.5.",
        "7. Exact binomial theory assumes IID runs, independence across orders and plug-in p from discovery; beta-binomial (rho in {0.05, 0.15}) quantifies overdispersion sensitivity.",
        "8. Zero-event bound U=1-0.05^(1/N) requires N independent Bernoulli deployments; offline half-splits do not satisfy this, so the bound is illustrative.",
        "9. Trajectory metrics use action labels only, with the terminal decide() label excluded so distances are outcome-blind; identical or similar rounded means are not evidence of statistical equivalence and do not establish identical reasoning.",
        "11. Exact theoretical repeat contradiction/disagreement uses the mean over candidates of candidate-specific q_i q_i^T (conditional independence within candidate), not the cohort-mean outer product.",
        "12. Cross-wave identity: pooled - cross = 0.5 * mean((d1-d2)^2) under pooled = 0.5*(mean d1^2 + mean d2^2); this is half, not a quarter, of the mean squared wave difference.",
        "13. Sample-budget errors are reported against both the overlapping pooled reference (includes the discovery runs forming the estimate) and the disjoint wave-2 reference.",
        "10. Fixed seeds: 20260207 (random abstention), 20260209 (trajectory pair sampling).",
    ]) + "\n")

    # claim_evidence_matrix.csv
    gate_cov = gate["coverage"]
    gate_ref = gate["reference_agreement"]
    gate_ref_n = gate["reference_evaluable"]
    claims = [
        ["Mean Order A instability (discovery) = 0.2145", "minority/n, equal-weight mean", "discovery, 40 candidates x 50 runs", "valid Order A runs", "submission_answers.json primary_discovery", "Wilson CI per candidate in discovery_intervals", "IID runs within request", "confirmatory (pre-specified submission answer)", "no (single discovery wave)", "rounding convention exact"],
        ["21/40 candidates at instability >= 0.20 (discovery)", "5*minority >= n exact", "discovery", "40 candidates", "submission_answers.json thresholdCandidates", "Jaccard vs wave 2 = see atlas", "none", "confirmatory", "partially (wave-2 set overlaps)", "threshold-set membership unstable for borderline candidates"],
        ["Signed order effect (pooled) = +0.0118", "mean over candidates of pB-pA", "discovery+replication", "40 candidates", "submission_answers.json pooled_discovery_plus_replication", "wide; per-candidate CIs in cross_wave_effects.csv", "IID within request", "confirmatory", "yes (sign positive in both waves)", "candidate-level effects mostly not individually significant"],
        ["Persistent squared order sensitivity exists", "theta_cross = mean(d1*d2)", "discovery+replication", "40 candidates", "v3_results.json cross_wave_effects", "LOO estimate without largest contributor", "independent waves, stable expected effect", "exploratory", "yes (product uses both waves)", "sensitive to single candidates; sign reported unclipped"],
        ["Gate coverage ~60% at 10 executions", "automated/(2*40) on discovery halves", "discovery", "80 units", "v3_results.json matched_compute", "exact denominators in policy_comparison.csv", "half-split replicates", "exploratory (policy chosen post hoc)", "no", "retrospective"],
        [f"Gate reference agreement = {gate_ref if gate_ref is None else round(gate_ref, 4)}", "matches/evaluable vs wave-2 modal reference", f"{gate_ref_n} evaluable automated decisions", f"{gate_ref_n} of 80 units", "v3_results.json matched_compute", f"zero-event 95% upper bound {zero_bound if zero_bound is None else round(zero_bound, 4)} (illustrative)", "reference disjoint but policy tuned post wave-2 inspection", "exploratory", "no", "denominator is far below the ~59 independent evaluations needed for a 5% bound"],
        ["Dual-order gate beats matched-compute baselines", "see policy_comparison.csv rows family=gate vs same/balanced/selective", "discovery", "80 units", "policy_comparison.csv", "Pareto status per policy", "same evaluation pipeline for all policies", "exploratory", "no", "no live deployment; single agent, single task"],
        ["Zero observed repeat disagreements", "S/R/H transition matrix", "discovery halves", f"{n_zero} both-automated units", "policy_transition_matrices.json", f"upper bound {zero_bound if zero_bound is None else round(zero_bound, 4)}", "independence NOT established", "exploratory", "no", "bound is illustrative only"],
        ["Action-level consistency is high but uninformative", "normalized Levenshtein + JSD on action labels", "all 8,000 runs", "sampled pairs (seed 20260209)", "v3_results.json trajectory_consistency", "sampled-pair variability", "action schema is coarse", "exploratory", "n/a", "identical labels do not establish identical reasoning"],
    ]
    A.write_csv(
        out_dir / "claim_evidence_matrix.csv",
        ["claim", "definition", "dataset", "evaluation_sample", "artifact", "uncertainty",
         "assumptions", "exploratory_or_confirmatory", "independently_replicated", "limitations"],
        claims,
    )

    # figures: effect atlas + matched-compute comparison
    (out_dir / "figures" / "effect_atlas.svg").write_text(atlas_svg(effects))
    (out_dir / "figures" / "policy_matched_compute.svg").write_text(policy_svg(policies))

    # refresh manifest over the whole folder
    covered = A.write_manifest(out_dir)

    print("V3 results:")
    print("  outcome consistency plug-in/unbiased/cross (discovery):",
          f"{consistency['discovery']['mean_plugin']:.4f}",
          f"{consistency['discovery']['mean_unbiased']:.4f}",
          f"{consistency['cross_wave']['mean_cross']:.4f}")
    print("  theta_cross:", f"{effects['theta_cross']:.6f}",
          "| naive1/2:", f"{effects['theta_naive_discovery']:.6f}", f"{effects['theta_naive_replication']:.6f}",
          "| pooled:", f"{effects['theta_pooled']:.6f}",
          "| between:", f"{effects['mean_between_wave']:.6f}",
          "| identity check:", f"{effects['identity_check']:.2e}")
    print("  largest contributor:", effects["largest_contributor"], "| LOO theta_cross:", f"{effects['theta_cross_loo']:.6f}")
    print("  pearson/spearman/sign:", effects["pearson"], effects["spearman"], effects["sign_agreement"])
    print("  pooled classification (pointwise):", dict(cls_counts), "| at or above exact threshold:", len(pooled_above))
    print("  pooled classification (Bonferroni):", dict(sim_counts))
    print("  gate:", "coverage", f"{gate['coverage']:.3f}", "ref agreement", gate["reference_agreement"],
          f"({gate['reference_evaluable']} evaluable)", "both-auto", n_zero,
          "| zero-event 95% upper bound:", zero_bound)
    print("  theory IID: P_S/P_R/P_H =", round(theory_iid["P_S"], 4), round(theory_iid["P_R"], 4), round(theory_iid["P_H"], 4),
          "| outer-product contradiction:", round(theory_iid["P_contradiction"], 5),
          "(wrong cohort product would be", round(theory_iid["P_contradiction_incorrect_cohort_product"], 5), ")")
    print("  trajectory within/cross JSD:", traj["within_order"]["jsd_bits_mean"], traj["cross_order"]["jsd_bits_mean"],
          "| identical adjacent:", traj["identical_adjacent_pairs"], "/", traj["adjacent_pairs"])
    print("  manifest:", covered, "files")


def atlas_svg(effects):
    W, H = 900, 700
    pad = 70
    lo, hi = -0.35, 0.35
    def X(v): return pad + (v - lo) / (hi - lo) * (W - 2 * pad)
    def Y(v): return H - pad - (v - lo) / (hi - lo) * (H - 2 * pad)
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" font-family="Georgia,serif">',
             f'<rect width="{W}" height="{H}" fill="#f7f5f0"/>',
             f'<text x="{pad}" y="40" font-size="20">Order effect: discovery (x) vs replication (y)</text>']
    for g in (0.0,):
        parts.append(f'<line x1="{X(lo)}" y1="{Y(g)}" x2="{X(hi)}" y2="{Y(g)}" stroke="#999" stroke-dasharray="4 3"/>')
        parts.append(f'<line x1="{X(g)}" y1="{Y(lo) if False else Y(lo)}" x2="{X(g)}" y2="{Y(hi)}" stroke="#999" stroke-dasharray="4 3"/>')
    parts.append(f'<line x1="{X(lo)}" y1="{Y(lo)}" x2="{X(hi)}" y2="{Y(hi)}" stroke="#bbb"/>')
    for r in effects["rows"]:
        x, y = X(max(lo, min(hi, r["d1"]))), Y(max(lo, min(hi, r["d2"])))
        color = "#2c5f54" if r["sign_agree"] else "#b3542c"
        parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="5" fill="{color}" fill-opacity="0.85"/>')
        if abs(r["d1"]) > 0.1 or abs(r["d2"]) > 0.1:
            parts.append(f'<text x="{x + 8:.1f}" y="{y - 6:.1f}" font-size="12">{r["candidateId"]}</text>')
    parts.append(f'<text x="{W - pad - 220}" y="{H - 20}" font-size="13">green = sign replicates, orange = sign flips</text>')
    parts.append(f'<text x="{pad}" y="{H - pad + 40}" font-size="14">discovery order effect (B - A)</text>')
    parts.append(f'<text x="20" y="{pad - 20}" font-size="14">replication order effect</text>')
    parts.append("</svg>")
    return "\n".join(parts)


def policy_svg(policies):
    W, H = 900, 620
    pad = 80
    def X(c): return pad + c * (W - 2 * pad)
    def Y(v): return H - pad - (v + 0.02) / 0.35 * (H - 2 * pad)
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" font-family="Georgia,serif">',
             f'<rect width="{W}" height="{H}" fill="#f7f5f0"/>',
             f'<text x="{pad}" y="40" font-size="20">Policies: coverage (x) vs contradictory automated decisions (y)</text>']
    for g in (0.0, 0.1, 0.2, 0.3):
        parts.append(f'<line x1="{X(pad and 0) if False else pad}" y1="{Y(g):.1f}" x2="{W - pad}" y2="{Y(g):.1f}" stroke="#ddd"/>')
    fam_color = {"same": "#8a8a8a", "balanced": "#4a6d8c", "same_selective": "#b08a3e",
                 "balanced_selective": "#7a5ca3", "consensus": "#2c5f54", "gate": "#b3542c",
                 "random": "#c0c0c0", "roster": "#d0b060", "matched_coverage": "#5a8a7a"}
    for p in policies:
        if p["contradictory_automated"] is None or p["coverage"] is None:
            continue
        parts.append(f'<circle cx="{X(p["coverage"]):.1f}" cy="{Y(p["contradictory_automated"]):.1f}" r="6" fill="{fam_color.get(p["family"], "#333")}"/>')
        parts.append(f'<text x="{X(p["coverage"]) + 7:.1f}" y="{Y(p["contradictory_automated"]) - 5:.1f}" font-size="10">{p["id"]}</text>')
    legend = " ".join(f'<tspan fill="{c}">{f}</tspan> ' for f, c in fam_color.items())
    parts.append(f'<text x="{pad}" y="{H - 20}" font-size="12">families: {legend}</text>')
    parts.append("</svg>")
    return "\n".join(parts)


if __name__ == "__main__":
    main()
