package app.filmstudio.camera;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;

/**
 * Saves a JPEG into the phone's photo gallery (Pictures/Film Studio) through MediaStore.
 * A WebView cannot do this on its own: blob downloads and navigator.share are not available in it.
 */
@CapacitorPlugin(name = "PhotoSaver")
public class PhotoSaverPlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        String data = call.getString("data");
        String name = call.getString("name", "film.jpg");
        String mime = call.getString("mime", "image/jpeg");
        if (data == null || data.isEmpty()) {
            call.reject("no data");
            return;
        }
        if (Build.VERSION.SDK_INT < 29) {
            call.reject("android-too-old");
            return;
        }
        Uri uri = null;
        ContentResolver resolver = getContext().getContentResolver();
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, name);
            values.put(MediaStore.Images.Media.MIME_TYPE, mime);
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Film Studio");
            values.put(MediaStore.Images.Media.IS_PENDING, 1);
            uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new Exception("insert failed");
            try (OutputStream os = resolver.openOutputStream(uri)) {
                if (os == null) throw new Exception("open failed");
                os.write(bytes);
            }
            values.clear();
            values.put(MediaStore.Images.Media.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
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
            call.reject(e.getMessage() == null ? "save failed" : e.getMessage());
        }
    }
}
