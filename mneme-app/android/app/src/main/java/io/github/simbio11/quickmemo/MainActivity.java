package io.github.simbio11.quickmemo;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Mneme 전용 기능(위젯·공유·캘린더·받아쓰기)은 웹 화면이 뜨기 전에 등록한다
        registerPlugin(QuickMemoPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
