package com.smartmanager.loyalty;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.List;

/**
 * In-app update for APKs installed directly (not via Google Play): downloads the new APK, verifies its SHA-256 against the release
 * feed, and opens Android's installer. Android itself refuses the APK unless it is signed with the SAME key as the installed app,
 * and always asks the customer to confirm.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final List<String> HOSTS = Arrays.asList("github.com", "raw.githubusercontent.com", "objects.githubusercontent.com");

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject o = new JSObject();
        o.put("allowed", getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(o);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void downloadAndInstall(final PluginCall call) {
        final String url = call.getString("url");
        final String sha = call.getString("sha256", "").toLowerCase();
        final long expected = call.getLong("size", 0L);
        try {
            Uri u = Uri.parse(url);
            if (!"https".equals(u.getScheme()) || !HOSTS.contains(u.getHost()) || !sha.matches("[0-9a-f]{64}")) { call.reject("bad_request"); return; }
        } catch (Exception e) { call.reject("bad_request"); return; }

        new Thread(() -> {
            File dir = new File(getContext().getCacheDir(), "updates");
            dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            File file = new File(dir, "update.apk");
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                try {
                    if (c.getResponseCode() != 200) throw new java.io.IOException("http " + c.getResponseCode());
                    long total = c.getContentLengthLong() > 0 ? c.getContentLengthLong() : expected;
                    long done = 0;
                    int lastPct = -1;
                    try (InputStream in = c.getInputStream(); OutputStream out = new java.io.FileOutputStream(file)) {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            md.update(buf, 0, n);
                            done += n;
                            if (total > 0) {
                                int pct = (int) Math.min(100, done * 100 / total);
                                if (pct != lastPct) { lastPct = pct; JSObject p = new JSObject(); p.put("percent", pct); notifyListeners("progress", p); }
                            }
                        }
                    }
                } finally { c.disconnect(); }
                StringBuilder hex = new StringBuilder();
                for (byte b : md.digest()) hex.append(String.format("%02x", b));
                if (!hex.toString().equals(sha)) { file.delete(); call.reject("corrupt"); return; }
            } catch (Exception e) {
                file.delete();
                call.reject("network", e);
                return;
            }
            try {
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
                call.resolve();
            } catch (Exception e) {
                call.reject("install_failed", e);
            }
        }).start();
    }
}
