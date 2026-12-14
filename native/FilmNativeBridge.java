package app.filmstudio.camera;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Plain WebView JavaScript interface (window.FilmNative). It does not depend on the Capacitor
 * plugin protocol, so the web layer can always tell it is inside the app and save pictures.
 * Every method returns a string: "ok", "OK:<value>" or "ERR:<message>".
 */
public class FilmNativeBridge {
    private final Activity activity;

    public FilmNativeBridge(Activity activity) {
        this.activity = activity;
    }

    private File part(String id) {
        String safe = id == null ? "x" : id.replaceAll("[^A-Za-z0-9_-]", "");
        return new File(activity.getCacheDir(), "film-" + safe + ".part");
    }

    private static String err(Exception e) {
        return "ERR:" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
    }

    private static void copy(InputStream in, OutputStream out) throws Exception {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    @JavascriptInterface
    public String ping() {
        return "{\"sdk\":" + Build.VERSION.SDK_INT + ",\"model\":\"" + Build.MODEL.replace("\"", "") + "\"}";
    }

    @JavascriptInterface
    public String append(String id, String first, String data) {
        try (FileOutputStream os = new FileOutputStream(part(id), !"1".equals(first))) {
            os.write(Base64.decode(data, Base64.DEFAULT));
            return "ok";
        } catch (Exception e) {
            return err(e);
        }
    }

    @JavascriptInterface
    public String commit(String id, String name, String mime) {
        File f = part(id);
        if (!f.exists()) return "ERR:no data";
        if (Build.VERSION.SDK_INT < 29) return "ERR:android-too-old";
        ContentResolver resolver = activity.getContentResolver();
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
            return "OK:" + Environment.DIRECTORY_PICTURES + "/Film Studio/" + name;
        } catch (Exception e) {
            if (uri != null) {
                try {
                    resolver.delete(uri, null, null);
                } catch (Exception ignored) {
                }
            }
            return err(e);
        }
    }

    @JavascriptInterface
    public String share(String id, String name, String mime) {
        File f = part(id);
        if (!f.exists()) return "ERR:no data";
        try {
            File out = new File(activity.getCacheDir(), name);
            try (InputStream in = new FileInputStream(f); OutputStream os = new FileOutputStream(out)) {
                copy(in, os);
            }
            f.delete();
            final Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", out);
            final Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    activity.startActivity(Intent.createChooser(send, "ส่งต่อ / บันทึกรูป"));
                }
            });
            return "ok";
        } catch (Exception e) {
            return err(e);
        }
    }
}
