# Usability evaluation kit

1. Print `CONSENT_AND_SCRIPT.md` for each participant.
2. In the app open **Usability study**, enter an ID (`P01`, `P02`, …) and follow the suggested starting condition (odd IDs start with gestures, even IDs with mouse and keyboard, which balances order effects).
3. Run T1–T6 in the first condition, submit the questionnaire, press **Switch condition**, and repeat.
4. Data is appended to `evaluation/data/tasks.csv` and `sus.csv`. Camera video is never stored.
5. `python evaluation\analyse_study.py` writes `evaluation/RESULTS.md`: means with 95 % confidence intervals, the paired gesture-minus-mouse difference, and SUS by the standard formula.

Use IDs that do not start with `P` (for example `TEST1`) for rehearsals; the analysis ignores them.
The plan's targets (90 % recognition, SUS of 80 or more) are targets, not results. Report what you measure.
