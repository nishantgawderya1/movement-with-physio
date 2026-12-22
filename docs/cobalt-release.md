# Movement Connect 1.4.0

## Release checklist

- [x] Apply Cobalt & porcelain to both care workspaces, sign-in, Android launcher and connection screens. Keep the red Leave action and text labels for visit status.
- [x] Replace the fifth mobile tab with Profile. Patients can edit their details and location, open their intake, review progress and sign out. Therapists can edit their details and location, open their roster or appointments and sign out.
- [x] Use one navigation button renderer across phone, tablet and desktop. Remove the slide-out drawer, its keyboard and resize listeners, its focus trap and its backdrop.
- [x] Let the existing chat layout breakpoint control list visibility. Verify that the same open conversation survives resizing to desktop and back, and that Android Back returns to the inbox.
- [x] Build and sign Android version code 5 with the existing app ID and signing identity. Verify the APK, its compiled HTTPS origin and an in-place upgrade from 1.3.0 on an Android 15 emulator.
- [x] Run the connected and offline browser rehearsals and the 93 automated checks covering care, motion and mobile release behavior.

## Repository review

The connected release uses the shared Studio components, the Connect service and the Android WebView host. The offline Studio, earlier Expo clients, pilot web client and plugin-based backend also have their own entry points. The shared navigation and inbox contained redundant code on the shipping path. Both simplifications reuse existing controls and styles and introduce no runtime dependency. Archiving any older client should follow a separate check of its distribution and users.

## Next milestone — Google sign-in

- [ ] Configure web and Android OAuth clients for the two live web origins and the signed Android package. Keep separate test and release credentials.
- [ ] Use Google Identity Services on the website and Credential Manager in Android. Send the resulting ID token to one backend endpoint. Use Google's library to verify it and associate the stable Google subject with the existing Movement account. [Google server verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) · [Android Credential Manager](https://developer.android.com/identity/sign-in/credential-manager-siwg)
- [ ] Agree on enrollment policy. The proposed patient path starts with consent, intake and therapist discovery. A prospective therapist completes identity sign-in, then receives an authorized invitation or practice approval before gaining access to patient files.
- [ ] Let existing users link Google from an authenticated account and keep their current visits, plans and messages. Exercise new, returning, cancelled, already-linked and signed-out paths for both roles.
- [ ] Rehearse on a physical Android phone over mobile data with a therapist on Wi-Fi, including cold launch, the first video visit, an assigned camera exercise and sign-out.
