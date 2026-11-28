# Verification and known scope

The CI entry point is `./scripts/verify-container.ps1`. It builds the application, starts an isolated PostgreSQL/application stack, verifies API behavior, runs backend and browser suites and checks persistence after recreating that isolated stack. It does not delete the normal local database volume.

The workflow is [RamI/O checks](https://github.com/marambadarne2000/RamIO/actions/workflows/ci.yml). Its completed run is the reference for a published commit. A configured workflow or badge is not a claim that a run has already passed.

## Test areas

- Java validation, HTTP/API behavior, PostgreSQL integration and migration compatibility.
- Website ownership and target revision checks, scenario versions and requirement snapshots.
- Browser network isolation, explicit read-only/write policies, declared expectations and dependent-step stopping.
- Real browser login fixtures, isolated cookies, exact endpoint allowlists, screenshot masking and credential redaction.
- Discovery inventory, dynamic links, forms, coverage gaps and links beyond the initial action-candidate limit.
- Clean actions, unmet UI expectations, expected results accompanied by console/HTTP errors and unresolved requests.
- Screenshot capture failure and size-budget omission reasons, while preserving functional observations.
- Four-language UI flows, small-screen layouts, classified results, historical evidence, guidance and HTML export.
- Static source parsing, proposed patch review and mocked AI-adapter envelopes. Local model acceptance was also exercised separately; CI does not download a model or require a paid AI account.

## Interpretation

Earlier focused local runs are described in the dated feature documents. They describe those revisions and environments; their counts should not be combined into a fictitious coverage percentage. Machine-local logs and report payloads remain ignored and are not required repository inputs. CI creates its own synthetic fixtures and publishes only selected verification artifacts.

The next validation milestone is a controlled defect-detection benchmark with an explicit ground truth, including missed defects and false positives. That benchmark has not been completed. The application does not claim exhaustive testing of arbitrary websites or 100% detection.
