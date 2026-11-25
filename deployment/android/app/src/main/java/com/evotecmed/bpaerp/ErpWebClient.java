package com.evotecmed.bpaerp;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;

final class ErpWebClient extends WebViewClient {
    private final LauncherActivity activity;
    private final ErpFiles files;
    private final NativePushBridge nativePush;

    ErpWebClient(LauncherActivity activity, ErpFiles files, NativePushBridge nativePush) {
        this.activity = activity;
        this.files = files;
        this.nativePush = nativePush;
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return blockNavigation(request.getUrl().toString(), request.isForMainFrame());
    }

    @Override
    @SuppressWarnings("deprecation") // Fallback for Android 6.
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
        return blockNavigation(url, true);
    }

    private boolean blockNavigation(String url, boolean showMessage) {
        boolean blocked = !ErpOrigin.allows(url);
        if (blocked && showMessage) activity.notifyUser(R.string.external_link_blocked);
        return blocked;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (request.isForMainFrame() && !ErpOrigin.allows(request.getUrl().toString())) {
            return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
        }
        return null;
    }

    @Override
    public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
        nativePush.pageChanged();
        files.endPageTransfer();
        if (blockNavigation(url, true)) view.stopLoading();
    }

    @Override
    public void onPageFinished(WebView view, String url) {
        if (ErpOrigin.allows(url)) activity.dispatchPendingNotice();
    }
}
