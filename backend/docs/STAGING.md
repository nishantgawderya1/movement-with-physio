# Deploying the mobile API

This runbook covers the Express API and the two original Expo clients. Studio and the Android pilot keep separate local records. No backend, provider account, deployment or signing credentials are included.

## Offline checks

From `backend/` install the locked dependencies on Node 24 with `npm ci --ignore-scripts`. Use [the variable template](../.env.example) and [configuration inventory](REVIEW.md) for names. Supply values through a secret manager or the ignored `.env.staging` or `.env.production` file. Set `NODE_ENV` explicitly in the process environment for **every** command, including seeds and start. Server startup otherwise looks for `.env.development`.

```sh
npm --silent run preflight -- staging --seed-admin
npm --silent run preflight -- production
```

Run the command matching the target. Add `--seed-admin` when preparing the initial administrator. With `NOTIFICATION_PROVIDER=fcm`, add `--push` to require a populated Firebase service account. The bundled native clients use `NOTIFICATION_PROVIDER=expo` with EAS-managed push credentials. Configure the optional server-side `EXPO_PUSH_ACCESS_TOKEN` if enhanced push security is enabled. Expo tickets confirm provider acceptance. Test physical delivery separately. [Expo push service](https://docs.expo.dev/push-notifications/sending-notifications/)

[The preflight](../scripts/preflight.js) uses the server's Joi schema plus deployment checks. It reads only the selected file and environment. Injected values take precedence. Success is silent with exit 0. Exit 1 prints only names of missing, invalid or placeholder variables. Exit 2 indicates an invalid command or unreadable file. It makes no connections and cannot confirm credentials, quotas, DNS, TLS or permissions.

Run `npm test -- --runInBand tests/preflight.test.js` with development dependencies installed to exercise the four offline regression tests. The full backend suite passed 442 tests in 45 suites against synthetic fixtures and disposable MongoDB on Node 24. No live deployment was verified.

## Provision staging

1. Use a separate MongoDB database, Redis instance, private bucket, Clerk instance and provider credentials. Set a stable `FIELD_ENCRYPTION_KEY` in managed secret storage. Preserve its recovery copy separately from database backups. Use a named database in `MONGODB_URI`. Grant access for collections and index inspection and creation. Review [index checks and rollback](MIGRATIONS.md).
2. Set `REDIS_URL` for both ioredis and BullMQ. Use `rediss://` for managed TLS, percent-encode credentials and put the logical database in the path. Avoid query options. Ensure Redis supports queues, Lua scripts, pub/sub and persistence. The API process runs the worker.
3. Configure `API_BASE_URL` as the public HTTPS origin without a trailing slash or `/api/v1`. Use exact comma-separated HTTPS origins for `ALLOWED_ORIGINS`. Route `/api/v1/*`, `/socket.io/` including WebSocket upgrades and `/health` to the same long-running process. Restrict staging access, including its Swagger UI. Keep database ports private.
4. Enable Clerk email verification and sign-in codes. Send signed `user.updated` and `user.deleted` events to `/api/v1/auth/webhook/clerk`. The first authenticated `POST /api/v1/auth/me/init` chooses the MongoDB role. Use a dedicated Clerk administrator with a verified primary email matching `ADMIN_EMAIL` and `ADMIN_CLERK_ID`.
5. Budget for provider quotas or charges before enabling delivery. Startup expects AWS credentials, MSG91, Resend, TURN and Metered settings even where traffic is low. Configure a verified `EMAIL_FROM` and matching `EMAIL_FROM_NAME`. The legacy media adapter needs `AWS_*`. For private assessment PDFs prefer `STORAGE_DRIVER=s3` with separate `S3_*` credentials and the shared `S3_BUCKET`. Local storage requires a persistent writable directory and reachable HTTPS base URL. Configure both the TURN signing secret for video joins and the Metered account for the ICE endpoint. Card and appointment payments remain outside this release.
6. Only after verifying the staging target, run `npm run seed`, `npm run seed:assessment-questions` and `npm run seed:exercises`. These commands contact services or write data. The questions are mock content and the templates are upserted. Use fictional cases only. Start with `npm start`. The final Docker image uses `node src/server.js` and accepts `node scripts/preflight.js staging`. Inject configuration at runtime. `GET /health` checks HTTP availability only.

## Prove the workflow before promoting

In [patient](../../movement-with-physios-patient) and [therapist](../../movement-with-physios/apps/therapist), link distinct Expo projects. Set `EXPO_PUBLIC_API_BASE_URL` to the same HTTPS origin and `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` to the matching Clerk instance. Only public values belong in these bundles. From each client folder run `npm ci` and `npm run check:preview` with both values exported. The preview profile builds an internal APK. See [mobile verification](../../MOBILE-REVIEW.md).

- Sign in with separate synthetic users. Verify wrong-role rejection, unapproved therapist restrictions and access after administrative `POST /api/v1/therapists/:id/verify` with the therapist MongoDB ID and administrator session token.
- Publish availability, book and cancel an appointment, assign an exercise to a confirmed patient and verify completion. Try an unrelated identity. Check queue processing, PDF access, SMS, push and email with controlled test destinations. Verify token compatibility for Expo push versus direct FCM.
- Exercise WebRTC on two physical devices across networks, including late joins and hang-up. Check relay use and audio. Test Clerk updates and session revocation. Review remaining [release risks](REVIEW.md) before real records.
- For production use isolated production resources, a live Clerk key pair, reviewed clinical content and tested recovery procedures. Repeat server preflight and `npm run check:production` in each client. Confirm production signing and distribution, provider costs, access controls, retention and incident monitoring. Preserve the previous release and a tested database recovery point.
