package io.github.simbio11.quickmemo;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.CalendarContract;
import android.provider.DocumentsContract;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import androidx.activity.result.ActivityResult;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 웹 화면(js/native.js)이 부르는 Mneme 전용 기능.
 * - openUrl: 전화·문자·메일·지도·링크를 알맞은 앱으로 연다
 * - addCalendarEvent: 휴대폰 캘린더 앱의 '일정 추가' 화면을 채워서 연다
 * - setWidgetData: 홈 화면 위젯에 보여 줄 메모 목록을 저장하고 위젯을 새로 그린다
 * - takeAction / "action" 이벤트: 위젯 버튼이나 '공유'로 앱이 열렸을 때 할 일
 * - speechStart / speechStop / "speech" 이벤트: 휴대폰 음성 인식으로 받아쓰기 (멈추기 전까지 계속)
 * - saveFile: 파일로 저장 (어디에 둘지 휴대폰 '파일' 화면에서 고른다)
 * - pickFolder / folderInfo / folderWrite / folderRemove / folderClear: 고른 폴더에 메모를 .md로 자동 저장
 * - shareText: 다른 앱으로 보내기
 * - copyText / readClipboard: 클립보드에 복사 / 클립보드 글 읽기
 * - fetchUrl: 공유받은 웹 페이지를 받아 온다 (AI 요약·정리용, http·https만)
 * - '공유' 와 글자 선택 메뉴(PROCESS_TEXT)로 받은 글은 "share" 할 일로 넘긴다
 * - showKeyboard: 메모 칸에 키보드를 올린다
 * - "back" 이벤트 / exitApp: 뒤로 가기 버튼은 웹 화면이 먼저 처리하고(시트 닫기 등), 더 갈 곳이 없으면 앱을 뒤로 보낸다
 */
@CapacitorPlugin(name = "QuickMemo", permissions = { @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }) })
public class QuickMemoPlugin extends Plugin {

    static final String EXTRA_ACTION = "qm_action";
    static final String EXTRA_ID = "qm_id";
    private static final Set<String> SCHEMES = new HashSet<>(
        Arrays.asList("http", "https", "tel", "sms", "smsto", "mailto", "geo", "intent", "market", "nmap", "kakaomap")
    );

    private JSObject pendingAction;

    @Override
    public void load() {
        pendingAction = takeFrom(getActivity().getIntent());
        getActivity()
            .getOnBackPressedDispatcher()
            .addCallback(
                getActivity(),
                new OnBackPressedCallback(true) {
                    @Override
                    public void handleOnBackPressed() {
                        if (hasListeners("back")) notifyListeners("back", new JSObject());
                        else getActivity().moveTaskToBack(true);
                    }
                }
            );
    }

    @PluginMethod
    public void exitApp(PluginCall call) {
        getActivity().runOnUiThread(() -> getActivity().moveTaskToBack(true));
        call.resolve();
    }

    @PluginMethod
    public void copyText(PluginCall call) {
        String text = call.getString("text", "");
        getActivity().runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("Mneme", text));
                call.resolve();
            } catch (Exception e) {
                call.reject("복사하지 못했어요");
            }
        });
    }

    @PluginMethod
    public void readClipboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                String text = "";
                if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip() != null && cm.getPrimaryClip().getItemCount() > 0) {
                    CharSequence t = cm.getPrimaryClip().getItemAt(0).coerceToText(getContext());
                    if (t != null) text = t.toString();
                }
                JSObject r = new JSObject();
                r.put("text", text);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("클립보드를 읽지 못했어요");
            }
        });
    }

    // ---- 웹 페이지 받아 오기 (화면 밖 스레드에서). 앱 안에서는 브라우저의 CORS 제한이 없어 어느 사이트든 읽을 수 있다
    private static final int FETCH_MAX = 3 * 1024 * 1024;
    private static final Pattern META_CHARSET = Pattern.compile("<meta[^>]+charset\\s*=\\s*[\"']?([\\w-]+)", Pattern.CASE_INSENSITIVE);

    @PluginMethod
    public void fetchUrl(PluginCall call) {
        String start = call.getString("url", "");
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                URL url = new URL(start);
                int hops = 0;
                while (true) {
                    String proto = url.getProtocol();
                    if (!"http".equals(proto) && !"https".equals(proto)) throw new Exception("http·https 주소만 읽을 수 있어요");
                    InetAddress ip = InetAddress.getByName(url.getHost());
                    if (ip.isLoopbackAddress() || ip.isSiteLocalAddress() || ip.isLinkLocalAddress() || ip.isAnyLocalAddress()) {
                        throw new Exception("이 기기나 집 안 네트워크 주소는 읽지 않아요");
                    }
                    c = (HttpURLConnection) url.openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(15000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 (KHTML, like Gecko) Chrome Mobile Safari/537.36 Mneme");
                    c.setRequestProperty("Accept", "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5");
                    c.setRequestProperty("Accept-Language", "ko-KR,ko;q=0.9,en;q=0.7");
                    int code = c.getResponseCode();
                    if (code >= 300 && code < 400 && c.getHeaderField("Location") != null && hops < 5) {
                        url = new URL(url, c.getHeaderField("Location"));
                        c.disconnect();
                        hops++;
                        continue;
                    }
                    if (code >= 400) throw new Exception("페이지를 열지 못했어요 (" + code + ")");
                    break;
                }
                String ctype = c.getContentType() == null ? "" : c.getContentType();
                if (!ctype.isEmpty() && !ctype.startsWith("text/") && !ctype.contains("html") && !ctype.contains("xml")) {
                    throw new Exception("글로 된 페이지가 아니에요 (" + ctype + ")");
                }
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                try (InputStream in = c.getInputStream()) {
                    byte[] b = new byte[16384];
                    int n;
                    while ((n = in.read(b)) > 0 && buf.size() < FETCH_MAX) buf.write(b, 0, n);
                }
                byte[] bytes = buf.toByteArray();
                String cs = null;
                Matcher m = Pattern.compile("charset=([\\w-]+)", Pattern.CASE_INSENSITIVE).matcher(ctype);
                if (m.find()) cs = m.group(1);
                if (cs == null) {
                    String head = new String(bytes, 0, Math.min(bytes.length, 4096), StandardCharsets.ISO_8859_1);
                    Matcher mm = META_CHARSET.matcher(head);
                    if (mm.find()) cs = mm.group(1);
                }
                Charset charset = StandardCharsets.UTF_8;
                try { if (cs != null) charset = Charset.forName(cs); } catch (Exception ignore) { /* 모르는 이름이면 UTF-8 */ }
                JSObject r = new JSObject();
                r.put("url", url.toString());
                r.put("html", new String(bytes, charset));
                call.resolve(r);
            } catch (Exception e) {
                String msg = e.getMessage();
                call.reject(msg != null && !msg.isEmpty() && !msg.contains("://") ? msg : "페이지를 받아 오지 못했어요");
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void showKeyboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            WebView wv = getBridge().getWebView();
            wv.requestFocus();
            // 웹 화면에서 메모 칸에 포커스를 준 직후라 잠깐 기다렸다가 올린다
            wv.postDelayed(() -> {
                View target = getActivity().getCurrentFocus() != null ? getActivity().getCurrentFocus() : wv;
                WindowCompat.getInsetsController(getActivity().getWindow(), target).show(WindowInsetsCompat.Type.ime());
                InputMethodManager imm = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) imm.showSoftInput(target, InputMethodManager.SHOW_IMPLICIT);
            }, 120);
            call.resolve();
        });
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject a = takeFrom(intent);
        if (a != null) notifyListeners("action", a, true);
    }

    // 인텐트에서 할 일을 꺼내고, 다시 처리되지 않게 지운다
    private JSObject takeFrom(Intent intent) {
        if (intent == null) return null;
        JSObject a = null;
        String act = intent.getStringExtra(EXTRA_ACTION);
        if (act != null) {
            a = new JSObject();
            a.put("type", act);
            String id = intent.getStringExtra(EXTRA_ID);
            if (id != null) a.put("id", id);
        } else if (Intent.ACTION_PROCESS_TEXT.equals(intent.getAction())) {
            // 다른 앱에서 글자를 고른 뒤 메뉴의 [Mneme AI]
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
            if (text != null && !text.toString().trim().isEmpty()) {
                a = new JSObject();
                a.put("type", "share");
                a.put("text", text.toString().trim());
                a.put("from", "select");
            }
        } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String type = intent.getType();
            if (type != null && type.startsWith("text/")) {
                CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                String body = text == null ? "" : text.toString().trim();
                if (subject != null && !subject.trim().isEmpty() && !body.contains(subject.trim())) {
                    body = subject.trim() + (body.isEmpty() ? "" : "\n" + body);
                }
                if (!body.isEmpty()) {
                    a = new JSObject();
                    a.put("type", "share");
                    a.put("text", body);
                }
            }
        }
        if (a != null && intent == getActivity().getIntent()) {
            getActivity().setIntent(new Intent(getActivity(), MainActivity.class).setAction(Intent.ACTION_MAIN));
        }
        return a;
    }

    @PluginMethod
    public void takeAction(PluginCall call) {
        JSObject r = new JSObject();
        if (pendingAction != null) r.put("action", pendingAction);
        pendingAction = null;
        call.resolve(r);
    }

    // ============ 링크 열기
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("열 주소가 없어요");
            return;
        }
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!SCHEMES.contains(scheme)) {
            call.reject("열 수 없는 주소예요");
            return;
        }
        Intent intent;
        String fallback = null;
        try {
            switch (scheme) {
                case "tel":
                    intent = new Intent(Intent.ACTION_DIAL, uri);
                    break;
                case "sms":
                case "smsto":
                case "mailto":
                    intent = new Intent(Intent.ACTION_SENDTO, uri);
                    break;
                case "intent":
                    intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                    intent.addCategory(Intent.CATEGORY_BROWSABLE);
                    intent.setComponent(null);
                    intent.setSelector(null);
                    fallback = intent.getStringExtra("browser_fallback_url");
                    break;
                default:
                    intent = new Intent(Intent.ACTION_VIEW, uri);
            }
        } catch (Exception e) {
            call.reject("주소를 읽지 못했어요");
            return;
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            if (fallback != null) {
                try {
                    getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(fallback)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    call.resolve();
                    return;
                } catch (ActivityNotFoundException ignored) {}
            }
            call.reject("이 주소를 열 수 있는 앱이 없어요");
        }
    }

    // ============ 캘린더
    @PluginMethod
    public void addCalendarEvent(PluginCall call) {
        String title = call.getString("title", "");
        Long begin = number(call, "begin");
        Long end = number(call, "end");
        boolean allDay = Boolean.TRUE.equals(call.getBoolean("allDay", false));
        if (begin == null) {
            call.reject("날짜가 없어요");
            return;
        }
        if (end == null || end <= begin) end = begin + 3600_000L;
        if (allDay) {
            // 하루 종일 일정은 캘린더가 UTC 자정으로 읽는다
            begin = utcMidnight(begin);
            end = Math.max(utcMidnight(end), begin + 86_400_000L);
        }
        Intent intent = new Intent(Intent.ACTION_INSERT)
            .setData(CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, (long) begin)
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, (long) end)
            .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, allDay)
            .putExtra(CalendarContract.Events.TITLE, title)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        String desc = call.getString("description");
        if (desc != null && !desc.isEmpty()) intent.putExtra(CalendarContract.Events.DESCRIPTION, desc);
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("캘린더 앱이 없어요");
        }
    }

    private static Long number(PluginCall call, String key) {
        Object v = call.getData().opt(key);
        return v instanceof Number ? ((Number) v).longValue() : null;
    }

    private static long utcMidnight(long localMillis) {
        Calendar local = Calendar.getInstance();
        local.setTimeInMillis(localMillis);
        Calendar utc = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        utc.clear();
        utc.set(local.get(Calendar.YEAR), local.get(Calendar.MONTH), local.get(Calendar.DAY_OF_MONTH), 0, 0, 0);
        return utc.getTimeInMillis();
    }

    // ============ 위젯
    @PluginMethod
    public void setWidgetData(PluginCall call) {
        WidgetData.save(getContext(), call.getString("json", "[]"));
        WidgetData.refreshAll(getContext());
        call.resolve();
    }

    // ============ 파일로 저장 · 보내기 (앱 화면(WebView)은 내려받기와 공유를 못 한다)
    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name", "Mneme.txt");
        String mime = call.getString("mime", "text/plain");
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(call, i, "saveFileResult");
        } catch (ActivityNotFoundException e) {
            call.reject("파일을 저장할 앱이 없어요");
        }
    }

    @ActivityCallback
    private void saveFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject r = new JSObject();
            r.put("saved", false);
            call.resolve(r);
            return;
        }
        byte[] bytes = call.getString("text", "").getBytes(StandardCharsets.UTF_8);
        // "wt"(덮어쓰기)를 못 받는 저장소(구글 드라이브 등)가 있어서 "w"로 한 번 더
        if (write(data.getData(), "wt", bytes) || write(data.getData(), "w", bytes)) {
            JSObject r = new JSObject();
            r.put("saved", true);
            call.resolve(r);
        } else {
            call.reject("파일을 저장하지 못했어요");
        }
    }

    // ============ 고른 폴더에 자동 저장 (휴대폰 '파일' 화면에서 폴더를 한 번 고르면 권한을 계속 쥔다)
    private static final String FOLDER_PREFS = "mneme_folder";
    private static final String FOLDER_KEY = "tree";
    private final ExecutorService folderIo = Executors.newSingleThreadExecutor();

    private SharedPreferences folderPrefs() {
        return getContext().getSharedPreferences(FOLDER_PREFS, Context.MODE_PRIVATE);
    }

    private Uri folderTree() {
        String s = folderPrefs().getString(FOLDER_KEY, null);
        return s == null ? null : Uri.parse(s);
    }

    private boolean folderAllowed(Uri tree) {
        if (tree == null) return false;
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().equals(tree) && p.isWritePermission()) return true;
        }
        return false;
    }

    private String folderName(Uri tree) {
        try {
            Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            try (Cursor c = getContext().getContentResolver().query(doc, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
            }
        } catch (Exception e) {
            // 이름을 못 읽어도 저장은 된다
        }
        String last = tree.getLastPathSegment();
        return last == null ? "폴더" : last.replaceFirst("^.*[:/]", "");
    }

    private JSObject folderState(Uri tree) {
        if (tree == null) return null;
        JSObject r = new JSObject();
        r.put("name", folderName(tree));
        r.put("ok", folderAllowed(tree));
        return r;
    }

    // 폴더 안의 파일 이름 하나만: 경로 기호·숨김 파일·.md가 아닌 이름은 받지 않는다
    static String safeName(String name) {
        if (name == null || name.isEmpty() || name.length() > 200) return null;
        if (!name.matches("(?s)[^\\\\/:*?\"<>|\\x00-\\x1f]+")) return null;
        if (name.startsWith(".") || !name.toLowerCase(Locale.ROOT).endsWith(".md") || !name.trim().equals(name)) return null;
        return name;
    }

    private Uri findChild(Uri tree, String name) {
        ContentResolver cr = getContext().getContentResolver();
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String[] cols = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME };
        try (Cursor c = cr.query(kids, cols, null, null, null)) {
            if (c == null) return null;
            while (c.moveToNext()) {
                if (name.equals(c.getString(1))) return DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0));
            }
        }
        return null;
    }

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        try {
            startActivityForResult(call, i, "pickFolderResult");
        } catch (ActivityNotFoundException e) {
            call.reject("폴더를 고를 수 있는 앱이 없어요");
        }
    }

    @ActivityCallback
    private void pickFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri tree = data.getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException e) {
            call.reject("이 폴더에는 저장할 수 없어요. 다른 폴더를 골라 주세요");
            return;
        }
        Uri old = folderTree();
        if (old != null && !old.equals(tree)) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(old, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Exception e) {
                // 이미 풀림
            }
        }
        folderPrefs().edit().putString(FOLDER_KEY, tree.toString()).apply();
        JSObject r = new JSObject();
        r.put("folder", folderState(tree));
        call.resolve(r);
    }

    @PluginMethod
    public void folderInfo(PluginCall call) {
        JSObject r = new JSObject();
        r.put("folder", folderState(folderTree()));
        call.resolve(r);
    }

    @PluginMethod
    public void folderClear(PluginCall call) {
        Uri tree = folderTree();
        if (tree != null) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Exception e) {
                // 이미 풀림
            }
        }
        folderPrefs().edit().remove(FOLDER_KEY).apply();
        call.resolve();
    }

    @PluginMethod
    public void folderWrite(PluginCall call) {
        String name = safeName(call.getString("name"));
        String text = call.getString("text", "");
        if (name == null) {
            call.reject("파일 이름이 올바르지 않아요");
            return;
        }
        folderIo.execute(() -> {
            Uri tree = folderTree();
            if (!folderAllowed(tree)) {
                call.reject("연결한 폴더에 저장할 권한이 없어요. 설정에서 폴더를 다시 골라 주세요");
                return;
            }
            try {
                Uri doc = findChild(tree, name);
                if (doc == null) {
                    Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                    // text/markdown을 모르는 저장소가 이름 끝에 확장자를 또 붙이지 않게, 종류는 정하지 않는다
                    doc = DocumentsContract.createDocument(getContext().getContentResolver(), parent, "application/octet-stream", name);
                }
                byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
                if (doc != null && (write(doc, "wt", bytes) || write(doc, "w", bytes))) {
                    JSObject r = new JSObject();
                    r.put("ok", true);
                    call.resolve(r);
                } else {
                    call.reject("폴더에 저장하지 못했어요");
                }
            } catch (Exception e) {
                call.reject("폴더에 저장하지 못했어요");
            }
        });
    }

    @PluginMethod
    public void folderRemove(PluginCall call) {
        String name = safeName(call.getString("name"));
        if (name == null) {
            call.reject("파일 이름이 올바르지 않아요");
            return;
        }
        folderIo.execute(() -> {
            Uri tree = folderTree();
            try {
                Uri doc = folderAllowed(tree) ? findChild(tree, name) : null;
                if (doc != null) DocumentsContract.deleteDocument(getContext().getContentResolver(), doc);
            } catch (Exception e) {
                // 이미 없음
            }
            call.resolve();
        });
    }

    private boolean write(Uri uri, String mode, byte[] bytes) {
        try (OutputStream os = getContext().getContentResolver().openOutputStream(uri, mode)) {
            if (os == null) return false;
            os.write(bytes);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        String text = call.getString("text", "");
        String title = call.getString("title");
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        if (title != null && !title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
        try {
            getActivity().startActivity(Intent.createChooser(send, null));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("보낼 앱이 없어요");
        }
    }

    // ============ 받아쓰기
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private boolean speechActive = false; // 시작해서 'end'를 보내기 전까지
    private boolean speechWanted = false; // 사용자가 멈추기 전까지 계속 다시 켠다
    private String speechLang = "ko-KR";
    private int speechErrors = 0;
    private Runnable stopGuard;
    private final Runnable restart = () -> {
        if (!speechWanted) return;
        try {
            listenOnce();
        } catch (Exception e) {
            endSpeech("음성 인식이 멈췄어요.");
        }
    };

    @PluginMethod
    public void speechAvailable(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", SpeechRecognizer.isRecognitionAvailable(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void speechStart(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("마이크 권한을 허용해 주세요. 휴대폰 설정 → 앱 → Mneme → 권한");
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            call.reject("이 휴대폰에서 음성 인식을 쓸 수 없어요. Google 앱이 켜져 있는지 확인해 주세요.");
            return;
        }
        String lang = call.getString("language", "ko-KR");
        main.post(() -> {
            if (speechActive) endSpeech(null);
            speechLang = lang;
            speechActive = true;
            speechWanted = true;
            speechErrors = 0;
            try {
                listenOnce();
                call.resolve();
            } catch (Exception e) {
                endSpeech(null);
                call.reject("음성 인식을 시작하지 못했어요.");
            }
        });
    }

    @PluginMethod
    public void speechStop(PluginCall call) {
        main.post(() -> {
            stopSpeech();
            call.resolve();
        });
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        // 앱을 벗어나면 마이크를 쓸 수 없으니 멈춘다
        main.post(this::stopSpeech);
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        main.removeCallbacksAndMessages(null);
        destroyRecognizer();
    }

    private void listenOnce() {
        destroyRecognizer();
        recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
        recognizer.setRecognitionListener(new Listener(recognizer));
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, speechLang);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        recognizer.startListening(i);
    }

    private void stopSpeech() {
        if (!speechActive) return;
        speechWanted = false;
        main.removeCallbacks(restart);
        if (recognizer != null) {
            try {
                recognizer.stopListening(); // 마지막 말을 마저 받아 onResults로 온다
            } catch (Exception ignored) {}
        }
        if (stopGuard != null) main.removeCallbacks(stopGuard);
        stopGuard = () -> endSpeech(null);
        main.postDelayed(stopGuard, 2500);
    }

    private void endSpeech(String error) {
        if (!speechActive) return;
        speechActive = false;
        speechWanted = false;
        main.removeCallbacks(restart);
        if (stopGuard != null) {
            main.removeCallbacks(stopGuard);
            stopGuard = null;
        }
        destroyRecognizer();
        if (error != null) emit("error", error);
        emit("end", null);
    }

    private void destroyRecognizer() {
        if (recognizer == null) return;
        try {
            recognizer.cancel();
            recognizer.destroy();
        } catch (Exception ignored) {}
        recognizer = null;
    }

    private void emit(String type, String text) {
        JSObject d = new JSObject();
        d.put("type", type);
        if (text != null) d.put("text", text);
        notifyListeners("speech", d);
    }

    private static String first(Bundle b) {
        if (b == null) return null;
        ArrayList<String> list = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return list == null || list.isEmpty() ? null : list.get(0);
    }

    private static String errorText(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
            case SpeechRecognizer.ERROR_SERVER:
                return "음성 인식에 인터넷 연결이 필요해요.";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "마이크 권한을 허용해 주세요. 휴대폰 설정 → 앱 → Mneme → 권한";
            case SpeechRecognizer.ERROR_AUDIO:
                return "마이크를 쓸 수 없어요. 다른 앱이 마이크를 쓰고 있는지 확인해 주세요.";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "이 휴대폰 음성 인식에서 한국어를 쓸 수 없어요. Google 앱의 음성 설정을 확인해 주세요.";
            default:
                return "음성 인식이 멈췄어요. (코드 " + code + ")";
        }
    }

    private class Listener implements RecognitionListener {

        private final SpeechRecognizer owner;

        Listener(SpeechRecognizer owner) {
            this.owner = owner;
        }

        private boolean current() {
            return owner == recognizer && speechActive;
        }

        private void next() {
            if (speechWanted) main.postDelayed(restart, 60);
            else endSpeech(null);
        }

        @Override
        public void onPartialResults(Bundle partial) {
            if (!current()) return;
            String t = first(partial);
            if (t != null && !t.isEmpty()) emit("partial", t);
        }

        @Override
        public void onResults(Bundle results) {
            if (!current()) return;
            speechErrors = 0;
            String t = first(results);
            if (t != null && !t.trim().isEmpty()) emit("final", t);
            next();
        }

        @Override
        public void onError(int code) {
            if (!current()) return;
            if (!speechWanted) {
                endSpeech(null);
                return;
            }
            if (code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                next(); // 조용했을 뿐: 다시 듣는다
                return;
            }
            boolean retry =
                code == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ||
                code == SpeechRecognizer.ERROR_CLIENT ||
                code == SpeechRecognizer.ERROR_SERVER_DISCONNECTED ||
                code == SpeechRecognizer.ERROR_TOO_MANY_REQUESTS;
            if (retry && ++speechErrors <= 3) {
                main.postDelayed(restart, 400);
                return;
            }
            endSpeech(errorText(code));
        }

        @Override
        public void onReadyForSpeech(Bundle params) {}

        @Override
        public void onBeginningOfSpeech() {}

        @Override
        public void onRmsChanged(float rmsdB) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {}

        @Override
        public void onEvent(int eventType, Bundle params) {}
    }
}
