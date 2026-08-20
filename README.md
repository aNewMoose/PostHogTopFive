# PostHog Engineering Impact

A static, evidence-backed dashboard for identifying the five PostHog engineers whose shipped initiatives likely had the greatest company impact over a trailing 90-day window.

The current dataset is intentionally placeholder-only. Replace [`data/dashboard.json`](data/dashboard.json) after the analysis pipeline produces final rankings and initiative judgments.

## Run locally

The dashboard has no dependencies or build step. From this repository:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Publish with GitHub Pages

Configure GitHub Pages to deploy from the repository's `main` branch and root directory. The site uses only relative paths and requires no build action.

## Data contract

`data/dashboard.json` contains four top-level fields:

- `snapshot`: source revision, exact analysis window, status, and coverage reconciliation.
- `methodology`: versioned formulas used to aggregate frozen rubric judgments.
- `engineers`: the ranked top five and their executive-level impact theses.
- `initiatives`: auditable evidence, KPI hypotheses, rubric dimensions, confidence, and PR links.

Keep unavailable values as `null`, not invented estimates. The dashboard safely renders pending snapshot and evidence fields.

## Repository boundaries

This repository is only for the publishable dashboard and its final evidence artifacts. The cloned PostHog source repository, exploratory research, prompts containing local context, and intermediate planning files must remain outside this repository.

