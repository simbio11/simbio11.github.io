# 퀵메모 컴퓨터 앱

웹 퀵메모(`../quickmemo`)를 Electron으로 감싼 Windows·Mac 앱이에요.

- 메모는 이 컴퓨터에 저장돼요 (앱 데이터 폴더).
- 창을 닫아도 알림 영역(Mac은 메뉴 막대)에서 계속 켜져 있어요.
  - 어디서든 **Ctrl + Alt + M** (Mac은 ⌃⌥M)으로 새 메모를 열어요.
  - 정한 시각에 알림을 보내요 (⏰ 알림 칩).
  - 트레이 메뉴에서 "컴퓨터 켤 때 같이 시작"을 고를 수 있어요.
- 링크·메일·전화는 컴퓨터 기본 앱으로 열고, 파일 저장은 저장 창으로 해요.
- 받아쓰기는 운영체제 받아쓰기(Windows: Win + H, Mac: Fn 두 번)나 설정의 녹음 방식(OpenAI·Gemini 키)을 써요.

## 받기

- 안내 페이지: https://simbio11.github.io/quickmemo-app/download/
- Windows 설치: https://github.com/simbio11/simbio11.github.io/releases/download/quickmemo-desktop/QuickMemo-Setup.exe
- Windows 설치 없이: https://github.com/simbio11/simbio11.github.io/releases/download/quickmemo-desktop/QuickMemo-Portable.exe
- Mac (Apple 칩): https://github.com/simbio11/simbio11.github.io/releases/download/quickmemo-desktop/QuickMemo-mac-arm64.dmg
- Mac (인텔): https://github.com/simbio11/simbio11.github.io/releases/download/quickmemo-desktop/QuickMemo-mac-x64.dmg

코드 서명을 하지 않았기 때문에 처음 열 때 한 번 허용해야 해요.
- Windows: "PC 보호" 창 → 추가 정보 → 실행
- Mac: 시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기

## 빌드

`main`에 `quickmemo/`나 `quickmemo-desktop/`이 바뀌어 올라가면 GitHub Actions(`.github/workflows/quickmemo-desktop.yml`)가 앱을 만들어요. 만든 파일은 릴리스 `quickmemo-desktop`에 같은 이름으로 덮어 올려요.

직접 만들 때:

```sh
npm ci
npm start            # 웹 화면을 복사하고 바로 실행
npm run dist:win     # Windows (설치 파일 + 휴대용)
npm run dist:mac     # Mac (dmg, Apple 칩·인텔)
```
