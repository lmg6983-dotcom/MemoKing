# 메모킹 안드로이드

<img src="../assets/icons/icon-256.png" alt="메모킹 아이콘" width="80">

PC 메모킹과 **같은 메모 폴더 형식**을 그대로 쓰는 휴대폰 앱입니다. 메모 1개 = `.md` 파일 1개, 머리말(색·상단 고정·연결·예약 알림), `attachments/`, `_memoking/`(휴지통·LLM 인덱스·링크 미리보기)까지 데스크탑과 똑같이 읽고 씁니다. 그래서 두 기기가 같은 폴더를 동기화해 쓰면 PC에서 쓴 메모를 휴대폰에서 이어 쓰고, 그 반대도 됩니다.

## 설치

1. [최신 APK](https://github.com/lmg6983-dotcom/MemoKing/releases/download/android/MemoKing-android.apk)를 휴대폰에서 받아 열어요.
2. 처음에는 "출처를 알 수 없는 앱 설치"를 허용해야 해요. 갤럭시는 먼저 설정 › 보안 및 개인정보 보호 › **보안 위험 자동 차단**을 잠깐 꺼야 설치돼요 ("자동으로 켜기"가 켜져 있으면 30분 뒤 다시 켜져요). 설치한 뒤에는 다시 켜 둬도 돼요.
3. 직접 빌드하려면 아래 [개발](#개발)을 보세요.

### 업데이트

앱을 켤 때(6시간에 한 번) 새 버전이 있는지 보고, 있으면 바뀐 점과 함께 설치 시트가 떠요. 받은 파일은 크기와 SHA-256으로 확인한 뒤 안드로이드 설치 화면으로 넘겨요. 설정 맨 위 **업데이트 확인**으로 직접 볼 수도 있어요. 버전마다 바뀐 점은 [README 이력 표](../README.md#-바뀐-점-버전별)에 있어요.

> APK는 저장소에 고정한 디버그 키로 서명돼서, 새로 빌드한 APK도 지우지 않고 업데이트로 설치돼요. Play 스토어에 올릴 때는 릴리스 서명 키를 따로 만드세요.

## 처음 실행: 메모 폴더 고르기

| 고르는 것 | 설명 |
|---|---|
| **Google Drive와 동기화** (추천) | PC 메모킹과 같은 Google Drive 폴더(`내 드라이브 › 메모킹 동기화`)를 앱이 직접 맞춥니다. 다른 앱 필요 없음 |
| **휴대폰 폴더 고르기** | 휴대폰 저장공간의 아무 폴더 (Syncthing 같은 다른 동기화 앱과 함께 쓸 때) |
| **이 휴대폰에만 보관하기** | 앱 안 저장공간. 바로 시작하고, 나중에 설정에서 바꿀 수 있어요 |

### PC와 같은 메모 쓰기: Google Drive 동기화

PC 메모킹과 휴대폰 메모킹이 각자 구글 로그인으로 같은 Drive 폴더(**메모킹 동기화**)와 직접 맞춥니다. 메모킹은 기본으로 **자기가 만든 폴더·파일만** 봐요(Google 권한 `drive.file`). Drive 전체 권한은 요청하지 않아요. 다른 앱에서 메모를 남기려면 메모킹 MCP 의 create_memo 로 남기게 하세요. PC 도 Google Drive for desktop 폴더가 아니라 메모킹의 **Google Drive 동기화**(설정)로 맞춰야 해요. 바꿀 때는 그 폴더의 메모를 문서\메모킹 으로 복사해 올립니다. PC·휴대폰 모두 **연결하기 → 계정 허용** 만 누르면 폴더(**메모킹 동기화**)는 저절로 찾거나 만들어요.

앱 주인(개발자)이 Google Cloud 에 앱을 처음 한 번 등록해야 합니다 (5분, 붙여 넣을 값 없음) → **[DRIVE-SETUP.md](DRIVE-SETUP.md)**

- 언제 맞추나: 앱을 열 때 · 메모를 고친 뒤 몇 초 · 화면을 보는 동안 1분마다 · 앱이 꺼져 있을 때 15분쯤마다(인터넷이 될 때) · 목록 위 ☁ 버튼으로 바로
- PC와 휴대폰에서 같은 메모를 함께 고치면 PC 쪽을 남기고 휴대폰 쪽은 `(휴대폰 충돌 …)` 사본으로 남깁니다 (글을 잃지 않음)
- 메모를 쓰는 중에 다른 기기에서 고친 내용이 들어오면, 지금 쓰는 글은 그 메모에 그대로 저장하고 들어온 내용은 `제목 (다른 기기 10월 5일 08:34)` 사본 메모로 따로 둡니다 (안내의 "그쪽 내용 보기"로 열기). 저장하려는 순간 파일이 몰래 바뀌어 있어도 같은 사본으로 먼저 남겨, 자동 저장이 들어온 내용을 덮어쓰지 않습니다
- 휴대폰에서 받아 둔 메모는 인터넷이 없어도 보고 고칠 수 있고, 연결되면 맞춥니다
- 열어 둔 메모가 PC에서 바뀌면 바로 불러오고, 쓰는 중이었다면 "바뀐 내용 보기 / 지금 내용 두기" 를 물어봅니다

## 기능

편집기 · 메모 파일 형식 · 검색 · 폴더 · 태그 · 일정 · 잠금 메모 · 비밀 폴더 · 휴지통 · 이전 버전은 PC와 같은 코드라 동작도 같아요. 기능별 자세한 동작은 [기능 자세히](../guides/FEATURES.md)에 있어요. 여기에는 휴대폰에서 다른 점만 적어요.

- **화면**: 아래 탭은 메모 · 일정 · 알림 보관함. 노란 + 를 누르면 음성 · 손 · 글 메모가 펼쳐져요. 처음 켜면 연습 공간에서 하는 사용법 둘러보기가 떠요 (설정에서 다시 보기).
- **손짓**: 카드를 오른쪽으로 밀면 휴지통(아래 알림의 되돌리기로 되살림), 꾹 누르면 메뉴, 누른 채 끌면 폴더로 옮기기. 메모 안에서는 줄 · 이미지 · 표 · 음성 카드를 꾹(0.35초) 눌러 들어 올려 옮기고, 목록 항목을 옆으로 밀면 하위 · 상위 항목이 돼요.
- **매직 줌**: 두 손가락으로 100%보다 크게는 페이지째 확대, 작게는 글자만 줄여 줄을 화면 폭에 다시 맞춰요 (50%~300%, 기억).
- **녹음 · 받아쓰기**: 화면을 끄거나 다른 앱을 써도 계속 녹음하고(알림에 시간 · 멈춤 · 끝내기), 휴대폰의 Google 음성 인식으로 받아써요 (안드로이드 13 이상, 그 아래는 녹음만). 다른 앱에서 소리 파일을 공유받아 받아쓸 수도 있어요.
- **다른 앱에서 공유**: 웹 페이지 · 글 · 사진 · 파일을 "메모킹에 메모하기"로 보내면 새 메모가 돼요 (PC의 매직 카피 대신). 마크다운 글은 서식대로, `.md` · `.txt` 파일은 글로 들어가요.
- **홈 화면**: 메모 하나를 띄우는 위젯(할 일을 바로 체크), 빠른 설정 타일과 앱 아이콘 길게 누르기에 새 메모 · 음성 메모.
- **예약 알림**: 앱이 꺼져 있어도 시스템 알람으로 제때 울리고, 재부팅 뒤에도 다시 걸어요. 누르면 그 메모가 열려요.
- **새 메모 · 고친 메모 알림**: Google Drive로 동기화할 때 다른 기기나 AI가 메모를 새로 쓰거나 내용을 고치면 제목과 첫 부분을 알려요. 여러 개면 하나로 묶고, 잠긴 메모의 내용은 보이지 않아요. 앱이 꺼져 있으면 약 15분마다 확인해요. 끄려면 휴대폰 설정 › 메모킹 › 알림 › `새 메모 · 고친 메모`.
- **알림 보관함**: 다른 앱 알림을 모아 둬요. 처음 한 번 안드로이드의 "알림 접근"을 허용해야 하고, 모은 알림은 이 휴대폰에만 남아요. 앱마다 모으지 않게 고를 수 있어요.
- **비밀 폴더를 지문 · 얼굴로**: 비밀번호로 한 번 연 뒤 켜 두면 다음부터 지문 창이 떠요 (안드로이드 11 이상, 휴대폰 보안 칩에 보관).
- **휴대폰 캘린더**: 삼성 캘린더 등 휴대폰 캘린더의 일정을 일정 탭에 함께 보여요.
- **넓은 화면**: 갤럭시 Z 폴드를 펼치거나 탭에서는 목록과 메모를 나란히 보여요.
- **보내기**: 메모 메뉴 › 보내기에서 글 · 이미지(PNG) · PDF.

## 구조

```
android/
  app/src/main/java/com/memoking/app/
    MainActivity.kt      WebView 하나에 화면을 띄움 · 뒤로 가기 · 화면 가장자리(키보드) · 공유받기 · 파일/폴더 고르기
    Bridge.kt            화면이 부르는 기능 (window.MemoKingNative), 데스크탑 preload.cjs + 메인 프로세스에 해당
    WebServer.kt         https://appassets.androidplatform.net/{app,m,vault}/… 를 앱 안 파일·메모 폴더로 이어 줌
    Storage.kt           메모 폴더 파일 읽기·쓰기: 고른 폴더(SAF) / 앱 안 폴더
    Vaults.kt            지금 쓰는 메모 폴더 기억
    VaultFileProvider.kt 앱 안 폴더의 첨부를 다른 앱이 열 수 있게
    Alarms.kt            예약 알림을 시스템 알람에 맡기기 · 알림 띄우기 · 재부팅 뒤 다시 걸기
    NotiService.kt       알림 보관함: 다른 앱 알림 모으기 (NotificationListenerService) · 앱 아이콘
    Http.kt              링크 미리보기·인터넷 이미지 받기
    AppUpdate.kt         앱 안 업데이트: 새 버전 확인 · APK 받기(SHA-256) · 설치 화면 넘기기 (PackageInstaller)
    RecorderService.kt   녹음 (포그라운드 서비스 · AudioRecord → AAC .m4a · 끝난 녹음 보관)
    Stt.kt               받아쓰기: 휴대폰 Google 음성 인식 · 소리 파일 받아쓰기
  app/src/main/java/android/print/PdfPrint.kt  인쇄 화면 없이 메모를 PDF 파일로
    drive/NativeAuth.kt  휴대폰 구글 계정으로 Drive 권한 (Google Play 서비스: 계정 고르기·허용)
    drive/GoogleAuth.kt  토큰 관리 · 예비 로그인 (휴대폰 브라우저 + 127.0.0.1 로 돌아오기, PKCE)
    drive/DriveApi.kt    Google Drive REST API v3
    drive/SyncEngine.kt  동기화 규칙 (지난번 모습과 비교해 올리기·내려받기·삭제·충돌 사본) (단위 테스트 있음)
    drive/MemoNews.kt    새 메모 · 고친 메모 알림: 본문이 바뀐 메모만 고르기 · 제목과 미리보기 (단위 테스트 있음)
    drive/DriveSync.kt   언제 맞출지, 앱이 꺼져 있을 때 시스템 작업
  app/src/test/          동기화 엔진 단위 테스트 (가짜 Drive)
  web/                   휴대폰 화면 (앱에 assets/www/m 으로 들어감)
    index.html           처음 설정 · 목록 · 메모 · 시트들
    js/app.js            시작, 화면 바꾸기, 설정·휴지통, 공유받기, 알림
    js/vault.js          desktop-rs/core/src/vault.rs 를 옮긴 것 (규칙 같음, 파일 읽기·쓰기만 앱에 맡김)
    js/list-view.js      목록 화면
    js/note-view.js      메모 화면 (app/js/note.js 의 휴대폰판) · 추천 태그 · 연결
    js/recorder.js       녹음 화면 (시간·받아쓴 글·멈춤·끝내기)
    js/share-image.js    메모를 이미지(PNG)로 (html-to-image)
    js/alarms.js         예약 알림 실행기 (desktop-rs/app/src/reminders.rs + 시스템 알람 맡기기)
    js/web-fetch.js      링크 미리보기 (desktop-rs/core/src/link_preview.rs 와 같은 저장 위치)
    js/drive.js          Google Drive 연결 화면 · 동기화 상태
    dev/                 PC 브라우저 미리보기 서버·자동 점검 (APK 에는 안 들어감)
```

공용 웹 코어 `app/`(편집기, 메모 파일 형식, 인덱서, 태그, 알림 계산, 예약 알림 패널 등)는 빌드할 때 `assets/www/app/` 으로 그대로 복사되어 데스크탑과 같은 코드가 돕니다.

## 개발

필요한 것: JDK 17, Android SDK (Android Studio 를 설치하면 함께 생김). Google Drive 로그인 설정을 APK 에 넣으려면 `android/local.properties` 에 `memoking.googleClientId=…` / `memoking.googleClientSecret=…`

| 명령 (저장소 맨 위에서) | 설명 |
|---|---|
| `cd android && ./gradlew assembleDebug` | APK 만들기 → `android/app/build/outputs/apk/debug/app-debug.apk` |
| `cd android && ./gradlew installDebug` | 연결한 휴대폰에 바로 설치 |
| `cd android && ./gradlew testDebugUnitTest` | 동기화 엔진 단위 테스트 |
| `npm run android:preview` | 휴대폰 화면을 PC 브라우저에서 미리보기 (`http://localhost:8790/m/index.html`, 크롬 개발자 도구의 휴대폰 보기로). 메모 폴더를 주려면 `npm run android:preview -- <폴더>` |
| `npm run android:smoke` | 미리보기 서버를 띄워 휴대폰 크기로 사용자처럼 조작하고, 메모 폴더에 쓰인 파일을 확인 (캡처는 `out/android/`, Playwright 필요) |

배포: `.github/workflows/android.yml` 이 **main** 에서 APK 를 만들면 이 저장소의 사전 배포 `android` 에 `MemoKing-android.apk` · `android-latest.json` 을 올려요. 새 버전으로 알려지려면 `app/build.gradle.kts` 의 **versionCode** 를 올려야 해요.

Android Studio 로 `android/` 폴더를 열어도 됩니다. 디버그 빌드는 `chrome://inspect` 로 화면(WebView)을 살펴볼 수 있어요.

## 데스크탑과 다른 점

PC에만 있는 기능: 스티커 창 · 끌어다 놓아 띄우기 · 메모 스택(탭) · 늘 위에 두기(왕관) · 바탕화면에 붙이기(테이프) · 매직 카피와 영역 캡처 · 내 PC 안의 AI (휴대폰은 0.47.0부터 없음). 휴대폰은 한 번에 한 메모를 화면 가득 보고(넓은 화면은 나란히), 매직 카피는 공유하기로 대신해요. 알림 보관함은 휴대폰에서는 안드로이드 알림을 모아요.
