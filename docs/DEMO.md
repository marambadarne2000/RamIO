# Demo walkthrough

Use fictional data and an authorized practice website. Keep real credentials and customer information out of a portfolio demonstration.

1. Start the application with `./scripts/app.ps1 start` and open `http://127.0.0.1:5180`.
2. Add a website and run an HTTP check. Explain that a successful response establishes availability of that request, not the correctness of every feature.
3. Start a browser scan. Open its diagnostics and review the discovery map: pages, controls, fields and forms, including items that were not tested and their reasons.
4. Open a recorded action. Compare its expected and observed result, before/after images, screenshot scope and any network or JavaScript observations. Explain the difference between an attempted action, a confirmed expectation and an inconclusive result.
5. Download the HTML report and show that the same evidence and guidance are available offline.
6. Define a short scenario with a specific selector and expected result. Link a client requirement to its acceptance steps. Run it and inspect the saved version and requirement snapshot.
7. For an authorized test environment only, demonstrate a dedicated test login and an explicitly allowlisted write. Credentials are ephemeral, and screenshots mask form values. Do not demonstrate real purchases or customer changes.
8. Paste a small TypeScript example into source review. Show the parser diagnostic, source location and reviewable proposed patch. The source is not executed.
9. If the local model is configured, enter a short requirement and review its proposed criteria before importing them. A draft is not an executed acceptance test.

The README screenshots use reserved fixture domains and controlled test data. They show the application interface, not results from a customer system. Running verification scripts may create disposable local fixtures; the isolated container verification uses a separate Compose project and database.
