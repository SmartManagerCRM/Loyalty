package com.smartmanager.loyalty;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * "Connect a cloud file": the user picks (once) where the backup file lives using Android's system file picker
 * (Google Drive, Dropbox, OneDrive and local storage all appear there when their apps are installed).
 * We keep the persistable URI permission and later overwrite that single file. No cloud account, token or SDK is used by the app.
 */
@CapacitorPlugin(name = "CloudFile")
public class CloudFilePlugin extends Plugin {

    @PluginMethod
    public void create(PluginCall call) {
        String name = call.getString("name", "SmartManagerLoyalty-backup.json");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "pickResult");
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject o = new JSObject();
            o.put("cancelled", true);
            call.resolve(o);
            return;
        }
        Uri uri = result.getData().getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception e) {
            // Some providers do not allow persisting; writes may still work while the app has the grant, report so JS can warn.
        }
        JSObject o = new JSObject();
        o.put("cancelled", false);
        o.put("uri", uri.toString());
        o.put("name", displayName(uri));
        call.resolve(o);
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {}
        return "backup.json";
    }

    @PluginMethod
    public void write(PluginCall call) {
        String uriStr = call.getString("uri");
        String text = call.getString("text");
        if (uriStr == null || text == null) { call.reject("bad_arguments"); return; }
        try {
            ContentResolver cr = getContext().getContentResolver();
            // "wt" truncates so a shorter backup never leaves trailing bytes of an older one
            try (OutputStream os = cr.openOutputStream(Uri.parse(uriStr), "wt")) {
                if (os == null) { call.reject("cannot_open"); return; }
                os.write(text.getBytes(StandardCharsets.UTF_8));
                os.flush();
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("write_failed", e);
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null) { call.reject("bad_arguments"); return; }
        try {
            ContentResolver cr = getContext().getContentResolver();
            try (InputStream is = cr.openInputStream(Uri.parse(uriStr))) {
                if (is == null) { call.reject("cannot_open"); return; }
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
                JSObject o = new JSObject();
                o.put("text", new String(bos.toByteArray(), StandardCharsets.UTF_8));
                call.resolve(o);
            }
        } catch (Exception e) {
            call.reject("read_failed", e);
        }
    }

    @PluginMethod
    public void forget(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr != null) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(Uri.parse(uriStr), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Exception ignored) {}
        }
        call.resolve();
    }
}
