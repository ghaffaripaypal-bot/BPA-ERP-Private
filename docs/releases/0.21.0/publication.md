# 0.21.0 — QC / CR / production progress

User authorized GitHub and production publication on 2026-09-13.

- Base: master `b7ad47f`; code and package version: `0.21.0`.
- Scope, migration, tests and limitations: `docs/qc-cr-implementation-2026-09-13.md`.
- Pre-publication validation: 220/220 unit tests, TypeScript and production build passed again after the version-only bump. Global lint has 39 pre-existing errors and 14 warnings; targeted changed/new code lint passed. Staged diff whitespace check and common credential-pattern check passed.
- Cloudflare authentication preflight: OAuth refresh returned HTTP 403 (HTML challenge), Ray `a3a758b1e9718d8a-HEL`. No database migration, export or Worker deployment was attempted after that failure.
- Production publication is BLOCKED pending valid CLI authentication. The previously recorded production Worker ID `96d67bd0-9251-4976-8e99-568b8eb777e7` is historical evidence only, not a fresh verification.

## Required production continuation

1. Authenticate securely on the host; never put the token into chat, source files or Git. Required permissions include Workers deployment and Account D1 Edit for the existing account.
2. Verify current production Worker/deployment ID and take a full D1 export to an ignored or external backup path. Record backup hash and recovery bookmark before schema writes.
3. Inspect actual QC/master schema and apply only the additive preparation in `scripts/prepare-qc-schema.mjs`; stop on drift or failure. Do not replay all historic migrations blindly.
4. Deploy the verified clean commit with `wrangler.production.jsonc`. Preserve existing secrets, variables, database, bucket and domains.
5. Verify the custom domain serves version 0.21.0 and corresponding assets; perform authorized read-only signed-in checks. Do not create test production data without specific test scope.
6. Record source commit, artifact hash, previous/new Worker ID, migration and smoke-test outcome here or in release evidence. Update the publication status only after verification.

Rollback: restore the previous verified Worker while retaining additive columns and all new records. Do not restore an old full database over new user data without an explicit recovery decision.
