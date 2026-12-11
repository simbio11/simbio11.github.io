# Mneme 컴퓨터 앱

웹 Mneme(`../mneme`)를 Electron으로 감싼 Windows·Mac 앱이에요. 예전 이름은 퀵메모였어요.

- 메모는 이 컴퓨터에 저장돼요 (앱 데이터 폴더).
  - 퀵메모 시절의 데이터 폴더(`퀵메모`)가 있으면 그 폴더를 그대로 써요.
  - 앱 안 주소(`app://quickmemo/`)와 앱 ID도 예전 그대로예요. 그래서 새 이름으로 덮어 설치해도 메모가 남아요.
- 창을 닫아도 알림 영역(Mac은 메뉴 막대)에서 계속 켜져 있어요.
  - 어디서든 **Ctrl + Alt + M** (Mac은 ⌃⌥M)으로 새 메모를 열어요.
  - 정한 시각에 알림을 보내요 (⏰ 알림 칩).
  - 트레이 메뉴에서 "컴퓨터 켤 때 같이 시작"을 고를 수 있어요.
- 링크·메일·전화는 컴퓨터 기본 앱으로 열고, 파일 저장은 저장 창으로 해요.
- 설정 → 저장 → [폴더 연결]로 폴더를 골라 두면 메모를 쓰거나 고칠 때마다 그 폴더에 .md로 자동 저장해요(옵시디언 볼트 폴더도 돼요). 폴더 경로는 이 컴퓨터의 `prefs.json`에만 두고, 고른 폴더 밖에는 쓰지 않아요(`folder.js`, 시험: `node --test test/folder.test.js`).
- 클립보드 단추(가져와서 AI로)로 붙여 넣은 글이나 링크를 요약·정리·번역해 메모로 저장하거나 복사해요. 링크면 웹 페이지 본문을 앱이 직접 받아 와요.
- 받아쓰기는 운영체제 받아쓰기(Windows: Win + H, Mac: Fn 두 번)나 설정의 녹음 방식(OpenAI·Gemini 키)을 써요.

## 받기

- 안내 페이지: https://simbio11.github.io/mneme-app/download/
- Windows 설치: https://github.com/simbio11/simbio11.github.io/releases/download/mneme-desktop/Mneme-Setup.exe
- Windows 설치 없이: https://github.com/simbio11/simbio11.github.io/releases/download/mneme-desktop/Mneme-Portable.exe
- Mac (Apple 칩): https://github.com/simbio11/simbio11.github.io/releases/download/mneme-desktop/Mneme-mac-arm64.dmg
- Mac (인텔): https://github.com/simbio11/simbio11.github.io/releases/download/mneme-desktop/Mneme-mac-x64.dmg

코드 서명을 하지 않았기 때문에 처음 열 때 한 번 허용해야 해요.
- Windows: "PC 보호" 창 → 추가 정보 → 실행
- Mac: 시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기

Mac에서 예전 `퀵메모.app`을 쓰던 경우, Mneme를 설치한 뒤 응용 프로그램 폴더의 `퀵메모.app`은 지워도 돼요. 메모는 같은 데이터 폴더에 있어요.

## 빌드

`main`에 `mneme/`나 `mneme-desktop/`이 바뀌어 올라가면 GitHub Actions(`.github/workflows/mneme-desktop.yml`)가 앱을 만들어요. 만든 파일은 릴리스 `mneme-desktop`에 같은 이름으로 덮어 올려요.

직접 만들 때:

```sh
npm ci
npm start            # 웹 화면을 복사하고 바로 실행
npm run dist:win     # Windows (설치 파일 + 휴대용)
npm run dist:mac     # Mac (dmg, Apple 칩·인텔)
```

아이콘: `build/icon.png`(Mac), `build/icon-win.png`(Windows), `assets/trayTemplate*.png`(Mac 메뉴 막대)
