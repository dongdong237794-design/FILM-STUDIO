package app.filmstudio.camera;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PhotoSaverPlugin.class);
        super.onCreate(savedInstanceState);
        installNativeBridge();
    }

    @Override
    public void onStart() {
        super.onStart();
        installNativeBridge();
    }

    private void installNativeBridge() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().addJavascriptInterface(new FilmNativeBridge(this), "FilmNative");
            }
        } catch (Exception ignored) {
        }
    }
}
