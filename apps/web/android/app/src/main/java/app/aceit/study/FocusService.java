package app.aceit.study;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import java.util.HashSet;
import java.util.Set;

/** Runs while a focus session lasts: brings AceIt back over any app you did not allow. */
public class FocusService extends Service {

    private static final String CHANNEL = "focus";
    private static final int NOTE_ID = 4711;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Set<String> allowed = new HashSet<>();
    private long endsAt;
    private long lastNote;

    static void start(Context c) {
        Intent i = new Intent(c, FocusService.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
        else c.startService(i);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences p = FocusPlugin.prefs(this);
        endsAt = p.getLong("endsAt", 0);
        allowed = new HashSet<>(p.getStringSet("allowed", new HashSet<>()));
        allowed.add(getPackageName());
        allowed.add("com.android.systemui");
        allowed.add("android");
        // The home screen and the phone's own call screen stay usable.
        PackageManager pm = getPackageManager();
        ResolveInfo home = pm.resolveActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0);
        if (home != null) allowed.add(home.activityInfo.packageName);
        allowed.add("com.android.server.telecom");
        allowed.add("com.android.incallui");
        allowed.add("com.google.android.dialer");

        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Focus mode", NotificationManager.IMPORTANCE_LOW));
        }
        Notification n = note();
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTE_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(NOTE_ID, n);
        handler.removeCallbacksAndMessages(null);
        handler.post(tick);
        return START_STICKY;
    }

    private Notification note() {
        long left = Math.max(0, endsAt - System.currentTimeMillis());
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Focus mode on")
            .setContentText((left / 60_000 + 1) + " min left. Only your chosen apps work.")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pi)
            .build();
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            long now = System.currentTimeMillis();
            if (now >= endsAt) {
                finish();
                return;
            }
            String top = foreground(now);
            if (top != null && !allowed.contains(top)) block(top);
            if (now - lastNote > 30_000) {
                lastNote = now;
                getSystemService(NotificationManager.class).notify(NOTE_ID, note());
            }
            handler.postDelayed(this, 1000);
        }
    };

    /** The app most recently brought to the front in the last minute. */
    private String foreground(long now) {
        UsageStatsManager usm = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
        UsageEvents events = usm.queryEvents(now - 60_000, now);
        UsageEvents.Event e = new UsageEvents.Event();
        String last = null;
        while (events.hasNextEvent()) {
            events.getNextEvent(e);
            if (e.getEventType() == UsageEvents.Event.ACTIVITY_RESUMED) last = e.getPackageName();
        }
        return last;
    }

    private void block(String pkg) {
        SharedPreferences p = FocusPlugin.prefs(this);
        String label = pkg;
        try {
            label = String.valueOf(getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(pkg, 0)));
        } catch (Exception ignored) {}
        p.edit().putInt("blocked", p.getInt("blocked", 0) + 1).putString("lastBlocked", label).apply();
        Intent i = new Intent(this, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        i.putExtra("focusBlocked", label);
        startActivity(i);
    }

    private void finish() {
        FocusPlugin.prefs(this).edit().putLong("endsAt", 0).apply();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            nm.notify(NOTE_ID + 1, new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Focus session done")
                .setContentText("Well done. Your apps are free again.")
                .setAutoCancel(true)
                .build());
        }
        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
