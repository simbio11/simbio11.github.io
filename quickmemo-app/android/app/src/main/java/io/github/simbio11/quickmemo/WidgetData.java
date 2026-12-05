package io.github.simbio11.quickmemo;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;

/** 위젯이 함께 쓰는 것: 저장된 메모 목록, 앱을 여는 PendingIntent, 시각 글자 */
final class WidgetData {

    private static final String PREFS = "quickmemo_widget";
    private static final String KEY_ITEMS = "items";
    private static final String ACTION_PREFIX = "io.github.simbio11.quickmemo.";

    private WidgetData() {}

    static void save(Context c, String json) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_ITEMS, json == null ? "[]" : json).apply();
    }

    static JSONArray items(Context c) {
        try {
            return new JSONArray(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_ITEMS, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static void refreshAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, ListWidget.class));
        if (ids != null && ids.length > 0) ListWidget.update(c, m, ids);
    }

    /** 위젯 버튼: 앱을 열고 할 일(new, voice)을 넘긴다. action이 null이면 그냥 연다 */
    static PendingIntent launch(Context c, String action, int requestCode) {
        Intent i = new Intent(c, MainActivity.class);
        i.setAction(action == null ? Intent.ACTION_MAIN : ACTION_PREFIX + action);
        if (action != null) i.putExtra(QuickMemoPlugin.EXTRA_ACTION, action);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, requestCode, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** 목록의 줄을 누르면 채워지는 틀 (줄마다 메모 id를 채운다) */
    static PendingIntent openTemplate(Context c) {
        Intent i = new Intent(c, MainActivity.class);
        i.setAction(ACTION_PREFIX + "open");
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        return PendingIntent.getActivity(c, 100, i, flags);
    }

    static String when(long at) {
        if (at <= 0) return "";
        Calendar now = Calendar.getInstance();
        Calendar t = Calendar.getInstance();
        t.setTimeInMillis(at);
        Date d = new Date(at);
        if (now.get(Calendar.YEAR) == t.get(Calendar.YEAR) && now.get(Calendar.DAY_OF_YEAR) == t.get(Calendar.DAY_OF_YEAR)) {
            return new SimpleDateFormat("HH:mm", Locale.KOREA).format(d);
        }
        Calendar y = (Calendar) now.clone();
        y.add(Calendar.DAY_OF_YEAR, -1);
        if (y.get(Calendar.YEAR) == t.get(Calendar.YEAR) && y.get(Calendar.DAY_OF_YEAR) == t.get(Calendar.DAY_OF_YEAR)) return "어제";
        if (now.get(Calendar.YEAR) == t.get(Calendar.YEAR)) return new SimpleDateFormat("M월 d일", Locale.KOREA).format(d);
        return new SimpleDateFormat("yyyy.M.d", Locale.KOREA).format(d);
    }
}
