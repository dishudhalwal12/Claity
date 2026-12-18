package com.baitlens.app;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Receives ACTION_SEND text shares (e.g. a YouTube URL shared from the
 * YouTube app). Cold start: the launching intent's EXTRA_TEXT is captured
 * in load() and consumed once via getInitialShare(). Warm start: the
 * Capacitor bridge forwards onNewIntent to handleOnNewIntent().
 */
@CapacitorPlugin(name = "ShareIntent")
public class ShareIntentPlugin extends Plugin {

    // Static capture (set by MainActivity onCreate/onNewIntent and by
    // handleOnNewIntent below): plugin load()/instance timing varies, but
    // the launching intent must survive until JS consumes it.
    public static volatile String pendingShare = null;

    private String initialShare = null;

    @Override
    public void load() {
        super.load();
        if (pendingShare == null && getActivity() != null && getActivity().getIntent() != null) {
            initialShare = getActivity().getIntent().getStringExtra(Intent.EXTRA_TEXT);
        }
    }

    @PluginMethod
    public void getInitialShare(PluginCall call) {
        String text = pendingShare != null ? pendingShare : initialShare;
        JSObject result = new JSObject();
        result.put("text", text);
        call.resolve(result);
        pendingShare = null;
        initialShare = null;
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null) {
            return;
        }
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null) {
            return;
        }
        // Retain for getInitialShare(): on cold start the bridge fires
        // onNewIntent (from load()) before JS has registered a listener,
        // so notifyListeners alone would drop the launching share.
        pendingShare = text;
        initialShare = text;
        JSObject data = new JSObject();
        data.put("text", text);
        notifyListeners("shareReceived", data);
    }
}
