package com.mwp.connect;

import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import com.facebook.react.ReactActivity;

public final class MainActivity extends ReactActivity {
    @Override
    protected String getMainComponentName() {
        return "MovementConnect";
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 30) {
            // Keep WebView controls clear of the keyboard and system bars on edge-to-edge Android.
            getWindow().setDecorFitsSystemWindows(false);
            View content = findViewById(android.R.id.content);
            content.setOnApplyWindowInsetsListener((view, windowInsets) -> {
                Insets insets = windowInsets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsets.CONSUMED;
            });
            content.requestApplyInsets();
        }
    }
}
