package app.aceit.study;

import android.app.KeyguardManager;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Phone extras: fingerprint/face lock, things shared to AceIt from other apps,
 * the home-screen widget, and the weekly phone-use report (Usage access).
 */
@CapacitorPlugin(name = "Phone")
public class PhonePlugin extends Plugin {

    static final String PREFS = "aceit_phone";
    private static JSObject pendingShare;
    private static PhonePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    /** Called by MainActivity for every share intent (cold start or while open). */
    static void onShare(Context c, Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        JSObject o = new JSObject();
        String type = intent.getType() == null ? "" : intent.getType();
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        if (text != null) o.put("text", subject != null && !text.contains(subject) ? subject + "\n" + text : text);
        if (type.startsWith("image/")) {
            Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri != null) {
                try (InputStream in = c.getContentResolver().openInputStream(uri)) {
                    ByteArrayOutputStream buf = new ByteArrayOutputStream();
                    byte[] b = new byte[16384];
                    int n;
                    while (in != null && (n = in.read(b)) > 0 && buf.size() < 8_000_000) buf.write(b, 0, n);
                    o.put("image", "data:" + type + ";base64," + Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP));
                } catch (Exception ignored) {}
            }
        }
        if (o.length() == 0) return;
        pendingShare = o;
        if (instance != null) instance.notifyListeners("shared", o, true);
    }

    @PluginMethod
    public void takeShared(PluginCall call) {
        JSObject r = new JSObject();
        if (pendingShare != null) r.put("shared", pendingShare);
        pendingShare = null;
        call.resolve(r);
    }

    // ---- Fingerprint / face / screen lock ----

    @PluginMethod
    public void lockAvailable(PluginCall call) {
        KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        JSObject r = new JSObject();
        r.put("available", Build.VERSION.SDK_INT >= 29 && km != null && km.isDeviceSecure());
        call.resolve(r);
    }

    @PluginMethod
    public void unlock(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29) {
            call.reject("This Android version is too old for the app lock.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt.Builder(getContext())
                .setTitle("Unlock AceIt")
                .setSubtitle(call.getString("reason", "Use your fingerprint, face or screen lock"))
                .setDeviceCredentialAllowed(true)
                .build();
            prompt.authenticate(new CancellationSignal(), getContext().getMainExecutor(),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        JSObject r = new JSObject();
                        r.put("ok", true);
                        call.resolve(r);
                    }

                    @Override
                    public void onAuthenticationError(int code, CharSequence msg) {
                        JSObject r = new JSObject();
                        r.put("ok", false);
                        r.put("message", String.valueOf(msg));
                        call.resolve(r);
                    }
                });
        });
    }

    // ---- Home-screen widget ----

    @PluginMethod
    public void setWidget(PluginCall call) {
        SharedPreferences.Editor e = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        e.putString("w_title", call.getString("title", "AceIt"));
        e.putString("w_line1", call.getString("line1", ""));
        e.putString("w_line2", call.getString("line2", ""));
        e.apply();
        AppWidgetManager m = AppWidgetManager.getInstance(getContext());
        int[] ids = m.getAppWidgetIds(new ComponentName(getContext(), AceItWidget.class));
        for (int id : ids) AceItWidget.draw(getContext(), m, id);
        call.resolve();
    }

    // ---- Weekly phone use (needs Usage access, the same switch as Focus mode) ----

    @PluginMethod
    public void usage(PluginCall call) {
        int days = call.getInt("days", 7);
        UsageStatsManager um = (UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE);
        long end = System.currentTimeMillis();
        long start = end - days * 86_400_000L;
        Map<String, UsageStats> stats = um.queryAndAggregateUsageStats(start, end);
        PackageManager pm = getContext().getPackageManager();
        List<JSObject> list = new ArrayList<>();
        long total = 0;
        for (Map.Entry<String, UsageStats> en : stats.entrySet()) {
            long ms = en.getValue().getTotalTimeInForeground();
            if (ms < 60_000) continue;
            String pkg = en.getKey();
            if (pm.getLaunchIntentForPackage(pkg) == null) continue;
            String label = pkg;
            try {
                label = String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)));
            } catch (Exception ignored) {}
            JSObject o = new JSObject();
            o.put("id", pkg);
            o.put("label", label);
            o.put("minutes", Math.round(ms / 60_000.0));
            list.add(o);
            total += ms;
        }
        list.sort((a, b) -> Integer.compare(b.getInteger("minutes", 0), a.getInteger("minutes", 0)));
        JSArray arr = new JSArray();
        for (int i = 0; i < Math.min(12, list.size()); i++) arr.put(list.get(i));
        JSObject r = new JSObject();
        r.put("apps", arr);
        r.put("totalMinutes", Math.round(total / 60_000.0));
        r.put("days", days);
        call.resolve(r);
    }
}
