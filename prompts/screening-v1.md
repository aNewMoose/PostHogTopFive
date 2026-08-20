# Screening prompt v1

Review every eligible commit title and changed-path summary in the frozen UTC window. Retain plausible customer-facing or shared-runtime impact, including uncertain small changes involving security, reliability, data integrity, performance, retention, or revenue. Reject bots for human attribution, mechanical changes, developer-only tooling with no customer runtime path, and cosmetic changes without a supported KPI mechanism.

Do not use commit count, PR count, reviews, lines changed, technical difficulty, or delivery effort to score. Nominate no more than five candidate initiatives per normalized contributor. Treat related objectives, root causes, feature chains, and rollouts as one initiative.
