package com.echomind.assistant;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.PluginMethod;

import org.json.JSONArray;
import org.json.JSONException;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * EchoMindActionLog — durable on-device storage for the action
 * log ("What I did", 10 Dec 2026).
 *
 * The log used to live in WebView localStorage, which the OS
 * may evict under storage pressure and which disappears when
 * WebView data is cleared — receipts that vanish are not
 * receipts. The log now lives as one JSON file in the app's
 * private filesDir, which only uninstalling the app removes.
 *
 * Two methods, deliberately tiny (all log logic stays in JS,
 * frontend/src/app/lib/actionLog.ts):
 * - readLog() -> { exists, content?, recovered? }
 * - writeLog({ content }) -> {}
 *
 * Durability rules:
 * - writes are atomic: content goes to action-log.json.tmp,
 *   is flushed to disk, then renamed over action-log.json. A
 *   crash mid-write leaves the previous log intact; a leftover
 *   .tmp file is ignored by reads and overwritten by the next
 *   write;
 * - a corrupt main file (unparseable JSON — a torn write from
 *   an older build, disk damage) is preserved as
 *   action-log.json.bak and readLog reports { exists: false,
 *   recovered: true }, so the assistant starts from an empty
 *   log instead of crashing, and the corrupt copy survives for
 *   diagnosis;
 * - real I/O failures reject the call; the JS side keeps its
 *   in-memory cache and keeps answering (losing history must
 *   never break the action itself).
 *
 * The file is app-private (filesDir): no other app can read
 * it, it is never uploaded, and no permission is needed.
 */
@CapacitorPlugin(name = "EchoMindActionLog")
public class ActionLogPlugin extends Plugin {

    private static final String LOG_FILE = "action-log.json";
    private static final String TMP_FILE = "action-log.json.tmp";
    private static final String BAK_FILE = "action-log.json.bak";

    @PluginMethod
    public void readLog(PluginCall call) {
        File main = logFile(LOG_FILE);
        JSObject ret = new JSObject();
        if (!main.exists()) {
            ret.put("exists", false);
            call.resolve(ret);
            return;
        }
        try {
            String content = readUtf8(main);
            // Validate before handing it to JS: the log file
            // must be a JSON array. Anything else is corrupt.
            new JSONArray(content);
            ret.put("exists", true);
            ret.put("content", content);
            call.resolve(ret);
        } catch (JSONException corrupt) {
            preserveCorrupt(main);
            ret.put("exists", false);
            ret.put("recovered", true);
            call.resolve(ret);
        } catch (IOException e) {
            call.reject("action log read failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void writeLog(PluginCall call) {
        String content = call.getString("content");
        if (content == null) {
            call.reject("writeLog needs a content string");
            return;
        }
        try {
            // Refuse to persist anything that is not a JSON
            // array — a bug on the JS side must not be able to
            // replace a good log with garbage.
            new JSONArray(content);
        } catch (JSONException e) {
            call.reject("writeLog content is not a JSON array");
            return;
        }
        try {
            File tmp = logFile(TMP_FILE);
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(content.getBytes(StandardCharsets.UTF_8));
                out.flush();
                out.getFD().sync();
            }
            File main = logFile(LOG_FILE);
            if (!tmp.renameTo(main)) {
                throw new IOException("atomic rename failed");
            }
            call.resolve(new JSObject());
        } catch (IOException e) {
            call.reject("action log write failed: " + e.getMessage());
        }
    }

    private File logFile(String name) {
        return new File(getContext().getFilesDir(), name);
    }

    private String readUtf8(File file) throws IOException {
        byte[] bytes = new byte[(int) file.length()];
        try (FileInputStream in = new FileInputStream(file)) {
            int offset = 0;
            while (offset < bytes.length) {
                int read = in.read(bytes, offset, bytes.length - offset);
                if (read < 0) break;
                offset += read;
            }
        }
        return new String(bytes, StandardCharsets.UTF_8);
    }

    /** Move a corrupt log aside as .bak (replacing any older
        backup) so the next write starts clean and the corrupt
        bytes survive for diagnosis. Best effort: if even this
        fails, the read still reports an empty, recovered log. */
    private void preserveCorrupt(File main) {
        try {
            File bak = logFile(BAK_FILE);
            if (bak.exists()) bak.delete();
            main.renameTo(bak);
        } catch (Exception ignored) {
            // See above: recovery must not crash the read.
        }
    }
}
