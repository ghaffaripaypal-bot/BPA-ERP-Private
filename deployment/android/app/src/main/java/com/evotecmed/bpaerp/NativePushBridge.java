package com.evotecmed.bpaerp;

import android.Manifest;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONException;
import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.util.Collections;

final class NativePushBridge {
    private static final int PERMISSION_REQUEST = 41;
    private static final String BRIDGE_NAME = "BpaNativePush";
    private static WeakReference<NativePushBridge> current = new WeakReference<>(null); // Main thread only.

    private final LauncherActivity activity;
    private final WebView web;
    private final PushState state;
    private JavaScriptReplyProxy listener;
    private JavaScriptReplyProxy enrollment;
    private String enrollmentFingerprint;
    private String permissionId;
    private long pageEpoch;

    NativePushBridge(LauncherActivity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        this.state = new PushState(activity);
    }

    void install() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(web, BRIDGE_NAME, Collections.singleton(ErpOrigin.HTTPS), this::onMessage);
        current = new WeakReference<>(this);
    }

    private boolean onErpPage() {
        return ErpOrigin.allows(web.getUrl());
    }

    private boolean configured() {
        return !FirebaseApp.getApps(activity).isEmpty();
    }

    private void onMessage(WebView view, WebMessageCompat message, Uri source,
                           boolean mainFrame, JavaScriptReplyProxy reply) {
        if (!mainFrame || !ErpOrigin.allows(source.toString()) || !onErpPage()
                || message.getType() != WebMessageCompat.TYPE_STRING) return;
        String raw = message.getData();
        if (raw == null || raw.length() > 512) return;
        try {
            JSONObject input = new JSONObject(raw);
            String requestId = input.optString("requestId");
            switch (input.getString("op")) {
                case "prepare":
                    if (!PushNotice.isId(requestId)) return;
                    listener = reply;
                    prepare(reply, requestId);
                    break;
                case "request_permission":
                    if (!PushNotice.isId(requestId)) return;
                    listener = reply;
                    requestPermission(reply, requestId);
                    break;
                case "bound":
                    if (reply == enrollment && ErpMessagingService.canShow(activity)) {
                        state.bind(input.optString("bindingId"), enrollmentFingerprint);
                    }
                    break;
                case "signed_out":
                    pageEpoch++;
                    enrollment = null;
                    enrollmentFingerprint = null;
                    permissionId = null;
                    state.clearRegistration(true);
                    break;
                case "notice_consumed":
                    state.acknowledgeTap(input.optString("eventId"));
                    break;
                default:
                    break;
            }
        } catch (JSONException invalid) {
            // Ignore messages outside the native push contract.
        }
    }

    private void prepare(JavaScriptReplyProxy reply, String requestId) {
        if (!configured()) {
            respond(reply, requestId, "unavailable", null);
        } else if (!state.optedIn() || !ErpMessagingService.canShow(activity)) {
            respond(reply, requestId, "permission_required", null);
        } else {
            long epoch = pageEpoch;
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(activity, result -> {
                if (epoch != pageEpoch || reply != listener || !onErpPage() || !state.optedIn()) return;
                if (!result.isSuccessful() || result.getResult() == null || !ErpMessagingService.canShow(activity)) {
                    respond(reply, requestId, "unavailable", null);
                    return;
                }
                enrollment = reply;
                enrollmentFingerprint = ErpMessagingService.tokenFingerprint(result.getResult());
                respond(reply, requestId, "ready", result.getResult());
            });
        }
    }

    private void requestPermission(JavaScriptReplyProxy reply, String requestId) {
        if (!configured()) {
            respond(reply, requestId, "unavailable", null);
        } else if (ErpMessagingService.canShow(activity)) {
            state.consent();
            respond(reply, requestId, "permission_granted", null);
        } else if (Build.VERSION.SDK_INT >= 33 && permissionId == null) {
            permissionId = requestId;
            activity.requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, PERMISSION_REQUEST);
        } else {
            respond(reply, requestId, "permission_required", null);
        }
    }

    boolean onPermissionResult(int requestCode) {
        if (requestCode != PERMISSION_REQUEST) return false;
        String requestId = permissionId;
        permissionId = null;
        if (requestId != null && listener != null && onErpPage()) {
            boolean granted = ErpMessagingService.canShow(activity);
            if (granted) state.consent();
            respond(listener, requestId, granted ? "permission_granted" : "permission_required", null);
        }
        return true;
    }

    private void respond(JavaScriptReplyProxy reply, String requestId, String status, String token) {
        try {
            JSONObject body = new JSONObject()
                    .put("requestId", requestId)
                    .put("status", status)
                    .put("installationId", state.installationId());
            if (token != null) body.put("token", token);
            post(reply, body.toString());
        } catch (JSONException invalid) {
            // Fixed JSON keys and scalar values are valid by construction.
        }
    }

    private void post(JavaScriptReplyProxy reply, String json) {
        if (reply == null || !onErpPage()) return;
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        try {
            reply.postMessage(json);
        } catch (IllegalStateException pageGone) {
            // A reply proxy expires when its frame is removed.
        }
    }

    void pageChanged() {
        pageEpoch++;
        listener = null;
        enrollment = null;
        enrollmentFingerprint = null;
        permissionId = null;
    }

    void destroy() {
        pageChanged();
        if (current.get() == this) current.clear();
    }

    static void tokenChanged(String fingerprint, boolean invalidated) {
        new Handler(Looper.getMainLooper()).post(() -> {
            NativePushBridge active = current.get();
            if (active != null && (invalidated || (active.enrollmentFingerprint != null
                    && !active.enrollmentFingerprint.equals(fingerprint)))) {
                active.pageEpoch++;
                active.enrollment = null;
                active.enrollmentFingerprint = null;
                active.post(active.listener, "{\"type\":\"token_changed\"}");
            }
        });
    }
}
