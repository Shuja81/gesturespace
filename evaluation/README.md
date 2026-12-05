# Usability evaluation kit

1. Print `CONSENT_AND_SCRIPT.md` for each participant.
2. In the app open **Usability study**, enter an ID (`P01`, `P02`, …) and follow the suggested starting condition (odd IDs start with gestures, even IDs with mouse and keyboard, which balances order effects).
3. Run T1–T6 in the first condition, submit the questionnaire, press **Switch condition**, and repeat.
4. Data is appended to `evaluation/data/tasks.csv` and `sus.csv`. Camera video is never stored.
5. `python evaluation\analyse_study.py` writes `evaluation/RESULTS.md`: means with 95 % confidence intervals, the paired gesture-minus-mouse difference, and SUS by the standard formula.

Use IDs that do not start with `P` (for example `TEST1`) for rehearsals; the analysis ignores them.
The plan's targets (90 % recognition, SUS of 80 or more) are targets, not results. Report what you measure.

## Protocol notes (from `documentation/research/STUDY_METHOD_RESEARCH.md`)

- **Practice first.** Every participant gets an unscored practice phase; the web accuracy test has one built in.
- **Counterbalance.** Odd and even IDs start in opposite conditions. From about eight participants, also rotate task order (Latin square).
- **Record conditions.** Lighting, camera, distance and hand used. The hand model was evaluated on a small photo set, so report limits instead of claiming it works for everyone.
- **Small samples.** Under ten participants the report shows bootstrap intervals beside the t interval and a pilot warning. Do not call it a finding.
- **Completion rates** use the Wilson interval, which stays valid at small n.
- **Unintended actions** (cancelled drags and tracking losses) are logged per task as `unintended_actions`.
- **Effort** is asked at rest on the Borg CR10 scale, never mid-task.
- **Gesture accuracy.** Export the web test's CSV and run `python evaluation/analyse_accuracy.py file.csv`. Instructed gestures score higher than natural use, so say so.
