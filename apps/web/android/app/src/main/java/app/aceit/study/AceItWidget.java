package app.aceit.study;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;

/** Home-screen widget: days to the exam and today's goal. The app updates it when it opens. */
public class AceItWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) draw(c, m, id);
    }

    static void draw(Context c, AppWidgetManager m, int id) {
        SharedPreferences p = c.getSharedPreferences(PhonePlugin.PREFS, Context.MODE_PRIVATE);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_aceit);
        v.setTextViewText(R.id.w_title, p.getString("w_title", "AceIt"));
        v.setTextViewText(R.id.w_line1, p.getString("w_line1", "Open AceIt once to fill this in"));
        v.setTextViewText(R.id.w_line2, p.getString("w_line2", ""));
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("aceit://"), c, MainActivity.class);
        v.setOnClickPendingIntent(R.id.w_root,
            PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        Intent practise = new Intent(Intent.ACTION_VIEW, Uri.parse("aceit://practise"), c, MainActivity.class);
        v.setOnClickPendingIntent(R.id.w_go,
            PendingIntent.getActivity(c, 1, practise, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        m.updateAppWidget(id, v);
    }
}
