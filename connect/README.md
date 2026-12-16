# Movement Connect

Connect serves one invited patient and one invited physiotherapist. It is a test service for fictional records. The same HTTPS site runs in a phone browser or the [Android Connect build](../pilot-android/BUILD.md). See [the two-phone rehearsal](../docs/TWO-PHONES.md).

The server has an independent database and authentication system. It shares the Studio UI, camera model, fonts and booking components. The build replaces the local sign-in and call modules and checks that sample sign-in buttons are absent. It has no access to Studio, offline Pilot or legacy MongoDB accounts.

## Local verification

Use Node 24, npm and desktop Chrome. From the repository root run

~~~sh
npm ci --prefix studio
cd connect
npm ci
npm test
npm run build
node test/browser.mjs
~~~

The browser test uses two isolated sessions, a temporary in-memory libSQL database, generated camera frames and synthetic microphone input. Its local fixture bypasses the hosting adapter. Keep CONNECT_QA_URL unset for local checks. The build outputs a self-contained deployment directory under dist. Use `node build.mjs <fresh-absolute-output-directory>` to prepare a separate staging folder. Deploy only that folder.

## Test the TURN relay

For an operator-only check, use a clean shell with CONNECT_QA_URL unset. Supply TURN_KEY_ID and TURN_KEY_API_TOKEN privately in the process environment and set CONNECT_TEST_TURN=1. Run `node test/browser.mjs` from connect after building. Both browser peers must connect with a relay-only policy, show **Via relay** and receive video and audio. This uses real Cloudflare traffic and disposable in-memory accounts. The server issues temporary credentials to the test clients. Clear the variables afterwards.

The normal test checks the direct path without using the provider. The deployed app allows either path and displays the selected route when available. Existing accounts and invitations survive a relay update if the deployment keeps the current CONNECT_MASTER, CONNECT_INVITE_UNTIL and database connection. Change only the two TURN variables and deploy the generated site to the existing project.

## Service configuration

Create an isolated Vercel project and attach a Turso database for production. Enable only the intended deployment. Verify the signed-in owner and billing plan. Keep secrets out of the client, source control, APK, CI logs and public artifacts. Use a secret manager that can supply the same master to a local invitation process.

| Server setting | Use |
|---|---|
| TURSO_DATABASE_URL and TURSO_AUTH_TOKEN | Private libSQL endpoint and token. The server creates its two tables and expiry index on first use. |
| CONNECT_MASTER | A cryptographically random 32-byte secret encoded as 64 hex characters. This derives the data key, storage namespace, invitations and rate-limit identifiers. Keep an encrypted backup. |
| CONNECT_INVITE_UNTIL | UTC deadline as Unix **milliseconds** for first activation. Existing users can sign in after this time. |
| TURN_KEY_ID and TURN_KEY_API_TOKEN | Optional Cloudflare Realtime TURN key pair. Both values stay on the server. The authenticated call receives temporary credentials. |

The function in `api/[action].js` handles same-origin JSON POSTs. The client fetches the model and WebAssembly from the same HTTPS site. The supplied vercel.json configures the Mumbai function region, response headers and static output. Link the prepared directory to the correct project and run `vercel deploy --prod` there. Check the final public hostname, JavaScript, model assets and API before distributing the app. The APK's CONNECT_ORIGIN must exactly match the stable HTTPS origin.

## Verification and enrollment

1. Use a disposable master for the first deployment. Set CONNECT_QA_URL to its trusted HTTPS origin and supply the disposable master privately as CONNECT_QA_SECRET in the local test process. Run `node test/browser.mjs` from connect. This consumes both test codes and persists synthetic records. Set CONNECT_QA_RETURNING=1 when repeating with both existing users. Never run hosted QA with participant credentials.
2. For a fresh pair, switch to a distinct master and a new deadline, then redeploy. Confirm that a POST with JSON `{}` to /api/state returns 401. An invalid activation with otherwise valid fields must return 403. Check the activation screen on a phone. Retire obsolete QA deployments and synthetic data according to the project's retention policy.
3. In a trusted local process with the matching CONNECT_MASTER and CONNECT_INVITE_UNTIL, run `node scripts/issue-invitations.mjs <https-origin> <absolute-private-directory>`. The directory must be outside the checkout. The command creates Patient-Invitation.txt and Therapist-Invitation.txt without overwriting existing files. Give each tester only their own file. Clear local process variables.
4. Keep the master stable across updates. Replacing it opens an empty namespace and makes prior records inaccessible through that deployment. It does not delete the old data or revoke an older deployment. Remove access to superseded deployments when retiring a test.

## Data and access

- `activate` derives the role from a single-use code. There is no role selector. `login` verifies salted scrypt hashes. Bearer sessions expire after 12 hours. Signing in again invalidates the earlier session and closes its room. `logout` removes the session.
- `state` returns a role-specific projection. `profile`, `book`, `status`, `assign`, `retire`, `record` and `message` check the signed-in actor and relationship. The second activation creates one confirmed video visit. Only the therapist can assign exercises.
- `ice` and `room` support WebRTC for confirmed video visits. Media passes between participants or through a configured relay. The application stores signaling messages temporarily and does not record audio or video. Device-based tracking runs locally. Saved exercise summaries sync to the service.
- `mwpc_state` stores an AES-256-GCM encrypted snapshot of the two users, credentials, hashed session tokens, bookings, plans, messages, results and signaling rooms. Revision checks avoid overwriting concurrent updates. `mwpc_limits` stores keyed counters for sign-in and relay requests. Records remain in the database until the operator removes them. A deployment rollback can expose the state of its original namespace.
- A snapshot holds up to 475,000 encoded bytes of care history. The server rejects additions at the limit. Plan a migration before increasing the number of users. This pilot has no public signup, email verification, password recovery, clinician credentialing, data-export or participant deletion UI. Review retention, privacy, security and clinical requirements before collecting real records or publishing to an app store.

Direct WebRTC can fail on restricted Wi-Fi and mobile networks. See the [Cloudflare temporary credential guide](https://developers.cloudflare.com/realtime/turn/generate-credentials/) for relay setup. Verify a relayed call on the actual networks before relying on it.
