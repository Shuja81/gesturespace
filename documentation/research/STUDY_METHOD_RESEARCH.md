# Study method research

Why the evaluation kit is built the way it is. These are working notes for a small student study, not a protocol claiming clinical rigour.

| Question | Finding | What we did |
|---|---|---|
| Intervals for proportions at small n | The Wilson score interval stays inside 0 to 1 and is preferred over the normal approximation | Wilson intervals in the accuracy test and in the study report |
| SUS and means with few participants | Student-t intervals are unreliable below about ten participants; bootstrap intervals are advised | Report both under ten, plus a pilot warning |
| Recognition accuracy | Overall accuracy hides weak classes; a confusion matrix and class-balanced (macro) accuracy do not | Both are reported |
| Learning effects | Practice trials should be separate from scored trials | Unscored practice phase |
| Order effects | AB/BA counterbalancing, or a Williams Latin square for more conditions | Odd/even starting condition; Latin square from about eight participants |
| Instructed versus natural gestures | Instructed gestures overstate natural-use accuracy | Stated in the results note |
| Effort | Borg CR10 is asked at rest; asking mid-task disturbs it | Slider after the test; script step at rest |
| Consent | Separate consent for recording and for storage; state retention; honour withdrawal until publication; minimise data | Rewritten consent sheet; no video stored |
| Fairness | Google's hand model card evaluates a small photo set, so skin tone, hand size and lighting coverage is limited | Record conditions and report limits |
| Status cues | WCAG 1.4.1 and 1.4.11: do not rely on colour alone; 3:1 contrast for components | State chip shows words; camera chip has text and an indicator |

Sources are the standard references for each method (Wilson 1927; Borg CR10; WCAG 2.2; the MediaPipe hand landmarker model card).
Check them directly before quoting in a report.
