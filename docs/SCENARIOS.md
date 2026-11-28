# Saved UI scenarios

Update, 23 November 2026: scenarios also support an explicitly authorized HTTPS test-environment profile for login, cookies, forms and allowlisted writes. Credentials are ephemeral and inputs are masked in screenshots. See [advanced testing](ADVANCED-TESTING.md). The read-only scope described below applies to the default public profile.

Open a website's diagnostics dashboard and choose **תרחישי בדיקה** (Test scenarios). A scenario records what a particular interaction should do; discovery scans remain available separately.

1. Set a name and a start path on the saved website, such as `/products`.
2. Add ordered steps: click a unique CSS selector, fill a field, or assert an expectation without an action.
3. Specify the expected result: visible/hidden element, visible text containing a value, exact field value, exact same-origin URL, expanded/collapsed state, or checked/unchecked state. Set an assertion wait of 500–10,000 ms.
4. Save, then run. Review the expected and observed results, the focused before/after screenshots, and the report in diagnostics. A failed or inconclusive step stops dependent steps; those steps are recorded as not checked.

There are up to 20 saved scenarios per website and 10 steps per scenario. Runs share the existing single-scan queue/lock and have a four-minute budget. A public read-only profile blocks passwords, form submissions, write requests and out-of-scope navigation. Authentication and destructive/business workflows need a separate authorized testing profile; this feature does not claim to test them.

Each run retains an immutable copy of the saved scenario and its version. Editing or deleting a scenario does not rewrite earlier reports. Comparisons use the same scenario ID and version; discovery reports are compared separately. Changing the website URL marks scenarios stale until they are reviewed and saved against the new target revision. Concurrent edits return a conflict rather than silently overwriting a newer version.

Only an executed, explicit expectation mismatch is a confirmed scenario defect. Ambiguous selectors, blocked requests and scanner failures remain separate from website defects. An HTTP error can be part of a valid UI test (for example, a deliberately displayed error state), so network observations alone do not override a passing declared UI expectation. Neither a passing scenario nor a discovery scan proves that the whole website is healthy.

Verification: `frontend/scripts/test-scenarios.mjs` exercises the real browser runner against controlled pages, including working and broken buttons, hidden/transparent content, redirects, ambiguity, blocked writes and dependent steps. `frontend/scripts/verify-scenarios.mjs` exercises the editor in all four languages, responsive layouts, version conflicts, stale targets, history/export and deletion. Backend integration tests cover ownership, limits, persistence, immutable runs and comparison scope.
