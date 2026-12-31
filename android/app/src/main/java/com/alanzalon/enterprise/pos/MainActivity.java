package com.alanzalon.enterprise.pos;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.InputStream;
import java.io.FileWriter;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Alanzalon Enterprise POS — tablet shell.
 *
 * Loads the live POS (https://alanzalon-pos.vercel.app) full-screen in a
 * WebView, so every web release reaches installed tablets instantly with
 * no APK reinstall. Offline (no validated internet, or the live load
 * fails), it serves the POS build bundled in the APK assets instead —
 * intercepted on the SAME origin, so the saved login, POS snapshot,
 * device choice, and offline queue in localStorage all carry over.
 * Login/session persist via cookies + DOM storage. The device stays on
 * its chosen station (saved by the web app itself).
 *
 * Startup is crash-safe: any failure during onCreate (e.g. a missing or
 * broken WebView provider, common on some OEM builds) shows an on-screen
 * error with details the owner can screenshot, instead of the app
 * silently closing.
 */
public class MainActivity extends Activity {
    private static final String TAG = "AlanzalonPOS";
    private static final String POS_URL = "https://alanzalon-pos.vercel.app";
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final String PREFS_UPDATES = "app_updates";
    private static final String PREF_LAST_SEEN_VERSION = "last_seen_version_code";

    /**
     * "What's new" notes, keyed by versionCode.
     * Add one entry here on EVERY release (see android/README.md):
     * versionCode -> {versionName, bullet, bullet, ...} in English.
     * The app UI is English (Arabic is the second language option in the
     * POS itself); do not add Tagalog text to the app.
     */
    private static final TreeMap<Integer, String[]> CHANGELOG = new TreeMap<>();
    static {
        CHANGELOG.put(1, new String[]{"1.0.0",
                "First Android app of Alanzalon POS for tablet and phone.",
                "Full-screen POS — no browser bar, and the screen stays awake while the app is open.",
                "Log in, choose a Station (Cashier, Bar, Kitchen, Customer), and the device stays on that station.",
                "Spacing and sizes tuned for tablets — large buttons and ticket cards."});
        CHANGELOG.put(2, new String[]{"1.0.1",
                "Fixed the app closing by itself on open.",
                "If there is a problem opening the app, an error screen you can screenshot is shown instead of the app simply closing.",
                "More stable on different tablets and phones."});
        CHANGELOG.put(3, new String[]{"1.0.2",
                "The Alanzalon Enterprise (AE) logo is now the app icon on the home screen.",
                "The logo is high resolution — the icon and splash screen stay clear even on a large tablet."});
        CHANGELOG.put(4, new String[]{"1.0.3",
                "This \"What's new\" screen — when you install a new version of the app, you immediately see what changed.",
                "It shows only once per new version; after you tap OK, it will not repeat."});
        CHANGELOG.put(5, new String[]{"1.1.0",
                "Local connection (Wi-Fi / IP): the Cashier app is the local server for the stations.",
                "On the Cashier, Admin → POS Settings shows the IP address and pairing code. On a station device, open Station and type the Cashier IP.",
                "Tickets now reach Bar/Kitchen fast inside the shop even with weak or no internet; cloud sync continues as backup.",
                "The Cashier app must stay open and all devices must be on the same Wi-Fi. If the Cashier is unreachable, the station automatically uses the cloud."});
        CHANGELOG.put(6, new String[]{"1.2.0",
                "Offline mode: the POS now opens even without internet.",
                "The POS itself is saved in the app, so even in airplane mode you can take orders on the Cashier and see tickets on Bar/Kitchen via local Wi-Fi (IP).",
                "You only need to log in and open the app once with internet. When internet returns, orders made offline sync to the cloud automatically.",
                "With internet, the POS is live as before — updates are automatic."});
        CHANGELOG.put(7, new String[]{"1.2.1",
                "Orders are now blocked while the shift is closed. Open the shift first and enter the opening cash amount in the drawer before taking orders.",
                "The opening cash amount is recorded on the shift and included in the expected drawer cash in shift reports.",
                "All app text is now in English."});
        CHANGELOG.put(8, new String[]{"1.2.2",
                "Fixed the loading screen logo flickering — the logo now changes only once, smoothly."});
        CHANGELOG.put(9, new String[]{"1.2.3",
                "Local server info moved to the new Device page — connect other devices from there.",
                "The Cashier header is cleaner: the Local server label no longer covers the store name. Tap ⋯, then Device, to see the server IP address and pairing code."});
    }

    private FrameLayout rootView;
    private WebView webView;
    private LinearLayout offlineView;
    private View whatsNewView;
    private int currentVersionCode;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean rendererGone;
    private LocalServer localServer;
    private volatile String currentHost = "";
    /** True while serving the bundled offline POS from APK assets. */
    private volatile boolean bundledMode = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            startPos(savedInstanceState);
        } catch (Throwable t) {
            Log.e(TAG, "Startup failed", t);
            showStartupError(t);
        }
    }

    private void startPos(Bundle savedInstanceState) {
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemBars();

        FrameLayout root = new FrameLayout(this);
        rootView = root;
        root.setBackgroundColor(Color.parseColor("#211D19"));

        localServer = new LocalServer(this);
        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        configureWebView();
        root.addView(webView);

        offlineView = buildOfflineView();
        offlineView.setVisibility(View.GONE);
        root.addView(offlineView);

        setContentView(root);

        if (savedInstanceState != null && hasValidatedInternet()) {
            webView.restoreState(savedInstanceState);
        } else {
            // No validated internet (airplane mode, shop Wi-Fi without
            // internet): serve the bundled POS immediately instead of
            // waiting for the live load to fail.
            bundledMode = !hasValidatedInternet();
            webView.loadUrl(POS_URL);
        }

        maybeShowWhatsNew();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    /**
     * Shows "What's new" once per new version: on the first launch
     * after an install/update where the stored last-seen versionCode is
     * older than the running version. Marking seen happens on OK, so if
     * the app is closed before tapping OK it shows again next launch.
     * Skipping versions shows cumulative notes since last seen.
     * Fresh install: welcome + current version's notes only. Upgrading
     * from a build without this feature (no stored value yet): current
     * version's notes only, since the previous version is unknown.
     */
    private void maybeShowWhatsNew() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            currentVersionCode = Build.VERSION.SDK_INT >= 28
                    ? (int) info.getLongVersionCode() : info.versionCode;
            String versionName = info.versionName == null ? "" : info.versionName;

            SharedPreferences prefs = getSharedPreferences(PREFS_UPDATES, MODE_PRIVATE);
            boolean hasLastSeen = prefs.contains(PREF_LAST_SEEN_VERSION);
            int lastSeen = prefs.getInt(PREF_LAST_SEEN_VERSION, 0);
            if (hasLastSeen && lastSeen >= currentVersionCode) return;

            boolean freshInstall = !hasLastSeen
                    && info.lastUpdateTime <= info.firstInstallTime + 2000;
            int showAfter = hasLastSeen ? lastSeen : currentVersionCode - 1;

            List<Map.Entry<Integer, String[]>> entries = new ArrayList<>();
            for (Map.Entry<Integer, String[]> e : CHANGELOG.entrySet()) {
                if (e.getKey() > showAfter && e.getKey() <= currentVersionCode) {
                    entries.add(e);
                }
            }
            if (entries.isEmpty()) {
                // No notes bundled for this version; don't nag on next launch.
                prefs.edit().putInt(PREF_LAST_SEEN_VERSION, currentVersionCode).apply();
                return;
            }
            showWhatsNew(freshInstall, versionName, entries);
        } catch (Throwable t) {
            // Never let update notes break POS startup.
            Log.w(TAG, "What's new check failed", t);
        }
    }

    private void showWhatsNew(boolean freshInstall, String versionName,
                              List<Map.Entry<Integer, String[]>> entries) {
        FrameLayout overlay = new FrameLayout(this);
        overlay.setBackgroundColor(Color.parseColor("#CC211D19"));
        overlay.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        overlay.setClickable(true); // taps don't fall through to the POS

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(28), dp(24), dp(28), dp(24));
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#FFFDF8"));
        cardBg.setCornerRadius(dp(20));
        card.setBackground(cardBg);
        int screenWidth = getResources().getDisplayMetrics().widthPixels;
        int cardWidth = Math.min(dp(640), screenWidth - dp(48));
        FrameLayout.LayoutParams cardParams =
                new FrameLayout.LayoutParams(cardWidth, FrameLayout.LayoutParams.WRAP_CONTENT);
        cardParams.gravity = Gravity.CENTER;
        card.setLayoutParams(cardParams);

        TextView title = new TextView(this);
        title.setText(freshInstall
                ? "Welcome to Alanzalon POS! 🎉" : "What's new 🎉");
        title.setTextColor(Color.parseColor("#211D19"));
        title.setTextSize(26);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        card.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("Alanzalon POS v" + versionName);
        subtitle.setTextColor(Color.parseColor("#8A7F70"));
        subtitle.setTextSize(16);
        subtitle.setPadding(0, dp(4), 0, dp(16));
        card.addView(subtitle);

        LinearLayout notes = new LinearLayout(this);
        notes.setOrientation(LinearLayout.VERTICAL);
        for (Map.Entry<Integer, String[]> entry : entries) {
            String[] lines = entry.getValue();
            TextView heading = new TextView(this);
            heading.setText("Version " + lines[0]);
            heading.setTextColor(Color.parseColor("#211D19"));
            heading.setTextSize(18);
            heading.setTypeface(Typeface.DEFAULT_BOLD);
            heading.setPadding(0, dp(10), 0, dp(6));
            notes.addView(heading);
            for (int i = 1; i < lines.length; i++) {
                TextView bullet = new TextView(this);
                bullet.setText("•  " + lines[i]);
                bullet.setTextColor(Color.parseColor("#3D362E"));
                bullet.setTextSize(17);
                bullet.setLineSpacing(0, 1.15f);
                bullet.setPadding(dp(8), dp(3), 0, dp(3));
                notes.addView(bullet);
            }
        }
        ScrollView scroll = new ScrollView(this);
        scroll.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));
        scroll.addView(notes);
        // Cap the notes area so the card + OK button always fit on screen,
        // but shrink to fit when the notes are short.
        int screenHeight = getResources().getDisplayMetrics().heightPixels;
        final int maxNotesHeight = Math.max(dp(120), Math.min(dp(420), screenHeight - dp(320)));
        scroll.post(() -> {
            if (scroll.getHeight() > maxNotesHeight) {
                scroll.getLayoutParams().height = maxNotesHeight;
                scroll.requestLayout();
            }
        });
        card.addView(scroll);

        Button ok = new Button(this);
        ok.setText("OK, got it");
        ok.setTextSize(18);
        ok.setMinHeight(dp(56));
        LinearLayout.LayoutParams okParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        okParams.topMargin = dp(20);
        ok.setLayoutParams(okParams);
        ok.setOnClickListener(v -> closeWhatsNew());
        card.addView(ok);

        overlay.addView(card);
        whatsNewView = overlay;
        rootView.addView(overlay);
    }

    private void closeWhatsNew() {
        getSharedPreferences(PREFS_UPDATES, MODE_PRIVATE).edit()
                .putInt(PREF_LAST_SEEN_VERSION, currentVersionCode).apply();
        if (whatsNewView != null && rootView != null) {
            rootView.removeView(whatsNewView);
        }
        whatsNewView = null;
    }

    private void hideSystemBars() {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                WindowInsetsController controller = getWindow().getInsetsController();
                if (controller != null) {
                    controller.hide(WindowInsets.Type.statusBars()
                            | WindowInsets.Type.navigationBars());
                    controller.setSystemBarsBehavior(
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                }
            } else {
                // API 26-29 fallback (older tablets).
                getWindow().getDecorView().setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                | View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
            }
        } catch (Throwable t) {
            Log.w(TAG, "hideSystemBars failed", t);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // The HTTPS POS page talks to the Cashier's plain-HTTP LAN server
        // (station devices fetch http://<cashier-ip>:8787). Without this,
        // mixed-content rules block every local request.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString()
                + " AlanzalonPOS-Android/" + appVersionName());

        webView.addJavascriptInterface(new LocalBridge(), "AlanzalonLocal");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost() == null ? "" : uri.getHost();
                boolean ours = host.equals("alanzalon-pos.vercel.app")
                        || host.endsWith(".supabase.co");
                if (ours) return false;
                // External links (maps, socials, tel:, mailto:) open outside the POS.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                    // No app can handle it; stay in the POS.
                }
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                if (!bundledMode || !"GET".equals(request.getMethod())) return null;
                Uri uri = request.getUrl();
                if (!"alanzalon-pos.vercel.app".equals(uri.getHost())) return null;
                return serveBundledAsset(uri.getPath() == null ? "/" : uri.getPath());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                if (!request.isForMainFrame()) return;
                if (!bundledMode) {
                    // Live load failed (internet dropped / unreachable):
                    // fall back to the bundled offline POS on the same
                    // origin instead of the Retry dead-end.
                    bundledMode = true;
                    view.loadUrl(POS_URL);
                } else if (offlineView != null) {
                    offlineView.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler,
                                           SslError error) {
                handler.cancel();
                if (offlineView != null) offlineView.setVisibility(View.VISIBLE);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Without this, a WebView renderer crash kills the whole app
                // (looks like the app "closes by itself"). Show Retry instead;
                // Retry recreates the activity with a fresh WebView.
                Log.e(TAG, "WebView renderer gone, didCrash=" + detail.didCrash());
                rendererGone = true;
                if (offlineView != null) offlineView.setVisibility(View.VISIBLE);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url,
                                      android.graphics.Bitmap favicon) {
                Uri uri = Uri.parse(url);
                currentHost = uri.getHost() == null ? "" : uri.getHost();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                Uri uri = Uri.parse(url);
                currentHost = uri.getHost() == null ? "" : uri.getHost();
                CookieManager.getInstance().flush();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                Intent intent = params.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST);
                } catch (ActivityNotFoundException e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });
    }


    /** True only when the active network has validated internet access. */
    private boolean hasValidatedInternet() {
        try {
            ConnectivityManager cm = (ConnectivityManager)
                    getSystemService(CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network network = cm.getActiveNetwork();
            if (network == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(network);
            return caps != null
                    && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        } catch (Throwable t) {
            Log.w(TAG, "hasValidatedInternet failed", t);
            return false;
        }
    }

    /**
     * Serves the bundled SPA build (assets/www/client) for a same-origin
     * GET while offline. Navigation paths get the SPA shell; asset paths
     * get the exact file. Same origin = saved login/snapshot carry over.
     */
    private WebResourceResponse serveBundledAsset(String path) {
        String clean = path.startsWith("/") ? path.substring(1) : path;
        boolean looksLikeFile = clean.contains(".")
                && clean.lastIndexOf('.') > clean.lastIndexOf('/');
        String assetPath = looksLikeFile
                ? "www/client/" + clean
                : "www/client/_shell.html";
        if (clean.contains("..")) {
            return new WebResourceResponse("text/plain", "utf-8", 400, "Bad Request",
                    new HashMap<>(), new ByteArrayInputStream(new byte[0]));
        }
        try {
            InputStream in = getAssets().open(assetPath);
            HashMap<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse(mimeType(assetPath), "utf-8", 200, "OK",
                    headers, in);
        } catch (Throwable t) {
            Log.w(TAG, "Bundled asset missing: " + assetPath, t);
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                    new HashMap<>(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".ico")) return "image/x-icon";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    private LinearLayout buildOfflineView() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setPadding(64, 64, 64, 64);
        layout.setBackgroundColor(Color.parseColor("#211D19"));
        layout.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        TextView title = new TextView(this);
        title.setText("Alanzalon POS");
        title.setTextColor(Color.WHITE);
        title.setTextSize(28);
        title.setGravity(Gravity.CENTER);
        layout.addView(title);

        TextView message = new TextView(this);
        message.setText("The POS could not load.\nCheck the tablet internet connection, then tap Retry.");
        message.setTextColor(Color.parseColor("#D8D2C8"));
        message.setTextSize(18);
        message.setGravity(Gravity.CENTER);
        message.setPadding(0, 32, 0, 48);
        layout.addView(message);

        Button retry = new Button(this);
        retry.setText("Retry");
        retry.setTextSize(18);
        retry.setMinHeight(160);
        retry.setMinWidth(420);
        retry.setOnClickListener(v -> {
            if (rendererGone) {
                recreate();
            } else {
                offlineView.setVisibility(View.GONE);
                bundledMode = !hasValidatedInternet();
                if (webView != null) webView.loadUrl(POS_URL);
            }
        });
        layout.addView(retry);
        return layout;
    }

    /** Visible, screenshot-able startup error instead of a silent close. */
    private void showStartupError(Throwable t) {
        StringWriter sw = new StringWriter();
        t.printStackTrace(new PrintWriter(sw));
        String details = "Device: " + Build.MANUFACTURER + " " + Build.MODEL
                + "\nAndroid: " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")"
                + "\nWebView: " + webViewPackageInfo()
                + "\n\n" + sw;
        try {
            File log = new File(getExternalFilesDir(null), "startup-error.txt");
            FileWriter writer = new FileWriter(log);
            writer.write(details);
            writer.close();
        } catch (Throwable ignored) {
            // On-screen details are the primary report path.
        }
        try {
            LinearLayout layout = new LinearLayout(this);
            layout.setOrientation(LinearLayout.VERTICAL);
            layout.setPadding(48, 64, 48, 48);
            layout.setBackgroundColor(Color.parseColor("#211D19"));

            TextView title = new TextView(this);
            title.setText("Alanzalon POS — could not open");
            title.setTextColor(Color.WHITE);
            title.setTextSize(24);
            layout.addView(title);

            TextView hint = new TextView(this);
            hint.setText("Take a screenshot of this and send it to Jarvis.\n"
                    + "Also try: Settings \u2192 Apps \u2192 Android System WebView \u2192 "
                    + "update / enable it, then open the app again.");
            hint.setTextColor(Color.parseColor("#D8D2C8"));
            hint.setTextSize(16);
            hint.setPadding(0, 24, 0, 32);
            layout.addView(hint);

            TextView body = new TextView(this);
            body.setText(details);
            body.setTextColor(Color.parseColor("#FFB4A2"));
            body.setTextSize(13);
            body.setTextIsSelectable(true);

            ScrollView scroll = new ScrollView(this);
            scroll.addView(body);
            layout.addView(scroll);

            Button retry = new Button(this);
            retry.setText("Retry");
            retry.setTextSize(18);
            retry.setMinHeight(140);
            retry.setOnClickListener(v -> recreate());
            layout.addView(retry);

            setContentView(layout);
        } catch (Throwable fatal) {
            Log.e(TAG, "Could not show startup error", fatal);
        }
    }

    private String appVersionName() {
        try {
            String name = getPackageManager()
                    .getPackageInfo(getPackageName(), 0).versionName;
            return name == null ? "unknown" : name;
        } catch (Throwable t) {
            return "unknown";
        }
    }

    private String webViewPackageInfo() {
        try {
            PackageInfo info = WebView.getCurrentWebViewPackage();
            return info == null ? "none"
                    : info.packageName + " " + info.versionName;
        } catch (Throwable t) {
            return "unknown (" + t + ")";
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && filePathCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null && !rendererGone) {
            try {
                webView.saveState(outState);
            } catch (Throwable t) {
                Log.w(TAG, "saveState failed", t);
            }
        }
    }

    @Override
    protected void onPause() {
        try {
            CookieManager.getInstance().flush();
        } catch (Throwable ignored) {
        }
        super.onPause();
    }

    /**
     * JS bridge for the local (IP/Wi-Fi) server. Only the POS site itself
     * may control it — other pages that somehow load in this WebView
     * (e.g. a Supabase auth page) get no access.
     */
    private class LocalBridge {
        private boolean trusted() {
            return "alanzalon-pos.vercel.app".equals(currentHost);
        }

        @JavascriptInterface
        public String startServer(String businessId, String token) {
            if (!trusted() || localServer == null) return "{\"running\":false}";
            return localServer.start(businessId, token);
        }

        @JavascriptInterface
        public void stopServer() {
            if (trusted() && localServer != null) localServer.stop();
        }

        @JavascriptInterface
        public void publish(String snapshotJson) {
            if (trusted() && localServer != null) localServer.publish(snapshotJson);
        }

        @JavascriptInterface
        public String getServerInfo() {
            if (!trusted() || localServer == null) return "{\"running\":false}";
            return localServer.infoJson();
        }

        @JavascriptInterface
        public String pollActions() {
            if (!trusted() || localServer == null) return "[]";
            return localServer.pollActionsJson();
        }

        @JavascriptInterface
        public void ackActions(String idsJson) {
            if (!trusted() || localServer == null || idsJson == null) return;
            java.util.List<String> ids = new java.util.ArrayList<>();
            String cleaned = idsJson.replace("[", "").replace("]", "").replace("\"", "");
            for (String part : cleaned.split(",")) {
                String id = part.trim();
                if (!id.isEmpty()) ids.add(id);
            }
            localServer.ackActions(ids);
        }
    }

    @Override
    protected void onDestroy() {
        if (localServer != null) localServer.stop();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (whatsNewView != null) {
            closeWhatsNew();
        } else if (webView != null && !rendererGone && webView.canGoBack()) {
            webView.goBack();
        } else {
            // Kiosk-style: back does not leave the POS from the main screen.
            moveTaskToBack(true);
        }
    }
}
