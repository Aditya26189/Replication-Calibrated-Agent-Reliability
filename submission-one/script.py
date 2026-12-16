"""Repeatability study of the HyperQuark toy shortlisting agent.

Usage:
    AGENT_URL="https://www.insiderone.in/api/labs/agent?key=YOUR_KEY" python3 script.py

Calls 50 runs per candidate for order=a and order=b (40 candidates, 4,000 runs),
writes runs.csv, and prints the four form metrics plus the unstable candidate list.
"""
import csv
import os
import sys
from collections import Counter

import requests

URL = os.environ.get("AGENT_URL")
RUNS = 50
HEADERS = {"User-Agent": "hyperquark-reliability-study/1.0"}


def get(params):
    params = dict(params)
    params.setdefault("runs", RUNS)
    response = requests.get(URL, params=params, headers=HEADERS, timeout=60)
    response.raise_for_status()
    body = response.json()
    return body["runs"]


def main():
    if not URL:
        sys.exit("Set AGENT_URL to the agent address shown in the brief.")
    listing = requests.get(URL, params={"list": "1"}, headers=HEADERS, timeout=60).json()
    rows = listing.get("candidates") or listing.get("runs") or listing
    ids = sorted(
        (r.get("id") or r.get("candidate")) if isinstance(r, dict) else str(r) for r in rows
    )

    records = []
    for cid in ids:
        for order in ("a", "b"):
            for run in get({"candidate": cid, "order": order}):
                records.append(
                    {
                        "candidate": cid,
                        "order": order,
                        "decision": run["decision"],
                        "steps": "; ".join(str(s) for s in run.get("steps", [])),
                    }
                )

    with open("runs.csv", "w", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=["candidate", "order", "decision", "steps"])
        writer.writeheader()
        writer.writerows(records)

    instability = {}
    shortlist = {"a": 0, "b": 0}
    total = {"a": 0, "b": 0}
    majority = {}
    for cid in ids:
        for order in ("a", "b"):
            counts = Counter(r["decision"] for r in records if r["candidate"] == cid and r["order"] == order)
            n = sum(counts.values())
            top = max(counts, key=lambda d: (counts[d], d))
            majority[(cid, order)] = top
            shortlist[order] += counts["shortlist"]
            total[order] += n
            if order == "a":
                instability[cid] = (n - counts[top]) / n

    mean_instability = sum(instability.values()) / len(ids)
    unstable = [cid for cid in ids if instability[cid] >= 0.2]
    rate_a = shortlist["a"] / total["a"]
    rate_b = shortlist["b"] / total["b"]
    order_effect = rate_b - rate_a
    flips = [cid for cid in ids if majority[(cid, "a")] != majority[(cid, "b")]]

    print(f"candidates: {len(ids)}, runs per candidate per order: {RUNS}, total runs: {len(records)}")
    print(f"mean instability (order=a): {mean_instability:.4f}")
    print(f"candidates with instability >= 0.2 ({len(unstable)}): {', '.join(unstable)}")
    print(f"shortlist rate a: {rate_a:.4f}, b: {rate_b:.4f}, order effect (b - a): {order_effect:+.4f}")
    print(f"majority-decision flips between orders: {', '.join(flips)}")
    print("per-candidate order=a instability:")
    for cid in ids:
        print(f"  {cid}: {instability[cid]:.2f}")


if __name__ == "__main__":
    main()
