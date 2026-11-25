package com.evotecmed.bpaerp;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

public final class NoticeTapActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Uri link = getIntent().getData();
        String eventId = link != null && "bpa-notice".equals(link.getScheme()) ? link.getSchemeSpecificPart() : null;
        String binding = getIntent().getStringExtra("bindingId");
        PushState push = new PushState(this);
        if (PushNotice.isId(eventId) && PushNotice.isId(binding) && binding.equals(push.binding())) {
            push.queueTap(eventId, binding);
            startActivity(new Intent(this, LauncherActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        }
        finish();
    }
}
