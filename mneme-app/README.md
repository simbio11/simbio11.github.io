# Mneme 안드로이드 앱

`../mneme` 웹앱을 그대로 안드로이드 앱으로 감싼 프로젝트예요 (Capacitor 8).
예전 이름은 퀵메모였어요. 이미 깔린 퀵메모 위에 덮어 설치되도록 앱 ID(`io.github.simbio11.quickmemo`)와
서명 키, 저장소 이름은 예전 것을 그대로 써요. 그래서 메모가 그대로 남아요.

- 앱에서만 되는 것:
  - 홈 화면 위젯 2종 (빠른 입력, 메모 목록)
  - 다른 앱에서 **공유 → Mneme (AI 정리·저장)**, 글자를 고른 뒤 메뉴의 **Mneme AI**
    - 받은 글·웹 페이지 링크를 요약·정리·번역 등으로 손봐 메모로 저장하거나 복사해요 (AI 키가 없으면 예전처럼 바로 새 메모).
    - 웹 페이지 본문은 앱이 직접 받아 와요(`fetchUrl`). 이 기기·집 안 네트워크 주소는 읽지 않아요.
  - 설정 → 저장 → [폴더 연결]로 고른 폴더에 메모를 .md로 자동 저장 (휴대폰 '파일' 화면에서 한 번 고르면 권한을 계속 쥐어요)
  - 휴대폰 캘린더 앱으로 일정 추가
  - 정한 시각에 알림
  - 휴대폰 음성 인식으로 받아쓰기
- 직접 만든 안드로이드 코드: `android/app/src/main/java/io/github/simbio11/quickmemo/`
- 웹 쪽 연결: `../mneme/js/native.js` (웹에서는 아무것도 하지 않음)

## 빌드

`main`에 `mneme/`나 `mneme-app/`이 바뀌어 올라가면 GitHub Actions(`.github/workflows/mneme-android.yml`)가 APK와 AAB를 만들어 릴리스에 올려요.

- 최신 APK: https://github.com/simbio11/simbio11.github.io/releases/latest/download/mneme.apk
- 받기 안내: https://simbio11.github.io/mneme-app/download/
  - 안드로이드에서 열면 바로 APK를 받아요.
  - 컴퓨터에서 열면 Windows·Mac 앱을 안내해요.
- 컴퓨터 앱: `mneme-desktop/` 참고
- 시크릿이 없으면 서명 전 APK가 비공개 초안 릴리스로만 올라가요. 시크릿을 넣은 뒤 남은 초안은 지워도 돼요.

## 서명 키

- `signing/quickmemo-release.jks.enc`는 서명 키를 AES-256으로 암호화한 파일이에요.
- 푸는 비밀번호는 저장소 **Settings → Secrets and variables → Actions**의 `QUICKMEMO_SIGNING_PASSWORD`에 넣어 둬요. 키 별칭은 `quickmemo`예요.
- 같은 키로 서명해야 휴대폰에서 덮어 설치(업데이트)가 돼요. 비밀번호를 잃어버리면 다시 만들 수 없으니 꼭 따로 보관하세요.

직접 빌드할 때: `npm ci && npx cap sync android && cd android && ./gradlew assembleRelease`
(서명하려면 `QM_KEYSTORE`, `QM_KEYSTORE_PASSWORD`, `QM_KEY_ALIAS`, `QM_KEY_PASSWORD` 환경 변수를 넣어요.)

## 아이콘

신화 시리즈(미다스 · Mneme · 헬리오스)와 같은 기준으로 만들었어요.
- 흰 바탕 판화풍 옆얼굴, 머리띠 한 가지 색 `#3A5F94` (HSL s 44% · l 40%: 미다스 금, 헬리오스 빨강과 같은 톤)
- 크기·위치는 얼굴로 맞춰요 (적응형 아이콘 108dp 판): 눈 가운데와 코끝의 중간점이 (73, 57)dp, 눈–코끝 12.4dp.
  지금 그림 범위는 x 25.0–78.2 · y 25.8–94.2dp (목 아래는 가면에서 잘려요).
- 바탕은 `#FFFFFF`, 테마 아이콘은 선 진하기를 불투명도로 써요.
- 웹·컴퓨터 아이콘은 72dp 칸(둥근네모)을 같은 비율로 키운 거예요.
- 앱 화면 색도 시리즈 공통 "양피지" 바탕(밝게 `#F4F0E6` · 어둡게 `#11100D`)에 강조색만 머리띠 파랑이에요.
