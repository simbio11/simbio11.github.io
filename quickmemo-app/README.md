# 퀵메모 안드로이드 앱

`../quickmemo` 웹앱을 그대로 안드로이드 앱으로 감싼 프로젝트예요 (Capacitor 8).

- 앱에서만 되는 것: 홈 화면 위젯 2종(빠른 입력, 메모 목록), 다른 앱에서 **공유 → 퀵메모**,
  휴대폰 캘린더 앱으로 일정 추가, 정한 시각 알림, 휴대폰 음성 인식 받아쓰기
- 직접 만든 안드로이드 코드: `android/app/src/main/java/io/github/simbio11/quickmemo/`
- 웹 쪽 연결: `../quickmemo/js/native.js` (웹에서는 아무것도 하지 않음)

## 빌드

`main`에 `quickmemo/` 나 `quickmemo-app/` 이 바뀌어 올라가면 GitHub Actions
(`.github/workflows/quickmemo-android.yml`)가 APK와 AAB를 만들어 릴리스에 올려요.

- 최신 APK: https://github.com/simbio11/simbio11.github.io/releases/latest/download/quickmemo.apk
- 받기 안내: https://simbio11.github.io/quickmemo-app/download/ (안드로이드는 바로 APK, 컴퓨터는 Windows·Mac 앱 안내)
- 컴퓨터 앱: `quickmemo-desktop/` 참고
- 시크릿이 없으면 서명 전 APK가 비공개 초안 릴리스로만 올라가요. 시크릿을 넣은 뒤 남은 초안은 지워도 돼요.

## 서명 키

- `signing/quickmemo-release.jks.enc` 는 서명 키를 AES-256으로 암호화한 파일이에요.
- 푸는 비밀번호는 저장소 **Settings → Secrets and variables → Actions** 의
  `QUICKMEMO_SIGNING_PASSWORD` 에 넣어 둬요. 키 별칭은 `quickmemo`.
- 같은 키로 서명해야 휴대폰에서 덮어 설치(업데이트)가 돼요. 비밀번호를 잃어버리면 다시 만들 수 없으니
  꼭 따로 보관하세요.

직접 빌드할 때: `npm ci && npx cap sync android && cd android && ./gradlew assembleRelease`
(서명하려면 `QM_KEYSTORE`, `QM_KEYSTORE_PASSWORD`, `QM_KEY_ALIAS`, `QM_KEY_PASSWORD` 환경 변수)
