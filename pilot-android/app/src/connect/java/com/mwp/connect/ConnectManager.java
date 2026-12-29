package com.mwp.connect;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.print.PrintManager;
import android.os.Build;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.PermissionAwareActivity;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;
import com.facebook.react.uimanager.events.RCTEventEmitter;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/** A single remote portal. Never inject credentials or expose a JavaScript interface. */
public final class ConnectManager extends SimpleViewManager<ConnectManager.Portal> {
    private static final TrustedOrigin SITE = new TrustedOrigin(BuildConfig.CONNECT_ORIGIN);
    private static final int MEDIA_ACCESS = 4018;
    private static final String STATE = "topConnectionChange";

    @Override public String getName() { return "ConnectPortal"; }
    @Override protected Portal createViewInstance(ThemedReactContext context) {
        return new Portal(context);
    }

    @Override public Map<String, Object> getExportedCustomDirectEventTypeConstants() {
        return Collections.singletonMap(STATE, Collections.singletonMap("registrationName", "onConnectionChange"));
    }

    @ReactProp(name = "backPress", defaultInt = 0)
    public void setBackPress(Portal view, int seq) {
        if (seq <= 0 || view.disposed || !SITE.matches(view.getUrl())) return;
        view.evaluateJavascript("window.dismissTop?.()", handled -> {
            if (view.disposed || "true".equals(handled)) return;
            Activity activity = view.react.getCurrentActivity();
            if (view.canGoBack()) view.goBack();
            else if (activity != null) activity.moveTaskToBack(true);
        });
    }

    @Override public void onDropViewInstance(Portal view) {
        view.dispose();
        super.onDropViewInstance(view);
    }

    private static final class SiteClient extends WebViewClient {
        private final AtomicBoolean persistOnNextState = new AtomicBoolean(false);

        private static boolean isExerciseReference(Uri uri) {
            if (!"https".equals(uri.getScheme()) || uri.getUserInfo() != null || uri.getPort() != -1) return false;
            String host = uri.getHost(), path = uri.getPath();
            if (host == null || path == null) return false;
            switch (host) {
                case "commons.wikimedia.org": return path.startsWith("/wiki/File:");
                case "creativecommons.org": return path.startsWith("/licenses/by-sa/");
                case "www.cornell.edu": return path.startsWith("/video/");
                case "www.youtube.com": return "/watch".equals(path);
                case "www.csp.org.uk": return path.startsWith("/conditions/");
                case "healthvideos.bfwh.nhs.uk": return "/c2p".equals(path);
                case "thephysios.com": return path.startsWith("/videos/");
                case "us.physitrack.com": return path.startsWith("/home-exercise-video/");
                case "www.ouh.nhs.uk": return "/physiotherapy/outpatients/videos/".equals(path);
                default: return false;
            }
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (request.isForMainFrame() && SITE.matches(view.getUrl()) && SITE.matches(request.getUrl().toString())
                    && "/android/print-prescription".equals(request.getUrl().getPath())) {
                Portal portal = (Portal) view;
                Uri page = Uri.parse(view.getUrl());
                String visit = page.getQueryParameter("printVisit");
                Activity activity = portal.react.getCurrentActivity();
                if (request.hasGesture() && "/".equals(page.getPath()) && visit != null && visit.matches("[1-9][0-9]{0,9}")
                        && !portal.disposed && !portal.failed && !portal.paused && activity != null) {
                    PrintManager printer = (PrintManager) activity.getSystemService(Activity.PRINT_SERVICE);
                    if (printer != null) {
                        String title = "Revive prescription";
                        printer.print(title, view.createPrintDocumentAdapter(title), null);
                    }
                }
                return true;
            }
            if (request.isForMainFrame() && SITE.matches(view.getUrl()) && SITE.matches(request.getUrl().toString())
                    && "/android/google".equals(request.getUrl().getPath())) {
                Portal portal = (Portal) view;
                if (!portal.disposed && !portal.failed && !portal.paused) {
                    portal.googleSignIn.choose(view, portal.react.getCurrentActivity(),
                            request.getUrl().getQueryParameter("client"), request.getUrl().getFragment());
                }
                return true;
            }
            String destination = request.getUrl().toString();
            if (request.isForMainFrame() && request.hasGesture() && SITE.matches(view.getUrl())
                    && isExerciseReference(request.getUrl())) {
                Activity activity = ((Portal) view).react.getCurrentActivity();
                if (activity != null) {
                    try { activity.startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl())); }
                    catch (ActivityNotFoundException ignored) {
                        android.widget.Toast.makeText(activity, "No browser is available for this reference.", android.widget.Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }
            return !request.isForMainFrame() || !SITE.matches(destination);
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (SITE.matches(request.getUrl().toString())) {
                String path = request.getUrl().getPath();
                if ("/api/login".equals(path) || "/api/googlefinish".equals(path) || "/api/activate".equals(path)) {
                    persistOnNextState.set(true);
                } else if ("/api/state".equals(path) && persistOnNextState.getAndSet(false)) {
                    // The login response has arrived. Persist its HttpOnly cookie before the workspace opens.
                    CookieManager.getInstance().flush();
                }
                if ("/api/logout".equals(path)) {
                    Portal portal = (Portal) view;
                    portal.post(() -> portal.googleSignIn.signedOut(portal.react.getCurrentActivity()));
                }
                return null;
            }
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
                    null, new ByteArrayInputStream(new byte[0]));
        }

        @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
            Portal portal = (Portal) view;
            portal.googleSignIn.cancel();
            portal.cancelMediaRequest();
            if (!SITE.matches(url)) {
                view.stopLoading();
                portal.report(false);
            }
        }

        private boolean requiredForStartup(WebResourceRequest request) {
            // A successful HTML response alone can still produce a blank page if the app script fails.
            String path = request.getUrl().getPath();
            return request.isForMainFrame() || "/site-entry.js".equals(path)
                    || "/app.js".equals(path) || "/app.css".equals(path);
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (requiredForStartup(request)) ((Portal) view).report(false);
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (requiredForStartup(request)) ((Portal) view).report(false);
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (SITE.matches(url) && SITE.matches(view.getUrl())) ((Portal) view).report(true);
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Portal portal = (Portal) view;
            portal.rendererGone = true;
            portal.report(false);
            return true;
        }
    }

    static final class Portal extends WebView implements LifecycleEventListener {
        final ThemedReactContext react;
        final GoogleSignIn googleSignIn = new GoogleSignIn();
        boolean disposed, rendererGone, failed, paused;
        PermissionRequest pending;
        boolean granted;

        Portal(ThemedReactContext context) {
            super(context);
            react = context;
            WebView.setWebContentsDebuggingEnabled(false);
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, false);
            WebSettings settings = getSettings();
            settings.setUserAgentString(settings.getUserAgentString() + " MovementConnect/" + BuildConfig.VERSION_NAME + " ReviveCredentialManager ReviveNativePrint");
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setGeolocationEnabled(false);
            settings.setSupportMultipleWindows(false);
            settings.setJavaScriptCanOpenWindowsAutomatically(false);
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            if (Build.VERSION.SDK_INT >= 26) settings.setSafeBrowsingEnabled(true);
            setWebViewClient(new SiteClient());
            setWebChromeClient(new WebChromeClient() {
                @Override public void onPermissionRequest(PermissionRequest request) {
                    requestMedia(request);
                }
                @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                    if (request == pending) {
                        pending = null;
                        granted = false;
                    }
                }
            });
            react.addLifecycleEventListener(this);
            // Wait for React to assign this view's tag before sending status events.
            post(() -> {
                if (!disposed) loadUrl(BuildConfig.CONNECT_ORIGIN + "/?signin=1");
            });
        }

        void report(boolean ok) {
            if (disposed || failed) return;
            failed = !ok;
            WritableMap event = Arguments.createMap();
            event.putBoolean("ok", ok);
            react.getJSModule(RCTEventEmitter.class).receiveEvent(getId(), STATE, event);
        }

        void requestMedia(PermissionRequest request) {
            Activity activity = react.getCurrentActivity();
            if (disposed || failed || paused || pending != null || !(activity instanceof PermissionAwareActivity)
                    || !SITE.matches(request.getOrigin().toString()) || !SITE.matches(getUrl())) {
                request.deny();
                return;
            }
            ArrayList<String> needed = new ArrayList<>();
            for (String resource : request.getResources()) {
                String permission;
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) permission = Manifest.permission.CAMERA;
                else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) permission = Manifest.permission.RECORD_AUDIO;
                else {
                    request.deny();
                    return;
                }
                if (activity.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) needed.add(permission);
            }
            if (needed.isEmpty()) {
                request.grant(request.getResources());
                return;
            }
            pending = request;
            ((PermissionAwareActivity) activity).requestPermissions(needed.toArray(new String[0]), MEDIA_ACCESS,
                (code, permissions, results) -> {
                    if (code != MEDIA_ACCESS) return false;
                    if (request != pending) return true;
                    granted = results.length == needed.size();
                    for (int status : results) granted &= status == PackageManager.PERMISSION_GRANTED;
                    if (!granted) cancelMediaRequest();
                    else grantWhenActive();
                    return true;
                });
        }

        private void grantWhenActive() {
            if (paused || pending == null || !granted) return;
            PermissionRequest request = pending;
            pending = null;
            granted = false;
            if (disposed || failed || !SITE.matches(getUrl())) request.deny();
            else request.grant(request.getResources());
        }

        void cancelMediaRequest() {
            PermissionRequest request = pending;
            pending = null;
            granted = false;
            if (request != null) request.deny();
        }

        @Override public void onHostPause() {
            if (disposed || rendererGone) return;
            paused = true;
            CookieManager.getInstance().flush();
            // An OS camera or microphone permission prompt can itself pause the host.
            if (pending == null && SITE.matches(getUrl())) evaluateJavascript("window.stopMedia?.()", null);
            onPause();
        }

        @Override public void onHostResume() {
            if (disposed || rendererGone) return;
            paused = false;
            onResume();
            grantWhenActive();
        }

        @Override public void onHostDestroy() { dispose(); }

        void dispose() {
            if (disposed) return;
            disposed = true;
            googleSignIn.cancel();
            react.removeLifecycleEventListener(this);
            CookieManager.getInstance().flush();
            cancelMediaRequest();
            if (!rendererGone) stopLoading();
            destroy();
        }
    }
}
