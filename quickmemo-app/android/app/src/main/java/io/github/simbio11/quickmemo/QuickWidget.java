package io.github.simbio11.quickmemo;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

/** 빠른 입력 위젯: [새 메모 쓰기…]를 누르면 바로 새 메모, 마이크는 바로 말로 입력 */
public class QuickWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_quick);
            v.setOnClickPendingIntent(R.id.quick_new, WidgetData.launch(c, "new", 1));
            v.setOnClickPendingIntent(R.id.quick_voice, WidgetData.launch(c, "voice", 2));
            m.updateAppWidget(id, v);
        }
    }
}
