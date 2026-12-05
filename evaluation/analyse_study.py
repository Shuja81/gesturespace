"""Turn the CSV logs written by study mode into a Markdown results report.

    python evaluation/analyse_study.py [--data evaluation/data] [--out evaluation/RESULTS.md]

Only participants whose ID starts with P are analysed. IDs such as TEST or DEMO are skipped
and counted, so trial runs never end up in the findings.
"""
from __future__ import annotations

import argparse
import csv
import math
import statistics as st
import sys
from collections import defaultdict
from pathlib import Path

# Two-sided 95% critical values of Student's t for 1-30 degrees of freedom.
_T = (12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145,
      2.131, 2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042)


def sus_score(answers: list[int]) -> float:
    """Standard System Usability Scale score (0-100) from ten 1-5 answers."""
    if len(answers) != 10 or any(a not in (1, 2, 3, 4, 5) for a in answers):
        raise ValueError("SUS needs exactly ten answers between 1 and 5")
    return 2.5 * sum(a - 1 if i % 2 == 0 else 5 - a for i, a in enumerate(answers))


def ci95(values: list[float]) -> float | None:
    """Half-width of the 95% confidence interval of the mean (None below two values)."""
    n = len(values)
    if n < 2:
        return None
    t = _T[n - 2] if n - 1 <= 30 else 1.96
    return t * st.stdev(values) / math.sqrt(n)


def mean_ci(values: list[float], unit: str = "") -> str:
    if not values:
        return "no data"
    half = ci95(values)
    return f"{st.mean(values):.2f}{unit}" + (f" ± {half:.2f}" if half is not None else " (n=1)")


def read(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8-sig") as fh:
        return list(csv.DictReader(fh))


def build_report(tasks: list[dict], sus: list[dict]) -> str:
    real = lambda rows: [r for r in rows if r["participant"].upper().startswith("P")]  # noqa: E731
    skipped = len(tasks) + len(sus) - len(real(tasks)) - len(real(sus))
    tasks, sus = real(tasks), real(sus)
    people = sorted({r["participant"] for r in tasks + sus})
    out = ["# Usability study results", "",
           f"Participants: {len(people)}. Task attempts: {len(tasks)}. Rows skipped (not P-numbered): {skipped}.", ""]
    if not tasks and not sus:
        return "\n".join(out + ["**No participant data yet.** Run study mode with IDs such as P01, then rerun this script."])
    if len(people) < 5:
        out += ["> Fewer than five participants: describe these numbers as a pilot, not as findings.", ""]

    groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for r in tasks:
        groups[(r["task"], r["condition"])].append(r)
    out += ["## Tasks", "", "Time covers successful attempts only. ± is a 95% confidence interval of the mean.", "",
            "| Task | Condition | Attempts | Completion | Time | Errors per attempt |", "|---|---|---|---|---|---|"]
    for (task, cond), rows in sorted(groups.items()):
        won = [r for r in rows if r["success"] == "1"]
        out.append(f"| {task} | {cond} | {len(rows)} | {100 * len(won) / len(rows):.0f}% | "
                   f"{mean_ci([float(r['seconds']) for r in won], ' s')} | {mean_ci([float(r['errors']) for r in rows])} |")

    out += ["", "## Overall by condition", "",
            "| Condition | Completion | Selection accuracy | Response time | SUS |", "|---|---|---|---|---|"]
    for cond in sorted({r["condition"] for r in tasks + sus}):
        rows = [r for r in tasks if r["condition"] == cond]
        tries = sum(int(r["selection_attempts"]) for r in rows)
        good = sum(int(r["selection_correct"]) for r in rows)
        lat = [float(r["latency_ms"]) for r in rows if float(r["latency_ms"]) > 0]
        scores = [sus_score([int(r[f"q{i}"]) for i in range(1, 11)]) for r in sus if r["condition"] == cond]
        done = f"{100 * sum(r['success'] == '1' for r in rows) / len(rows):.0f}%" if rows else "no data"
        out.append(f"| {cond} | {done} | {f'{100 * good / tries:.0f}% ({good}/{tries})' if tries else 'no data'} | "
                   f"{mean_ci(lat, ' ms')} | {mean_ci(scores)} |")

    # Paired comparison: the same participant and task in both conditions.
    pair: dict[tuple[str, str], dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    for r in tasks:
        if r["success"] == "1":
            pair[(r["participant"], r["task"])][r["condition"]].append(float(r["seconds"]))
    by_person: dict[str, list[float]] = defaultdict(list)
    for (person, _), conds in pair.items():
        if conds.get("gesture") and conds.get("mouse"):
            by_person[person].append(st.mean(conds["gesture"]) - st.mean(conds["mouse"]))
    diffs = [st.mean(v) for v in by_person.values()]
    out += ["", "## Paired time difference (gesture minus mouse/keyboard)", ""]
    if diffs:
        out.append(f"Mean of {len(diffs)} participant(s): {mean_ci(diffs, ' s')}. Positive means gestures were slower. "
                   "If the interval includes zero, the study does not show a difference.")
    else:
        out.append("No participant has completed the same task in both conditions yet.")
    comments = [(r["participant"], r["condition"], r["comment"]) for r in sus if r.get("comment")]
    if comments:
        out += ["", "## Comments", ""] + [f"- {p} ({c}): {t}" for p, c, t in comments]
    return "\n".join(out)


def main() -> int:
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=here / "data")
    ap.add_argument("--out", type=Path, default=here / "RESULTS.md")
    args = ap.parse_args()
    report = build_report(read(args.data / "tasks.csv"), read(args.data / "sus.csv"))
    args.out.write_text(report + "\n", encoding="utf-8")
    print(f"Wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
