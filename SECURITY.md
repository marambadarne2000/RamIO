# Security and authorized use

RamI/O is a local portfolio application. Its own workspace has no user authentication layer; do not expose it as a public multi-user service without adding access control and reviewing deployment security.

- Keep `.env`, `.tools/`, database volumes, real reports and credentials out of Git. Local startup creates independent random database passwords. `.env.example` contains placeholders only.
- Inspect only websites and test environments you are authorized to assess. A public URL is not authorization for destructive actions, purchases or access to private data.
- Public exploration is read-only and bounded. Authenticated/write scenarios require an explicit HTTPS test-environment profile, allowlisted endpoints and per-run authorization. Use disposable accounts and test records.
- Test variables are ephemeral. Input values and known sensitive text are masked in screenshots, and known credentials are scrubbed from reports. Never treat this as permission to use sensitive production data.
- Target validation, public-address checks and the browser network bridge protect the local/private network boundary. Do not remove these checks to make a blocked target appear testable.
- Source uploads are parsed without execution. Proposed patches and AI drafts require review. Remote AI use requires explicit consent and a configured provider; use the optional local model when external transmission is inappropriate.
- HTML reports are offline artifacts with escaped text and a restrictive content policy. They can still contain URLs, observations and screenshots from the tested system; review their contents before sharing them.

For a security issue, contact the repository owner privately through the contact information on the GitHub profile. Do not publish credentials, private reports or exploit payloads containing third-party data in a public issue.
