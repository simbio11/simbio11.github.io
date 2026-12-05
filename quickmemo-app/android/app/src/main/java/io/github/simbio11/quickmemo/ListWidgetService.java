package io.github.simbio11.quickmemo;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import org.json.JSONArray;
import org.json.JSONObject;

/** 메모 목록 위젯의 줄을 만든다 */
public class ListWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    static class Factory implements RemoteViewsFactory {

        private final Context c;
        private JSONArray items = new JSONArray();

        Factory(Context c) {
            this.c = c;
        }

        @Override
        public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            items = WidgetData.items(c);
        }

        @Override
        public void onDestroy() {}

        @Override
        public int getCount() {
            return items.length();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_row);
            JSONObject o = items.optJSONObject(position);
            if (o == null) return v;
            String title = o.optString("title", "").trim();
            if (title.isEmpty()) title = "(제목 없음)";
            v.setTextViewText(R.id.row_title, (o.optBoolean("pinned") ? "📌 " : "") + title);
            String when = WidgetData.when(o.optLong("at", 0));
            String preview = o.optString("preview", "").trim();
            String meta = when.isEmpty() ? preview : (preview.isEmpty() ? when : when + " · " + preview);
            v.setTextViewText(R.id.row_meta, meta);
            Intent fill = new Intent();
            fill.putExtra(QuickMemoPlugin.EXTRA_ACTION, "open");
            fill.putExtra(QuickMemoPlugin.EXTRA_ID, o.optString("id"));
            v.setOnClickFillInIntent(R.id.row_root, fill);
            return v;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}
