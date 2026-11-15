package com.ankool.goldrushmanager;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Debug;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private static final String LOCAL_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://appassets.androidplatform.net/game.html";
    private static final int REQUEST_SAVE = 1001;
    private static final int REQUEST_LOAD = 1002;

    private FrameLayout root;
    private WebView webView;
    private String pendingSaveJson;
    private String pendingSaveName;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView.setWebContentsDebuggingEnabled(true);
        getWindow().setStatusBarColor(Color.rgb(13, 15, 18));
        getWindow().setNavigationBarColor(Color.rgb(13, 15, 18));
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(13, 15, 18));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        webView.addJavascriptInterface(new Bridge(), "GoldRushAndroid");
        webView.setWebViewClient(new LocalWebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Log.i("GoldRushWeb", message.message() + " @" + message.lineNumber());
                return true;
            }
        });
        // La WebView ne décale pas son contenu selon son propre padding : elle
        // dessinait la page sous la barre d'état et la barre de navigation.
        // Elle est donc placée dans un conteneur dont le padding, lui, réduit
        // réellement la zone de la WebView aux parties visibles de l'écran.
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(13, 15, 18));
        root.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);

        if (Build.VERSION.SDK_INT >= 30) {
            // Barres système, encoche et clavier : en bord à bord, adjustResize
            // n'a plus d'effet, le clavier est donc traité comme un inset.
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                Log.i("GoldRushDiag", "{\"event\":\"insets\",\"left\":" + bars.left +
                    ",\"top\":" + bars.top + ",\"right\":" + bars.right +
                    ",\"bottom\":" + bars.bottom + "}");
                return WindowInsets.CONSUMED;
            });
            root.requestApplyInsets();
        }

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(START_URL);
        }
    }

    private class LocalWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!LOCAL_HOST.equals(uri.getHost())) {
                return textResponse("Ressource externe bloquée");
            }
            String path = uri.getPath();
            if (path == null || path.isEmpty() || "/".equals(path)) path = "/game.html";
            if (path.startsWith("/")) path = path.substring(1);
            if (path.contains("..")) return textResponse("Chemin invalide");
            try {
                InputStream stream = getAssets().open(path);
                return new WebResourceResponse(mimeType(path), encodingFor(path), stream);
            } catch (IOException error) {
                return textResponse("Asset introuvable: " + path);
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !LOCAL_HOST.equals(request.getUrl().getHost());
        }
    }

    private WebResourceResponse textResponse(String text) {
        return new WebResourceResponse(
            "text/plain",
            "UTF-8",
            new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8))
        );
    }

    private String encodingFor(String path) {
        return path.endsWith(".html") || path.endsWith(".htm") ||
            path.endsWith(".js") || path.endsWith(".mjs") ||
            path.endsWith(".css") || path.endsWith(".json") ||
            path.endsWith(".svg") ? "UTF-8" : null;
    }

    private String mimeType(String path) {
        if (path.endsWith(".html") || path.endsWith(".htm")) return "text/html";
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private class Bridge {
        @JavascriptInterface
        public void saveSnapshot(String json, String filename) {
            runOnUiThread(() -> beginSave(json, filename));
        }

        @JavascriptInterface
        public void loadSnapshot() {
            runOnUiThread(MainActivity.this::beginLoad);
        }

        @JavascriptInterface
        public String processMemory() {
            Debug.MemoryInfo info = new Debug.MemoryInfo();
            Debug.getMemoryInfo(info);
            JSONObject result = new JSONObject();
            try {
                result.put("totalPssKb", info.getTotalPss());
                result.put("totalPrivateDirtyKb", info.getTotalPrivateDirty());
                result.put("dalvikPssKb", info.dalvikPss);
                result.put("nativePssKb", info.nativePss);
                result.put("otherPssKb", info.otherPss);
            } catch (Exception ignored) {
            }
            return result.toString();
        }

        @JavascriptInterface
        public void logDiagnostic(String message) {
            Log.i("GoldRushDiag", message == null ? "" : message);
        }
    }

    private void beginSave(String json, String filename) {
        if (json == null) {
            callJs("window.goldRushAndroidSaveResult && window.goldRushAndroidSaveResult(false)");
            return;
        }
        pendingSaveJson = json;
        pendingSaveName = sanitizeFilename(filename);
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, pendingSaveName);
        try {
            startActivityForResult(intent, REQUEST_SAVE);
        } catch (ActivityNotFoundException error) {
            pendingSaveJson = null;
            pendingSaveName = null;
            callJs("window.goldRushAndroidSaveResult && window.goldRushAndroidSaveResult(false)");
        }
    }

    private void beginLoad() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
            "application/json", "text/plain", "application/octet-stream"
        });
        try {
            startActivityForResult(intent, REQUEST_LOAD);
        } catch (ActivityNotFoundException error) {
            callJs("window.goldRushAndroidLoadError && window.goldRushAndroidLoadError(" +
                JSONObject.quote("Aucun sélecteur de fichier disponible") + ")");
        }
    }

    private String sanitizeFilename(String filename) {
        if (filename == null || filename.trim().isEmpty()) return "grm-extraction.json";
        String safe = filename.replaceAll("[\\\\/:*?\"<>|]", "_");
        return safe.endsWith(".json") ? safe : safe + ".json";
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_SAVE) {
            boolean saved = false;
            if (resultCode == RESULT_OK && data != null && data.getData() != null &&
                pendingSaveJson != null) {
                try (OutputStream output = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    if (output != null) {
                        output.write(pendingSaveJson.getBytes(StandardCharsets.UTF_8));
                        saved = true;
                    }
                } catch (IOException error) {
                    Log.e("GoldRushSave", "écriture impossible", error);
                }
            }
            pendingSaveJson = null;
            pendingSaveName = null;
            Toast.makeText(this, saved ? "Sauvegarde exportée" : "Sauvegarde annulée", Toast.LENGTH_SHORT).show();
            callJs("window.goldRushAndroidSaveResult && window.goldRushAndroidSaveResult(" + saved + ")");
            return;
        }
        if (requestCode == REQUEST_LOAD) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                callJs("window.goldRushAndroidLoadCancelled && window.goldRushAndroidLoadCancelled()");
                return;
            }
            try (InputStream input = getContentResolver().openInputStream(data.getData())) {
                if (input == null) throw new IOException("flux vide");
                BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8));
                StringBuilder text = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) text.append(line).append('\n');
                callJs("window.goldRushAndroidLoad && window.goldRushAndroidLoad(" +
                    JSONObject.quote(text.toString()) + ")");
            } catch (IOException error) {
                Log.e("GoldRushLoad", "lecture impossible", error);
                callJs("window.goldRushAndroidLoadError && window.goldRushAndroidLoadError(" +
                    JSONObject.quote(error.getMessage() == null ? "lecture impossible" : error.getMessage()) + ")");
            }
        }
    }

    private void callJs(String script) {
        if (webView != null) webView.evaluateJavascript(script, null);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            if (root != null) root.removeView(webView);
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        root = null;
        super.onDestroy();
    }
}
