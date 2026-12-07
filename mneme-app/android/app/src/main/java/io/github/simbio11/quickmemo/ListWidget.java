package io.github.simbio11.quickmemo;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/** 메모 목록 위젯: 고정한 메모와 최근 메모를 바로 연다. 위쪽 버튼은 새 메모·말로 입력 */
public class ListWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        update(c, m, ids);
    }

    @SuppressWarnings("deprecation")
    static void update(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_list);
            Intent svc = new Intent(c, ListWidgetService.class);
            svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
            v.setRemoteAdapter(R.id.widget_list, svc);
            v.setEmptyView(R.id.widget_list, R.id.widget_empty);
            v.setPendingIntentTemplate(R.id.widget_list, WidgetData.openTemplate(c));
            v.setOnClickPendingIntent(R.id.widget_title, WidgetData.launch(c, null, 3));
            v.setOnClickPendingIntent(R.id.widget_new, WidgetData.launch(c, "new", 4));
            v.setOnClickPendingIntent(R.id.widget_voice, WidgetData.launch(c, "voice", 5));
            v.setOnClickPendingIntent(R.id.widget_empty, WidgetData.launch(c, "new", 6));
            m.updateAppWidget(id, v);
        }
        m.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
    }
}
