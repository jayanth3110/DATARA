# DATARA backup and Supabase cutover

## Protect the source first

The AI Studio source ZIP and GitHub checkout do not establish that you have the live database. Never replace the only running preview to install this build. The new button can only export the store on the server that runs it. If the preview filesystem is inaccessible, preserve the existing dataset exports, then request an independent copy of the current runtime files from the hosting provider before changing or restarting it. A workspace bootstrap response cannot reconstruct missing credentials or other workspaces.

Keep the original data directory, previous snapshots, and a copy of the original encryption secret in protected storage outside the repo. Keep keys separate from archives. Pause writes and obtain a consistent final copy before cutover. If multiple instances have different records, reconcile them before import.

## Work on a separate machine or staging server

Use Node 24 and npm ci. Keep database credentials in server-only secrets. For JSON mode set DATABASE_PROVIDER=json and DATARA_DATA_DIR to a **copy** of the directory containing datara-store.json and datara-sessions.json. Set the original DATA_ENCRYPTION_KEY when encrypted. Leave DATARA_INIT_EMPTY=false. Only set it to true on first start of an intentionally new demo installation, then turn it off. Malformed or incomplete stores must be recovered separately.

The owner can use **Owner Admin Console → Backups & Recovery → Download encrypted backup** with their password when DATA_ENCRYPTION_KEY is configured. The archive contains all application collections, credentials and unexpired session hashes. It excludes secrets, pending in-memory OTPs, login throttles and previous snapshot files. Preserve those snapshot files separately. For a plaintext source, inspect and migrate the copied files directly. Do not change keys on the live preview.

Inspect one source offline before connecting to the target. Examples use placeholder paths outside the repository.

```sh
npm run db -- inspect ../private/datara-full.enc.json
npm run db -- inspect ../private/datara-store.json ../private/datara-sessions.json
npm run db -- inspect ../private/bak_123.enc.json --without-sessions
```

The last option deliberately drops sessions and requires sign-in again. Keep the matching key for encrypted files. Inspect checks structural validity. Compare counts, workspace identities and representative datasets against the running app. Existing broken relationships are preserved for investigation. A structurally valid backup can still be stale or incomplete.

## Stage Supabase PostgreSQL

1. Use a separate empty Supabase project for rehearsal. Run supabase/migrations/001_datara.sql in its SQL editor. Leave the datara schema outside the Data API. Grant a dedicated server login USAGE on the schema and SELECT, INSERT, UPDATE, DELETE on its tables. Keep the migration owner separate.
2. Set DATABASE_URL to the direct or session pooler PostgreSQL connection string without SSL query parameters. Percent-encode credentials. For a custom CA, supply the trusted PEM in DATARA_DB_CA. Remote TLS certificate verification is mandatory. Set DATA_ENCRYPTION_KEY for downloads and disk snapshots. PostgreSQL payloads are JSONB, not application-encrypted. Restrict database access and configure independent managed backups.
3. Use the same source arguments as inspect. The CLI only imports into an initialized empty schema, verifies the complete read-back before commit and refuses to replace a different existing store.

```sh
npm run db -- import ../private/datara-full.enc.json
npm run db -- verify ../private/datara-full.enc.json
```

4. Verify before starting the server. Set DATABASE_PROVIDER=postgres, use a new protected DATARA_DATA_DIR for snapshots and start the staging server. Check /api/health for provider postgres. Test logins, memberships, original and cleaned data, KPIs, dashboards, shares, reports, owner access, export and a restart. Review alerts for backup failures. Do not reuse the source directory for staging.
5. With writes paused, repeat the import and verification on an empty production target using the **final** source. Keep traffic closed until smoke tests pass. If verification fails, keep serving the original untouched source. Never automatically switch providers on errors.

## Recovery after new writes

Freeze writes and export the current PostgreSQL state before reverting. Use a new archive filename and a new DATARA_RECOVERY_DIR. Never overwrite the original files.

```sh
npm run db -- export ../private/current.enc.json
npm run db -- inspect ../private/current.enc.json
npm run db -- restore-json ../private/current.enc.json
```

Restore writes and verifies a new encrypted directory. Test it with a separate JSON server and the same key before redirecting traffic. If PostgreSQL is unavailable, recover it from managed backups and reconcile any later writes before switching. The older admin snapshot restore replaces application records only and is not a full migration rollback.

## Operational limits

This compatibility version stores one JSONB row per top-level record, including each dataset's ordered original and cleaned rows. It reads the full store per API request, writes changed entities transactionally and rejects competing commits. Benchmark with representative data before scaling. Keep one application instance while OTPs and login throttling remain in memory. Server snapshots still use local storage, so configure durable storage and database backups independently. Run npm run test:storage, npm test, npm run lint and npm run build before release.
