package com.evotecmed.bpaerp;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.window.OnBackInvokedDispatcher;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

public final class LauncherActivity extends Activity {
    private WebView web;
    private ErpFiles files;
    private PushState pushState;
    private NativePushBridge nativePush;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout frame = new FrameLayout(this);
        installInsets(frame);
        web = new WebView(this);
        configure(web);
        files = new ErpFiles(this, web);
        pushState = new PushState(this);
        nativePush = new NativePushBridge(this, web);
        nativePush.install();
        web.setWebViewClient(new ErpWebClient(this, files, nativePush));
        web.setWebChromeClient(files);
        web.setDownloadListener(files::downloadHttp);
        files.installBlobSupport();
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(frame);
        if (state == null || web.restoreState(state) == null) {
            String dashboard = getString(R.string.dashboard_url);
            String notice = PushNotice.url(dashboard, pushState.pendingTap());
            web.loadUrl(notice == null ? dashboard : notice);
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBackWithinApp);
        }
    }

    @SuppressLint("SetJavaScriptEnabled") // The ERP application requires JS. Navigation and bridge exposure are origin-scoped.
    @SuppressWarnings("deprecation")
    private void configure(WebView view) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(view, false);
    }

    @SuppressWarnings("deprecation")
    private void installInsets(View frame) {
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        web.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onStop() {
        CookieManager.getInstance().flush();
        super.onStop();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goBackWithinApp();
    }

    private void goBackWithinApp() {
        if (web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int request, int result, Intent data) {
        if (!files.handleResult(request, result, data)) super.onActivityResult(request, result, data);
    }

    @Override
    protected void onDestroy() {
        if (nativePush != null) nativePush.destroy();
        if (files != null) files.destroy();
        if (web != null) {
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        dispatchPendingNotice();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (nativePush != null) nativePush.onPermissionResult(code);
    }

    void dispatchPendingNotice() {
        String event = pushState.pendingTap();
        String url = PushNotice.url(getString(R.string.dashboard_url), event);
        if (url == null || !ErpOrigin.allows(web.getUrl())) return;
        if (event.equals(android.net.Uri.parse(web.getUrl()).getQueryParameter("nativeNotice"))) return;
        web.evaluateJavascript("(() => {"
                + "if (location.origin !== " + JSONObject.quote(ErpOrigin.HTTPS) + ") return;"
                + "const eventId = " + JSONObject.quote(event) + ";"
                + "const target = new URL(location.href);"
                + "target.searchParams.set('nativeNotice', eventId);"
                + "history.replaceState(history.state, '', target);"
                + "window.dispatchEvent(new CustomEvent('bpa:native-notice', {detail:{eventId}}));"
                + "})()", null);
    }
    void notifyUser(int message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }
}
