# Architecture

RamI/O is a local full-stack monitoring and browser-testing application.

```mermaid
flowchart LR
  UI[React + TypeScript] --> Proxy[Nginx /api proxy]
  Proxy --> API[Spring Boot REST API]
  API --> DB[(PostgreSQL + Flyway)]
  Scheduler[Spring Scheduler] --> API
  API --> HTTP[Validated HTTP client]
  API --> Browser[Isolated Playwright worker]
  Browser --> Bridge[Authenticated local network bridge]
  Bridge --> HTTP
  HTTP --> Target[Authorized public website]
  API --> Parser[Local Babel source parser]
  API -. optional .-> Model[Ollama or configured AI provider]
```

## Responsibilities

- **Frontend:** website management, diagnostics, discovery inventory, saved scenarios, requirements, source review and report downloads. English, Hebrew, Arabic and Russian share the same application flows.
- **Backend:** input validation, target revisions, job ownership, bounded execution, persisted results, historical comparisons and evidence classification.
- **Network boundary:** target validation and pinned public-address HTTP requests remain server-side. The browser uses the authenticated bridge rather than unrestricted direct access to local/private resources. Navigation and write policies apply independently of the interface.
- **Worker:** observes public UI controls, executes declared assertions, records steps, network/console events and screenshots. It reports missing evidence and limits explicitly.
- **Persistence:** websites, HTTP results, audits, scenario versions, requirement links and review history are stored in PostgreSQL. Run snapshots preserve the tested definition. Flyway V11 indexes completed audit comparison identities without rewriting report evidence.
- **Optional analysis:** uploaded source is parsed, not executed. Local or provider AI can produce reviewable drafts; it does not establish a passed test.

## Evidence model

Raw observations and their interpreted classification are separate. A confirmed UI failure needs matching execution evidence. HTTP response evidence is distinct from a console message that happens to mention an HTTP code. A satisfied expectation with contemporaneous errors is an advisory result, not a clean pass or an invented failed action.

Screenshot metadata records scope, selector and omission reasons. The UI and HTML export share step summaries and guidance. Historical comparisons load classification evidence without transferring screenshot payloads.

## Deployment boundary

Compose runs Nginx, the Java application and PostgreSQL, with an optional internal Ollama service. The application listener is loopback-bound. This is a personal local workspace, not an authenticated multi-tenant hosted service. Public hosting requires additional access control and operational preparation.
