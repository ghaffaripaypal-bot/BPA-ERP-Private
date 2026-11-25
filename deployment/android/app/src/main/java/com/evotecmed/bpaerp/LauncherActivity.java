package com.evotecmed.bpaerp;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

import androidx.browser.customtabs.CustomTabsIntent;

public final class LauncherActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            Uri dashboard = Uri.parse(getString(R.string.dashboard_url));
            new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, dashboard);
        } catch (ActivityNotFoundException exception) {
            Toast.makeText(this, R.string.browser_missing, Toast.LENGTH_LONG).show();
        } finally {
            finish();
        }
    }
}
