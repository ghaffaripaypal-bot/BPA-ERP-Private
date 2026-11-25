package com.evotecmed.bpaerp;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;

final class ErpFiles extends WebChromeClient {
    private static final int OPEN_FILE = 1;
    private static final int SAVE_FILE = 2;
    private static final long MAX_BLOB_BYTES = 64L * 1024 * 1024;
    private static final int CHUNK_BYTES = 48 * 1024;

    private final LauncherActivity activity;
    private final WebView web;
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private ValueCallback<Uri[]> upload;
    private boolean pickerOpen;
    private Transfer active;

    private static final class Transfer {
        final String url;
        final String userAgent;
        final JavaScriptReplyProxy reply;
        final long size;
        volatile boolean cancelled;
        volatile boolean saved;
        Uri document;
        OutputStream stream; // Accessed on disk worker.
        long received;
        boolean writing;

        Transfer(String url, String userAgent, JavaScriptReplyProxy reply, long size) {
            this.url = url;
            this.userAgent = userAgent;
            this.reply = reply;
            this.size = size;
        }
    }

    ErpFiles(LauncherActivity activity, WebView web) {
        this.activity = activity;
        this.web = web;
    }

    @SuppressWarnings("deprecation") // Platform file picker, with no shared storage permission.
    private boolean showPicker(Intent picker, int request) {
        try {
            activity.startActivityForResult(picker, request);
            pickerOpen = true;
            return true;
        } catch (ActivityNotFoundException unavailable) {
            activity.notifyUser(R.string.file_picker_unavailable);
            return false;
        }
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
        request.deny();
    }

    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        int mode = params.getMode();
        if (!ErpOrigin.allows(view.getUrl()) || pickerOpen || active != null
                || (mode != FileChooserParams.MODE_OPEN && mode != FileChooserParams.MODE_OPEN_MULTIPLE)) {
            callback.onReceiveValue(null);
            return true;
        }
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType("*/*");
        String[] accepted = params.getAcceptTypes();
        ArrayList<String> mimeTypes = new ArrayList<>();
        for (String type : accepted) {
            if (type != null && type.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+*-]+")) mimeTypes.add(type);
        }
        if (mimeTypes.size() == 1) picker.setType(mimeTypes.get(0));
        else if (!mimeTypes.isEmpty()) picker.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes.toArray(new String[0]));
        picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, mode == FileChooserParams.MODE_OPEN_MULTIPLE);
        if (showPicker(picker, OPEN_FILE)) upload = callback;
        else callback.onReceiveValue(null);
        return true;
    }

    boolean handleResult(int request, int result, Intent data) {
        if (request != OPEN_FILE && request != SAVE_FILE) return false;
        pickerOpen = false;
        Intent selected = result == Activity.RESULT_OK ? data : null;
        if (request == OPEN_FILE) {
            if (upload != null) upload.onReceiveValue(selectedFiles(selected));
            upload = null;
        } else if (active != null) {
            Transfer transfer = active;
            transfer.document = selected == null ? null : selected.getData();
            if (!isDocument(transfer.document)) cancelTransfer(transfer, false);
            else if (transfer.reply == null) disk.execute(() -> copyHttps(transfer));
            else reply(transfer, "ready");
        }
        return true;
    }

    private boolean isDocument(Uri uri) {
        return uri != null && "content".equals(uri.getScheme())
                && DocumentsContract.isDocumentUri(activity, uri);
    }

    private Uri[] selectedFiles(Intent data) {
        if (data == null) return null;
        ArrayList<Uri> files = new ArrayList<>();
        ClipData clips = data.getClipData();
        if (clips == null && isDocument(data.getData())) files.add(data.getData());
        for (int i = 0; clips != null && i < clips.getItemCount(); i++) {
            Uri uri = clips.getItemAt(i).getUri();
            if (!isDocument(uri)) return null;
            files.add(uri);
        }
        return files.isEmpty() ? null : files.toArray(new Uri[0]);
    }

    private void chooseDestination(Transfer transfer, String name, String mime) {
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType(ExportFile.mime(mime));
        picker.putExtra(Intent.EXTRA_TITLE, ExportFile.name(name));
        active = transfer;
        if (!showPicker(picker, SAVE_FILE)) cancelTransfer(transfer, false);
    }

    void downloadHttp(String url, String agent, String disposition, String mime, long contentLength) {
        if (url != null && url.startsWith("blob:")) {
            activity.notifyUser(R.string.file_webview_update);
            return;
        }
        if (!ErpOrigin.allows(web.getUrl()) || !ErpOrigin.allows(url)) {
            activity.notifyUser(R.string.external_link_blocked);
            return;
        }
        if (pickerOpen || active != null) {
            activity.notifyUser(R.string.file_save_busy);
            return;
        }
        Transfer transfer = new Transfer(url, agent, null, contentLength);
        chooseDestination(transfer, URLUtil.guessFileName(url, disposition, mime), mime);
    }

    void installBlobSupport() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return;
        try (InputStream stream = activity.getAssets().open("erp-blob-download.js")) {
            ByteArrayOutputStream script = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int n; (n = stream.read(buffer)) != -1;) script.write(buffer, 0, n);
            var origins = Collections.singleton(ErpOrigin.HTTPS);
            WebViewCompat.addWebMessageListener(web, "BpaSaveFile", origins, this::onBlobMessage);
            WebViewCompat.addDocumentStartJavaScript(web, script.toString(StandardCharsets.UTF_8.name()), origins);
        } catch (IOException unavailable) {
            activity.notifyUser(R.string.file_save_failed);
        }
    }

    private void onBlobMessage(WebView view, WebMessageCompat message, Uri source,
                               boolean mainFrame, JavaScriptReplyProxy response) {
        if (!mainFrame || !ErpOrigin.allows(source.toString()) || !ErpOrigin.allows(view.getUrl())
                || message.getType() != WebMessageCompat.TYPE_STRING) return;
        String json = message.getData();
        if (json == null || json.length() > CHUNK_BYTES * 2) return;
        try {
            JSONObject record = new JSONObject(json);
            switch (record.getString("op")) {
                case "start": startBlob(record, response); break;
                case "chunk": appendBlob(record, response); break;
                case "finish": finishBlob(response); break;
                case "cancel":
                    if (active != null && active.reply == response) cancelTransfer(active, true);
                    break;
                default: break;
            }
        } catch (JSONException | IllegalArgumentException invalid) {
            if (active != null && active.reply == response) cancelTransfer(active, true);
        }
    }

    private void startBlob(JSONObject record, JavaScriptReplyProxy response) throws JSONException {
        long size = record.getLong("size");
        if (pickerOpen || active != null || size < 0 || size > MAX_BLOB_BYTES) {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) response.postMessage("cancel");
            activity.notifyUser(size > MAX_BLOB_BYTES ? R.string.file_too_large : R.string.file_save_busy);
            return;
        }
        chooseDestination(new Transfer(null, null, response, size), record.optString("name"), record.optString("mime"));
    }

    private void appendBlob(JSONObject record, JavaScriptReplyProxy response) throws JSONException {
        Transfer transfer = active;
        if (transfer == null || transfer.reply != response || transfer.document == null || transfer.writing) return;
        byte[] bytes = Base64.decode(record.getString("bytes"), Base64.DEFAULT);
        if (bytes.length == 0 || bytes.length > CHUNK_BYTES || transfer.received + bytes.length > transfer.size) {
            cancelTransfer(transfer, true);
            return;
        }
        transfer.writing = true;
        disk.execute(() -> {
            try {
                if (transfer.cancelled) return;
                openOutput(transfer).write(bytes);
                activity.runOnUiThread(() -> {
                    if (active != transfer) return;
                    transfer.received += bytes.length;
                    transfer.writing = false;
                    reply(transfer, "next");
                });
            } catch (IOException | RuntimeException failed) {
                activity.runOnUiThread(() -> cancelTransfer(transfer, true));
            }
        });
    }

    private void finishBlob(JavaScriptReplyProxy response) {
        Transfer transfer = active;
        if (transfer == null || transfer.reply != response || transfer.document == null || transfer.writing) return;
        if (transfer.received != transfer.size) {
            cancelTransfer(transfer, true);
            return;
        }
        transfer.writing = true;
        disk.execute(() -> {
            try {
                if (transfer.cancelled) return;
                openOutput(transfer).close();
                transfer.stream = null;
                transfer.saved = true;
                activity.runOnUiThread(() -> completed(transfer));
            } catch (IOException | RuntimeException failed) {
                activity.runOnUiThread(() -> cancelTransfer(transfer, true));
            }
        });
    }

    private OutputStream openOutput(Transfer transfer) throws IOException {
        if (transfer.stream == null) {
            transfer.stream = activity.getContentResolver().openOutputStream(transfer.document, "w");
            if (transfer.stream == null) throw new IOException("Document unavailable");
        }
        return transfer.stream;
    }

    private void copyHttps(Transfer transfer) {
        HttpsURLConnection connection = null;
        try {
            if (transfer.cancelled || !ErpOrigin.allows(transfer.url)) return;
            connection = (HttpsURLConnection) new URL(transfer.url).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setUseCaches(false);
            String cookies = CookieManager.getInstance().getCookie(transfer.url);
            if (cookies != null) connection.setRequestProperty("Cookie", cookies);
            if (transfer.userAgent != null) connection.setRequestProperty("User-Agent", transfer.userAgent);
            if (connection.getResponseCode() != 200) throw new IOException("Download failed");
            try (InputStream input = connection.getInputStream(); OutputStream output = openOutput(transfer)) {
                byte[] buffer = new byte[CHUNK_BYTES];
                for (int n; !transfer.cancelled && (n = input.read(buffer)) != -1;) output.write(buffer, 0, n);
            }
            transfer.stream = null;
            if (!transfer.cancelled) {
                transfer.saved = true;
                activity.runOnUiThread(() -> completed(transfer));
            }
        } catch (IOException | RuntimeException failed) {
            activity.runOnUiThread(() -> cancelTransfer(transfer, true));
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void completed(Transfer transfer) {
        if (active != transfer) return;
        active = null;
        reply(transfer, "done");
        activity.notifyUser(R.string.file_save_complete);
    }

    private void cancelTransfer(Transfer transfer, boolean showFailure) {
        if (active != transfer) return;
        active = null;
        transfer.cancelled = true;
        reply(transfer, "cancel");
        if (isDocument(transfer.document)) disk.execute(() -> discard(transfer));
        if (showFailure) activity.notifyUser(R.string.file_save_failed);
    }

    private void reply(Transfer transfer, String status) {
        if (transfer.reply == null) return;
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        try {
            transfer.reply.postMessage(status);
        } catch (IllegalStateException pageClosed) {
            if (active == transfer) cancelTransfer(transfer, false);
        }
    }

    private void discard(Transfer transfer) {
        if (transfer.saved) return;
        try {
            if (transfer.stream != null) transfer.stream.close();
        } catch (IOException ignored) {}
        try {
            DocumentsContract.deleteDocument(activity.getContentResolver(), transfer.document);
        } catch (IOException | RuntimeException ignored) {}
    }

    void endPageTransfer() {
        if (upload != null) upload.onReceiveValue(null);
        upload = null;
        if (active != null) cancelTransfer(active, false);
    }

    void destroy() {
        endPageTransfer();
        disk.shutdown();
    }
}
