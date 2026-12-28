package io.github.baebae6ae.hexastrike;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** What a browser gives the web version and an app has to do itself: the share sheet, saving a picture. */
@CapacitorPlugin(name = "Phone")
public class PhonePlugin extends Plugin {

    @PluginMethod
    public void share(PluginCall call) {
        String text = call.getString("text", ""), title = call.getString("title", ""), jpeg = call.getString("jpeg");
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            if (jpeg != null) {
                File dir = new File(getContext().getCacheDir(), "share");
                if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException("no cache folder");
                File f = new File(dir, "hexa-comics.jpg");
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(Base64.decode(jpeg, Base64.DEFAULT));
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
                send.setType("image/jpeg");
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(android.content.ClipData.newRawUri("", uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_TEXT, text);
            }
            if (!title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
            Intent chooser = Intent.createChooser(send, title.isEmpty() ? null : title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("share failed", e);
        }
    }

    /** Into the gallery. Needs no permission from Android 10 on; older phones use the share sheet instead (js/native.js). */
    @PluginMethod
    public void savePicture(PluginCall call) {
        String jpeg = call.getString("jpeg");
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || jpeg == null) {
            call.reject("not here");
            return;
        }
        ContentResolver cr = getContext().getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.Images.Media.DISPLAY_NAME, "hexa-comics-" + System.currentTimeMillis() + ".jpg");
        v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        v.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/HexaStrike");
        Uri uri = null;
        try {
            uri = cr.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (uri == null) throw new java.io.IOException("no place for the picture");
            try (OutputStream out = cr.openOutputStream(uri)) {
                if (out == null) throw new java.io.IOException("no place for the picture");
                out.write(Base64.decode(jpeg, Base64.DEFAULT));
            }
            call.resolve();
        } catch (Exception e) {
            if (uri != null) cr.delete(uri, null, null);
            call.reject("save failed", e);
        }
    }

    @PluginMethod
    public void leave(PluginCall call) {
        getActivity().runOnUiThread(() -> getActivity().moveTaskToBack(true));
        call.resolve();
    }
}
