package com.mwp.connect;

import android.app.Activity;
import android.os.CancellationSignal;
import android.webkit.WebView;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import org.json.JSONObject;

/** The portal asks for an account only through its own top-level, trusted navigation. */
final class GoogleSignIn {
    private static final TrustedOrigin SITE = new TrustedOrigin(BuildConfig.CONNECT_ORIGIN);
    private CancellationSignal pending;

    void cancel() {
        CancellationSignal previous = pending;
        pending = null;
        if (previous != null) previous.cancel();
    }

    void choose(WebView view, Activity activity, String client, String nonce) {
        if (nonce == null || !nonce.matches("[A-Za-z0-9_-]{32}") || !SITE.matches(view.getUrl())) return;
        cancel();
        if (activity == null || client == null || !client.matches("[0-9]+-[A-Za-z0-9_-]+\\.apps\\.googleusercontent\\.com")) {
            deliver(view, nonce, "error", "Google sign-in is unavailable. Open the app again.");
            return;
        }
        CancellationSignal signal = new CancellationSignal();
        pending = signal;
        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(new GetSignInWithGoogleOption.Builder(client).setNonce(nonce).build())
                .build();
        CredentialManager.create(activity).getCredentialAsync(activity, request, signal, activity::runOnUiThread,
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override public void onResult(GetCredentialResponse response) {
                        if (pending != signal) return;
                        pending = null;
                        try {
                            Credential selected = response.getCredential();
                            if (!GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(selected.getType())) {
                                deliver(view, nonce, "error", "Please choose a Google account.");
                                return;
                            }
                            String token = GoogleIdTokenCredential.createFrom(selected.getData()).getIdToken();
                            deliver(view, nonce, "credential", token);
                        } catch (Exception invalid) {
                            deliver(view, nonce, "error", "Could not read your Google account. Try again.");
                        }
                    }
                    @Override public void onError(GetCredentialException failure) {
                        if (pending != signal) return;
                        pending = null;
                        String message = "Google sign-in is unavailable. Check Google Play services or use your username.";
                        if (failure instanceof GetCredentialCancellationException) message = "Google sign-in was cancelled.";
                        if (failure instanceof NoCredentialException) message = "Add a Google account on your phone, then try again.";
                        deliver(view, nonce, "error", message);
                    }
                });
    }

    private void deliver(WebView view, String nonce, String field, String value) {
        if (!SITE.matches(view.getUrl())) return;
        String script = "if(location.origin===" + JSONObject.quote(BuildConfig.CONNECT_ORIGIN)
                + "){window.dispatchEvent(new CustomEvent('revive-google',{detail:{nonce:" + JSONObject.quote(nonce)
                + "," + field + ":" + JSONObject.quote(value) + "}}))}";
        view.evaluateJavascript(script, null);
    }

    void signedOut(Activity activity) {
        cancel();
        if (activity == null) return;
        CredentialManager.create(activity).clearCredentialStateAsync(new ClearCredentialStateRequest(), null,
                activity::runOnUiThread, new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override public void onResult(Void ignored) {}
                    @Override public void onError(ClearCredentialException ignored) {}
                });
    }
}
