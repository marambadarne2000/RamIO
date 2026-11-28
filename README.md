# RamI/O

[![RamI/O checks](https://github.com/marambadarne2000/RamIO/actions/workflows/ci.yml/badge.svg)](https://github.com/marambadarne2000/RamIO/actions/workflows/ci.yml)

Website monitoring and evidence-based browser testing by **Maram Abbas**.

**Java 21 · Spring Boot · React · TypeScript · PostgreSQL · Playwright · Docker · GitHub Actions**

RamI/O combines HTTP monitoring, public website exploration, explicitly defined test scenarios and readable diagnostic reports. A successful HTTP response is kept separate from a verified UI expectation, an access restriction or an incomplete test. The interface supports English, Hebrew, Arabic and Russian, with RTL/LTR layouts and a terracotta visual theme.

This repository contains the application source, Flyway migrations, isolated test fixtures, browser checks and setup documentation. Publishing this source does not deploy a public service.

## Implemented features

- Website management, availability and HTTP status checks, response times, history and scheduled monitoring approximately every five minutes while the server runs.
- Isolated browser exploration of public pages, links, buttons, tabs, fields and forms, with a discovery inventory and explicit coverage gaps.
- Before/after screenshots, expected versus observed results, per-step JavaScript/network observations and HTML report downloads.
- Separate classifications for confirmed defects, warnings, authentication requirements, access restrictions, scanner errors and checks that were not performed.
- Versioned scenarios with explicit UI assertions, client requirements linked to acceptance steps and immutable run snapshots.
- Authorized HTTPS test-environment scenarios for login and explicitly allowlisted writes, with ephemeral test variables and masked screenshots.
- Static JavaScript/TypeScript/JSX/TSX/JSON review, source locations, file hashes and reviewable proposed patches. Uploaded code is not executed.
- Optional AI assistance for requirement drafts and code-review suggestions, using Ollama locally or a configured OpenAI provider. Suggestions do not automatically pass acceptance tests.
- PostgreSQL persistence, indexed historical comparisons, scan cancellation, Docker packaging and a GitHub Actions verification workflow.

## Evidence and reports

Each recorded step shows its page and selector, expected and observed results, duration when recorded, screenshot status and guidance based on available evidence. Missing screenshots have explicit reasons in new scans; older reports retain their original information without invented explanations.

The screenshots below show the actual interface with isolated demonstration fixtures, not customer data.

![Action evidence and follow-up guidance](docs/screenshots/action-evidence.png)

![Discovery inventory and coverage gaps](docs/screenshots/coverage-map.png)

## Run locally

Requires **Docker Desktop/Engine with Compose** and **PowerShell 7**. The first build needs internet access for images and dependencies.

```powershell
git clone https://github.com/marambadarne2000/RamIO.git
cd RamIO
./scripts/app.ps1 start
```

Open **http://127.0.0.1:5180**. The startup script creates an ignored `.env` with independent random database passwords. PostgreSQL data is retained in a named Docker volume. Use `./scripts/app.ps1 stop` to stop the app without deleting its data.

Start with a public test website that you are authorized to inspect. For protected areas or writes, configure an explicit test scenario and use a dedicated test account and disposable test data.

### Optional free local AI

```powershell
./scripts/local-ai.ps1 setup
./scripts/app.ps1 start
./scripts/local-ai.ps1 status
```

This installs Ollama and Qwen3 1.7B under the local alias `ramio-local`. The service is internal to Docker with no published model port. It is CPU-oriented, limited to 3 GB RAM and releases the loaded model after inactivity. Short requests may still take minutes on a modest computer. Local input is bounded; requirement drafts are limited to two criteria per request. No API key is required for this route.

### Development and verification

For host-side development and verification scripts, install **Node.js 24**. Backend host development requires **JDK 21**; Maven Wrapper is included.

```powershell
# Full isolated container verification used by CI:
./scripts/verify-container.ps1

# Host backend checks against a disposable test database:
./scripts/backend.ps1 test

# Frontend dependencies and production build:
./scripts/node.ps1 npm --prefix frontend ci
./scripts/node.ps1 npm --prefix frontend run build
```

Tests cover Java/API behavior, PostgreSQL integration, read-only network isolation, declared assertions, authenticated test scenarios, credential redaction, source analysis, localization, report exports and persistence. See the [Actions runs](https://github.com/marambadarne2000/RamIO/actions) for the status of the exact published revision. A test count is not a coverage percentage or proof that all possible defects are absent.

## Project structure

```text
backend/       Spring Boot REST API, validation, monitoring and Flyway migrations
frontend/      React interface and Playwright browser/testing scripts
docker/        Nginx, browser sandbox policy and optional local model definition
scripts/       Local startup, isolated verification and runtime helpers
docs/          Architecture, test scope, walkthroughs and screenshots
.github/       GitHub Actions verification workflow
```

## Documentation

- [Architecture and data flow](docs/ARCHITECTURE.md)
- [Demo walkthrough](docs/DEMO.md)
- [Verification and scope](docs/VERIFICATION.md)
- [Link-based system exploration](docs/LINK-SYSTEM-SCAN.md)
- [Discovery and coverage map](docs/COVERAGE-MAP.md)
- [Action results and temporal evidence](docs/ACTION-RESULTS.md)
- [Unified evidence report](docs/EVIDENCE-REPORT.md)
- [Scenarios](docs/SCENARIOS.md) · [Client requirements](docs/CLIENT-REQUIREMENTS.md)
- [Authorized testing, source review and AI](docs/ADVANCED-TESTING.md)
- [Historical implementation and Windows development notes (Hebrew)](docs/LOCAL-DEVELOPMENT-HE.md)
- [Security and authorized-use boundaries](SECURITY.md)

## Scope and limits

A URL alone cannot establish every business requirement or reach every protected state. Public exploration is bounded to 40 pages, 240 actions and approximately 15 minutes, with separate discovery and image budgets. Forms are inventoried without being submitted automatically. Unknown or blocked behavior is reported explicitly rather than marked healthy.

Screenshots and logs support an observation; timing alone does not establish causation. Exact server-side root causes require source code, application logs or a defined expected result. AI output is advisory. The controlled defect-detection benchmark remains future validation work; this project does not claim 100% detection or replacement of human QA.

The current local application has no multi-user access layer. Keep its listener local; public hosting requires authentication, access control and operational review. Historical verification notes describe their stated revisions and environments, not a production certification.

## License

Copyright 2026 Maram Abbas. All rights reserved. Shared for portfolio review; reuse, redistribution and commercial use require written permission. Third-party dependencies retain their respective licenses.