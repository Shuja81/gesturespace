"""Summarise gesture-accuracy CSV files exported by the web app's accuracy test.

    python evaluation/analyse_accuracy.py file1.csv [file2.csv ...] [--out evaluation/ACCURACY.md]

Columns: participant,trial,target,recognised,correct,seconds,conditions,effort_cr10.
Reports accuracy with Wilson 95% intervals, class-balanced (macro) accuracy and a confusion matrix.
Instructed gestures usually score higher than natural use; results hold only for the people, camera and light tested.
"""
from __future__ import annotations

import argparse
import csv
import statistics as st
import sys
from collections import Counter, defaultdict
from pathlib import Path

from analyse_study import wilson

GESTURES = ["OPEN_PALM", "PINCH", "FIST", "POINT", "VICTORY", "THUMBS_UP"]


def read_rows(paths: list[Path]) -> list[dict]:
    rows: list[dict] = []
    for p in paths:
        with p.open(newline="", encoding="utf-8-sig") as fh:
            rows += list(csv.DictReader(fh))
    return rows


def build_report(rows: list[dict]) -> str:
    out = ["# Gesture accuracy results", ""]
    if not rows:
        return "\n".join(out + ["**No data yet.** Export a CSV from the accuracy test and pass it to this script."])
    people = sorted({r["participant"] for r in rows})
    ok = sum(r["correct"] == "1" for r in rows)
    lo, hi = wilson(ok, len(rows))
    out += [f"Participants: {len(people)}. Scored tries: {len(rows)}.", ""]
    if len(people) < 5:
        out += ["> Fewer than five participants: treat this as a pilot, not as a finding.", ""]
    by_target: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_target[r["target"]].append(r)
    per = {g: sum(r["correct"] == "1" for r in v) / len(v) for g, v in by_target.items()}
    out += [f"Overall: **{100 * ok / len(rows):.0f}%** ({ok}/{len(rows)}), 95% Wilson interval {100 * lo:.0f}% to {100 * hi:.0f}%.",
            f"Class-balanced: **{100 * st.mean(per.values()):.0f}%** (mean of per-gesture accuracy).", "",
            "| Gesture | Correct | Tries | Accuracy | 95% interval | Mean time (s) |", "|---|---|---|---|---|---|"]
    for g, v in sorted(by_target.items()):
        k = sum(r["correct"] == "1" for r in v)
        a, b = wilson(k, len(v))
        times = [float(r["seconds"]) for r in v if r["correct"] == "1"]
        out.append(f"| {g} | {k} | {len(v)} | {100 * k / len(v):.0f}% | {100 * a:.0f}% to {100 * b:.0f}% | {st.mean(times):.2f} |" if times
                   else f"| {g} | {k} | {len(v)} | {100 * k / len(v):.0f}% | {100 * a:.0f}% to {100 * b:.0f}% | n/a |")
    cols = ["NONE"] + sorted({r["target"] for r in rows} | {r["recognised"] for r in rows} - {"NONE"})
    out += ["", "## Confusion matrix (rows asked, columns reported)", "", "| | " + " | ".join(cols) + " |", "|---|" + "---|" * len(cols)]
    for g in sorted(by_target):
        c = Counter(r["recognised"] for r in by_target[g])
        out.append(f"| {g} | " + " | ".join(str(c.get(x, 0)) for x in cols) + " |")
    conds = sorted({r.get("conditions", "") for r in rows if r.get("conditions")})
    if conds:
        out += ["", "## Conditions recorded", ""] + [f"- {c}" for c in conds]
    effort = [float(r["effort_cr10"]) for r in rows if r.get("effort_cr10") not in (None, "")]
    if effort:
        out += ["", f"Reported effort (Borg CR10, asked at rest): median {st.median(effort):.1f}."]
    return "\n".join(out)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+", type=Path)
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parent / "ACCURACY.md")
    args = ap.parse_args()
    args.out.write_text(build_report(read_rows(args.files)) + "\n", encoding="utf-8")
    print(f"Wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
