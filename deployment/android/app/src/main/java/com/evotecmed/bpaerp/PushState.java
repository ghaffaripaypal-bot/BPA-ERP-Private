package com.evotecmed.bpaerp;

import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;

import java.util.UUID;

final class PushState {
    private final Context context;
    private final SharedPreferences values;

    PushState(Context context) {
        this.context = context.getApplicationContext();
        values = this.context.getSharedPreferences("native-erp-push", Context.MODE_PRIVATE);
    }

    String installationId() {
        String id = values.getString("installation", null);
        if (PushNotice.isId(id)) return id;
        id = UUID.randomUUID().toString();
        values.edit().putString("installation", id).apply();
        return id;
    }

    boolean optedIn() {
        return values.getBoolean("opt_in", false);
    }

    void consent() {
        values.edit().putBoolean("opt_in", true).apply();
    }

    String binding() {
        return values.getString("binding", null);
    }

    void bind(String id, String expectedToken) {
        synchronized (PushState.class) {
            if (!PushNotice.isId(id) || !optedIn() || expectedToken == null) return;
            if (id.equals(binding()) && expectedToken.equals(values.getString("token_hash", null))) return;
            values.edit().putString("binding", id).putString("token_hash", expectedToken)
                    .remove("pending").apply();
            cancelNotices();
        }
    }

    boolean deviceTokenChanged(String fingerprint) {
        synchronized (PushState.class) {
            if (binding() == null || fingerprint.equals(values.getString("token_hash", null))) return false;
            clearRegistration(false);
            return true;
        }
    }

    void clearRegistration(boolean revokeConsent) {
        synchronized (PushState.class) {
            SharedPreferences.Editor edit = values.edit().remove("binding").remove("pending").remove("token_hash");
            if (revokeConsent) edit.remove("opt_in");
            edit.apply();
            cancelNotices();
        }
    }
    void queueTap(String eventId, String bindingId) {
        if (PushNotice.isId(eventId) && PushNotice.isId(bindingId) && bindingId.equals(binding())) {
            values.edit().putString("pending", eventId).apply();
        }
    }

    String pendingTap() {
        String event = values.getString("pending", null);
        return PushNotice.isId(event) && PushNotice.isId(binding()) ? event : null;
    }

    void acknowledgeTap(String eventId) {
        if (eventId.equals(pendingTap())) values.edit().remove("pending").apply();
    }

    private void cancelNotices() {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.cancelAll();
    }
}
