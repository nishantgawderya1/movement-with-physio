# Backend migrations

Append-only log of schema-affecting changes. Each entry lists the date,
the field/index changed, and the runtime impact on existing data.

---

- **2026-05-20** — `User.painLocation` field added (Phase 3A).
  Enum: `leg | knee | back | neck | shoulder | ankle | general`.
  Indexed (sparse since nullable). Default: `null`.
  **Impact on existing users:** existing User docs have `painLocation: null`
  after the migration. The Phase 2B booking flow falls back to `'general'`
  template when `painLocation` is null, so booked-video assessments still
  receive a valid question set. New patients capture this during onboarding
  (`PATCH /api/v1/patient/profile` from `AvailabilityScreen`); existing
  patients can set it from `ProfileScreen` → "Primary body part".

## 2026-12-17 — API and database compatibility

The backend targets Node 24. The lockfile pins Mongoose 9.13.6 with MongoDB Node driver 7.9.1 for the API. Both Docker stages use Node 24 Alpine. The local Compose command uses Node's built-in watch mode so the image can omit dev dependencies. Rebuild existing images and refresh the API's dependency volume before starting. Preserve the database volumes.

### Mongoose migration

- Follow the [upstream migration guide](https://mongoosejs.com/docs/migrating_to_9.html) and [server compatibility table](https://mongoosejs.com/docs/compatibility.html). This checkout was exercised with MongoDB 7.0.24. Check the actual server version before rollout.
- The field-encryption plugin now uses synchronous pre-hooks. The documents are the first argument to `insertMany`. Query updates use `returnDocument` to preserve whether a service expects the old or updated record. Soft-delete middleware retains `countDocuments`. The obsolete `count` hook was removed.
- The Jest harness explicitly supplies Node's OS adapter for the driver's handshake because the CommonJS test VM cannot load its dynamic import. The runtime API uses the driver's default loader.
- At connection and again after plugin registration the server awaits model initialization and compares required unique indexes against MongoDB. A missing or conflicting unique index stops startup before requests are served, including when automatic creation is disabled. These checks do not drop extra indexes. Configure database permissions for inspecting indexes and, where appropriate, creating them.
- The driver change itself requires no document rewrite. The existing `v1` ciphertext format and key remain unchanged. Losing `FIELD_ENCRYPTION_KEY` would make existing encrypted fields unreadable.

### Changes to stored data

- The new `assignments` collection references User IDs and stores a snapshot of the exercise plan. Older app versions do not display that collection. See the [schema](SCHEMA.md) for the full list of fields and indexes.
- `User.medicalHistory` is private, encrypted intake text. Default queries omit it. A deployment with existing plaintext in this field requires separate reconciliation. The plugin encrypts subsequent writes and does not automatically backfill old values.
- `OTP.identifier` now has a unique index. Existing codes predate keyed digests and must be allowed to expire before switching over. On an isolated copy, check for expired and duplicate entries and inspect actual index options. Resolve conflicting legacy indexes in a controlled maintenance window before enabling the new schema. Rehearse rollback with the original index definitions. Avoid broad index synchronization.
- Legacy Clerk users routed to the wrong role require case-by-case review. Never infer professional verification from a client role request. A new therapist remains unverified until approved through the administrative path.

### Rollout and recovery

1. Back up the database, index definitions, original release artifact, lockfile and encryption-key reference separately. Verify restoration into an isolated environment. Restrict access to authorized maintainers.
2. On a synthetic fixture or approved sanitized copy, install with `npm ci --ignore-scripts` and run `npm test -- --maxWorkers=2`. Run `npm audit --omit=dev` for the production dependency tree. Confirm restored synthetic encrypted values can be read, saved and read again.
3. Test Clerk roles and revocation, booking conflicts, call authorization, assignment ownership, Redis queues and external-provider integrations in staging. Check error rates and index creation before opening traffic.
4. If validation fails, stop writes, isolate the new release and restore the previous tested application, matching dependencies and configuration. Reconcile schema changes and any new writes before restoring a database snapshot. A database restore without reconciliation may lose data. Do not expose an older vulnerable build publicly.

No live database or deployed image was migrated during development.
