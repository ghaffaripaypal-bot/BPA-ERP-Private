package com.evotecmed.bpaerp;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

public final class ErpMessagingService extends FirebaseMessagingService {
    private static final String CHANNEL = "erp-actions";
    private static final int NOTICE_ID = 1;

    static boolean canShow(Context context) {
        if (Build.VERSION.SDK_INT >= 33
                && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || (Build.VERSION.SDK_INT >= 24 && !manager.areNotificationsEnabled())) return false;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
            return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
        }
        return true;
    }

    static String tokenFingerprint(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return Base64.encodeToString(digest, Base64.NO_WRAP);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 unavailable", impossible);
        }
    }
    @Override
    public void onNewToken(String token) {
        String fingerprint = tokenFingerprint(token);
        boolean invalidated = new PushState(this).deviceTokenChanged(fingerprint);
        NativePushBridge.tokenChanged(fingerprint, invalidated);
    }

    @Override
    @SuppressWarnings("deprecation") // Platform notification builder for API 23–25.
    public void onMessageReceived(RemoteMessage message) {
        PushState state = new PushState(this);
        PushNotice notice = PushNotice.parse(message.getData(), state.binding());
        if (notice == null || !state.optedIn() || !canShow(this) || message.getNotification() != null) return;

        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(
                    CHANNEL, getString(R.string.push_channel), NotificationManager.IMPORTANCE_DEFAULT));
            builder = new Notification.Builder(this, CHANNEL);
        } else {
            builder = new Notification.Builder(this).setDefaults(Notification.DEFAULT_ALL);
        }
        Intent open = new Intent(this, NoticeTapActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .setData(Uri.fromParts("bpa-notice", notice.eventId, null))
                .putExtra("bindingId", notice.bindingId);
        PendingIntent tap = PendingIntent.getActivity(
                this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = builder
                .setContentTitle(getString(R.string.app_name))
                .setContentText(getString("approval".equals(notice.category) ? R.string.push_approval : R.string.push_action))
                .setSmallIcon(R.drawable.bpa_notice_icon)
                .setContentIntent(tap)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .build();
        synchronized (PushState.class) {
            if (!notice.bindingId.equals(state.binding()) || !canShow(this)) return;
            try {
                manager.notify(notice.eventId, NOTICE_ID, notification);
            } catch (SecurityException permissionChanged) {
                // Android may revoke permission between the check and notify().
            }
        }
    }
}
