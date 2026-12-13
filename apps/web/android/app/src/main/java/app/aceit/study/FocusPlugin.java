package app.aceit.study;

import android.app.AppOpsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Focus mode: for a set time only the apps you chose can be used. Any other
 * app is covered by AceIt ("Focus time: back to study"). Needs "Usage access"
 * (to see which app is open) and "Display over other apps" (to come to the front).
 */
@CapacitorPlugin(name = "Focus")
public class FocusPlugin extends Plugin {

    static final String PREFS = "aceit_focus";

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private boolean hasUsage() {
        AppOpsManager ops = (AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
        int mode = Build.VERSION.SDK_INT >= 29
            ? ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), getContext().getPackageName())
            : ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), getContext().getPackageName());
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    private boolean hasOverlay() {
        return Settings.canDrawOverlays(getContext());
    }

    @PluginMethod
    public void permissions(PluginCall call) {
        JSObject r = new JSObject();
        r.put("usage", hasUsage());
        r.put("overlay", hasOverlay());
        call.resolve(r);
    }

    @PluginMethod
    public void openUsageSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** Apps with a launcher icon, to choose the allowed ones. */
    @PluginMethod
    public void apps(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> list = pm.queryIntentActivities(main, 0);
        List<JSObject> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        String me = getContext().getPackageName();
        for (ResolveInfo ri : list) {
            String pkg = ri.activityInfo.packageName;
            if (pkg.equals(me) || !seen.add(pkg)) continue;
            JSObject o = new JSObject();
            o.put("id", pkg);
            o.put("label", String.valueOf(ri.loadLabel(pm)));
            out.add(o);
        }
        Collections.sort(out, (a, b) -> a.getString("label").compareToIgnoreCase(b.getString("label")));
        JSArray arr = new JSArray();
        for (JSObject o : out) arr.put(o);
        JSObject r = new JSObject();
        r.put("apps", arr);
        call.resolve(r);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (!hasUsage() || !hasOverlay()) {
            call.reject("Allow Usage access and Display over other apps first.");
            return;
        }
        int minutes = call.getInt("minutes", 50);
        JSArray allowed = call.getArray("allowed", new JSArray());
        Set<String> set = new HashSet<>();
        try {
            for (int i = 0; i < allowed.length(); i++) set.add(allowed.getString(i));
        } catch (Exception ignored) {}
        long endsAt = System.currentTimeMillis() + minutes * 60_000L;
        prefs(getContext()).edit().putLong("endsAt", endsAt).putStringSet("allowed", set).putInt("blocked", 0).apply();
        FocusService.start(getContext());
        JSObject r = new JSObject();
        r.put("endsAt", endsAt);
        call.resolve(r);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        prefs(getContext()).edit().putLong("endsAt", 0).apply();
        getContext().stopService(new Intent(getContext(), FocusService.class));
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        SharedPreferences p = prefs(getContext());
        long endsAt = p.getLong("endsAt", 0);
        JSObject r = new JSObject();
        r.put("active", endsAt > System.currentTimeMillis());
        r.put("endsAt", endsAt);
        r.put("blocked", p.getInt("blocked", 0));
        r.put("lastBlocked", p.getString("lastBlocked", null));
        JSArray allowed = new JSArray();
        for (String s : p.getStringSet("allowed", new HashSet<>())) allowed.put(s);
        r.put("allowed", allowed);
        call.resolve(r);
    }
}
