package com.mwp.pilot;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.modules.core.PermissionAwareActivity;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/** A single secure local origin. No JS interface, external navigation or file URLs. */
public final class PracticeManager extends SimpleViewManager<PracticeManager.Portal> {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String HOME = ORIGIN + "/pilot.html";
    private static final int MEDIA_ACCESS = 4017;
    @Override public String getName() { return "PracticePortal"; }
    @Override protected Portal createViewInstance(ThemedReactContext ctx) { return new Portal(ctx); }

    @ReactProp(name = "workspace")
    public void setWorkspace(Portal view, String role) {
        view.therapist = "therapist".equals(role);
        view.applyRole();
    }

    @ReactProp(name = "backPress", defaultInt = 0)
    public void setBackPress(Portal view, int seq) {
        if (seq > 0) view.evaluateJavascript("window.dismissTop?.()", handled -> {
            Activity activity = view.react.getCurrentActivity();
            if (!"true".equals(handled) && activity != null && !view.disposed) {
                activity.moveTaskToBack(true);
            }
        });
    }

    @ReactProp(name = "guideOpen")
    public void setGuideOpen(Portal view, boolean open) {
        if (open && !view.disposed) view.evaluateJavascript("window.stopMedia?.()", null);
    }

    @Override public void onDropViewInstance(Portal view) {
        view.dispose();
        super.onDropViewInstance(view);
    }

    private static boolean trusted(Uri uri) {
        return "https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getAuthority());
    }

    private static WebResourceResponse denied() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", null,
                new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".task")) return "application/octet-stream";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".woff2")) return "font/woff2";
        return null;
    }

    private static final class LocalAssets extends WebViewClient {
        final Context context;
        LocalAssets(Context context) { this.context = context; }
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return !trusted(r.getUrl()) || !(r.isForMainFrame() ? "/pilot.html" : "/index.html").equals(r.getUrl().getPath());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            String path = r.getUrl().getPath();
            if (!trusted(r.getUrl()) || !"GET".equals(r.getMethod()) || path == null
                    || !path.matches("/[A-Za-z0-9_./-]+") || path.contains("..") || path.contains("//")) return denied();
            String type = mime(path);
            if (type == null) return denied();
            try {
                InputStream bytes = context.getAssets().open("portal" + path);
                Map<String,String> headers = new HashMap<>();
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Cache-Control", "no-store");
                headers.put("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()");
                headers.put("Content-Security-Policy", "default-src 'self'; object-src 'none'; "
                        + "frame-ancestors 'self'; base-uri 'none'; form-action 'none'; "
                        + "script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
                        + "img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:");
                return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null, 200, "OK", headers, bytes);
            } catch (IOException missing) { return denied(); }
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (HOME.equals(url)) ((Portal)view).applyRole();
        }
    }

    static final class Portal extends WebView implements LifecycleEventListener {
        final ThemedReactContext react;
        boolean therapist, disposed;
        PermissionRequest pending;

        Portal(ThemedReactContext ctx) {
            super(ctx);
            react = ctx;
            if (Build.VERSION.SDK_INT >= 26) setImportantForAutofill(IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
            WebSettings opts = getSettings();
            opts.setJavaScriptEnabled(true);
            opts.setDomStorageEnabled(true);
            opts.setAllowFileAccess(false);
            opts.setAllowContentAccess(false);
            opts.setGeolocationEnabled(false);
            opts.setMediaPlaybackRequiresUserGesture(false);
            opts.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            setWebViewClient(new LocalAssets(ctx.getApplicationContext()));
            setWebChromeClient(new WebChromeClient() {
                @Override public void onPermissionRequest(PermissionRequest request) { ask(request); }
                @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                    if (pending == request) pending = null;
                }
            });
            react.addLifecycleEventListener(this);
            loadUrl(HOME);
        }

        void applyRole() {
            if (!disposed) evaluateJavascript(therapist ?
                "window.switchPortal?.('therapist')" : "window.switchPortal?.('patient')", null);
        }

        void ask(PermissionRequest request) {
            Activity activity = react.getCurrentActivity();
            if (pending != null || disposed || !trusted(request.getOrigin())
                    || !HOME.equals(getUrl()) || !(activity instanceof PermissionAwareActivity)) {
                request.deny();
                return;
            }
            ArrayList<String> needed = new ArrayList<>();
            for (String resource : request.getResources()) {
                String permission;
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) permission = Manifest.permission.CAMERA;
                else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) permission = Manifest.permission.RECORD_AUDIO;
                else { request.deny(); return; }
                if (activity.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) needed.add(permission);
            }
            if (needed.isEmpty()) { request.grant(request.getResources()); return; }
            pending = request;
            ((PermissionAwareActivity)activity).requestPermissions(needed.toArray(new String[0]), MEDIA_ACCESS,
                (code, permissions, results) -> {
                    if (code != MEDIA_ACCESS) return false;
                    if (pending != request) return true;
                    pending = null;
                    boolean allow = !disposed && HOME.equals(getUrl()) && needed.size() == results.length;
                    for (int status : results) allow &= status == PackageManager.PERMISSION_GRANTED;
                    if (allow) request.grant(request.getResources()); else request.deny();
                    return true;
                });
        }

        @Override public void onHostPause() {
            if (disposed || pending != null) return;
            evaluateJavascript("window.stopMedia?.()", null);
            onPause();
        }
        @Override public void onHostResume() { if (!disposed) onResume(); }
        @Override public void onHostDestroy() { dispose(); }

        void dispose() {
            if (disposed) return;
            disposed = true;
            react.removeLifecycleEventListener(this);
            if (pending != null) { pending.deny(); pending = null; }
            stopLoading();
            destroy();
        }
    }
}
