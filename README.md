# PostHog Engineering Impact

[Live dashboard](https://anewmoose.github.io/PostHogTopFive/) · [Frozen dataset](data/dashboard.json) · [Complete coverage ledger](data/coverage.json)

A static, evidence-backed dashboard answering: **who are the five PostHog engineers with the highest impact potential in the frozen 90-day window, and why?**

## Result

The baseline top five are Matt Brooker, Tom Piccirello, Carlos Marchal, Yasen, and Alex Lider. Carlos and Yasen tie on aggregate score. Four members remain in the top five under every registered sensitivity scenario; Alex and Phil Haack move at the fifth-place boundary.

These are not realized-impact claims. Public Git and static code relationships support grade-D statements about **potential reach through verified systems**. They cannot establish production exposure, affected organizations, or KPI movement. Missing telemetry means “not measured,” not “no impact.”

## Approach

- Froze PostHog at `6bc0bf2a1b4019771296528cc8e1766b6648fa85` for `2026-05-22T05:23:14Z` through `2026-08-20T05:23:14Z`.
- Accounted for all 13,378 commits with exactly one disposition: bot, mechanical, grouped into an initiative, or rejected after review.
- Screened titles and changed paths for small high-risk fixes as well as product/platform work; a stratified reject audit found no plausible high-impact miss.
- Grouped correlated work into initiatives and allocated contribution shares once. Commit, PR, review, and line volume never score.
- Verified the nominated diffs, tests, runtime/dataflow edges, behavioral predicates, delivery state, and net surviving behavior after reverts.
- Independently reviewed the same final packets with Luna and Terra, then escalated score/share/grouping/boundary disagreements to Sol.
- Deterministically aggregated frozen judgments and ran all 128 ±20% weight perturbations.

Initiative potential is:

```text
round(100 × (3×directness + 2×breadth + 2×depth + durability) / 27)
```

Each contributor receives `initiative potential × contribution share`. Engineer score is:

```text
round((S1 + 0.10×S2 + 0.05×S3) / 1.15)
```

Only the three strongest independent initiatives qualify; missing initiatives are zero. See the dashboard’s Methodology view and [`data/initiatives.source.json`](data/initiatives.source.json) for the complete evidence contract.

## Quality and stability

- Calibration screening recall: **100%**; high-impact misses: **0**.
- Mean absolute dimension error: **0.325 Luna**, **0.000 Terra** against the registered calibration anchors; both clear the `≤0.75` gate.
- Weight sensitivity: **4/5** baseline members always remain; minimum top-eight Spearman **0.905**.
- Reject audit: **0** plausible high-impact misses in the stratified sample.
- Coverage: **13,378 / 13,378** commits reconciled.
- Measured build interval: **70 minutes** from the first checked-in research artifact to the validated dashboard artifact. The submitter’s external assignment timer remains authoritative.

The runtime did not expose per-agent latency or token cost, so those calibration fields are preserved as unavailable rather than estimated.

## Reproduce

The page has no dependencies or build step. Data generation uses only Python’s standard library and the adjacent frozen PostHog checkout:

```sh
python3 scripts/build.py --repo ../posthog
python3 scripts/validate.py
python3 -m http.server 8000
```

Open <http://localhost:8000>. The builder verifies the source HEAD, expands the registered PR evidence ledger, recalculates all scores/ranks and sensitivity scenarios, and writes compact browser data plus a separate complete coverage artifact.

## Audit artifacts

- [`data/initiatives.source.json`](data/initiatives.source.json): frozen KPI map, evidence packets, graph paths, reviewer outputs, adjudications, and shares.
- [`data/reviewer_judgments.json`](data/reviewer_judgments.json): raw model dimension/share proposals.
- [`data/calibration.json`](data/calibration.json): registered calibration examples, gates, and results.
- [`data/reject-audit.json`](data/reject-audit.json): stratified audit of rejected work.
- [`data/coverage.json`](data/coverage.json): one inspectable disposition for every in-window commit.
- [`prompts/`](prompts/): versioned screening, scoring, and adjudication prompts.

## Publish

GitHub Pages serves the repository root from `main`. All page assets and data use relative paths; the site makes no external runtime request beyond links a reader chooses to open.
