package app.filmstudio.camera;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Saves pictures from the web layer into the phone gallery (Pictures/Film Studio) through MediaStore,
 * or hands them to the Android share sheet. A WebView cannot do either by itself: blob downloads and
 * navigator.share are not available in it.
 *
 * The picture arrives in small base64 pieces (append) and is then committed or shared, so a big JPEG
 * never has to cross the bridge as one huge message.
 */
@CapacitorPlugin(
    name = "PhotoSaver",
    permissions = { @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }) }
)
public class PhotoSaverPlugin extends Plugin {

    /** Also expose window.FilmNative as early as possible (plugins load before the first page). */
    @Override
    public void load() {
        try {
            getBridge().getWebView().addJavascriptInterface(new FilmNativeBridge(getActivity()), "FilmNative");
        } catch (Exception ignored) {
        }
    }

    private File part(String id) {
        String safe = id == null ? "x" : id.replaceAll("[^A-Za-z0-9_-]", "");
        return new File(getContext().getCacheDir(), "save-" + safe + ".part");
    }

    private static String msg(Exception e) {
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }

    private static void copy(InputStream in, OutputStream out) throws Exception {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    /** Lets the app show whether the native side is reachable at all. */
    @PluginMethod
    public void ping(PluginCall call) {
        JSObject o = new JSObject();
        o.put("sdk", Build.VERSION.SDK_INT);
        o.put("model", Build.MODEL);
        call.resolve(o);
    }

    @PluginMethod
    public void append(PluginCall call) {
        String id = call.getString("id");
        String data = call.getString("data");
        boolean first = Boolean.TRUE.equals(call.getBoolean("first", false));
        if (id == null || data == null) {
            call.reject("bad arguments");
            return;
        }
        try (FileOutputStream os = new FileOutputStream(part(id), !first)) {
            os.write(Base64.decode(data, Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            call.reject(msg(e));
        }
    }

    @PluginMethod
    public void commit(PluginCall call) {
        File f = part(call.getString("id"));
        if (!f.exists()) {
            call.reject("no data");
            return;
        }
        if (Build.VERSION.SDK_INT >= 29) {
            saveToMediaStore(call, f);
        } else if (getPermissionState("storage") == PermissionState.GRANTED) {
            saveLegacy(call, f);
        } else {
            requestPermissionForAlias("storage", call, "storageCallback");
        }
    }

    @PermissionCallback
    private void storageCallback(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) {
            saveLegacy(call, part(call.getString("id")));
        } else {
            call.reject("storage-denied");
        }
    }

    private void saveToMediaStore(PluginCall call, File f) {
        String name = call.getString("name", "film.jpg");
        String mime = call.getString("mime", "image/jpeg");
        ContentResolver resolver = getContext().getContentResolver();
        Uri uri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, name);
            values.put(MediaStore.Images.Media.MIME_TYPE, mime);
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Film Studio");
            values.put(MediaStore.Images.Media.IS_PENDING, 1);
            uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new Exception("MediaStore insert failed");
            try (InputStream in = new FileInputStream(f); OutputStream os = resolver.openOutputStream(uri)) {
                if (os == null) throw new Exception("cannot open gallery file");
                copy(in, os);
            }
            values.clear();
            values.put(MediaStore.Images.Media.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
            f.delete();
            JSObject out = new JSObject();
            out.put("uri", uri.toString());
            out.put("path", Environment.DIRECTORY_PICTURES + "/Film Studio/" + name);
            call.resolve(out);
        } catch (Exception e) {
            if (uri != null) {
                try {
                    resolver.delete(uri, null, null);
                } catch (Exception ignored) {
                }
            }
            call.reject(msg(e));
        }
    }

    private void saveLegacy(PluginCall call, File f) {
        String name = call.getString("name", "film.jpg");
        String mime = call.getString("mime", "image/jpeg");
        try {
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Film Studio");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("cannot create folder");
            File dest = new File(dir, name);
            try (InputStream in = new FileInputStream(f); OutputStream os = new FileOutputStream(dest)) {
                copy(in, os);
            }
            f.delete();
            MediaScannerConnection.scanFile(getContext(), new String[] { dest.getAbsolutePath() }, new String[] { mime }, null);
            JSObject out = new JSObject();
            out.put("path", Environment.DIRECTORY_PICTURES + "/Film Studio/" + name);
            call.resolve(out);
        } catch (Exception e) {
            call.reject(msg(e));
        }
    }

    /** Opens the Android share sheet for the picture (Photos, Drive, Files, messengers...). */
    @PluginMethod
    public void share(PluginCall call) {
        String name = call.getString("name", "film.jpg");
        String mime = call.getString("mime", "image/jpeg");
        File f = part(call.getString("id"));
        if (!f.exists()) {
            call.reject("no data");
            return;
        }
        try {
            File out = new File(getContext().getCacheDir(), name);
            try (InputStream in = new FileInputStream(f); OutputStream os = new FileOutputStream(out)) {
                copy(in, os);
            }
            f.delete();
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(send, "ส่งต่อ / บันทึกรูป"));
            call.resolve();
        } catch (Exception e) {
            call.reject(msg(e));
        }
    }
}
