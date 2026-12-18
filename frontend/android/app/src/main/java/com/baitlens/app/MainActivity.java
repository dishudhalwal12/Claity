package com.baitlens.app;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        if (getIntent() != null) {
            ShareIntentPlugin.pendingShare = getIntent().getStringExtra(Intent.EXTRA_TEXT);
        }
        registerPlugin(ShareIntentPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null) {
                ShareIntentPlugin.pendingShare = text;
            }
        }
    }
}
