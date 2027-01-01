# apps/mobile — Expo 앱

학생·트레이너·운영자가 함께 쓰는 앱이다. Expo SDK 58(React Native 0.88), TypeScript, Expo Router(`app/` 폴더의 파일이 화면 주소). 화면·로그인은 실기기의 **Expo Go**로 본다. 푸시와 영상 줄이기처럼 Expo Go에 없는 네이티브 기능은 아래 "개발용 빌드"로 본다(#155). 스토어 빌드는 파일럿 배포 이슈에서 다룬다.

- 설정 값과 로그인 연결: `docs/tech-stack.md` 3.12
- 화면 목록: `docs/screens.md`, 디자인: `docs/design.md`

## 내 컴퓨터에서 실행하기 (Expo Go)

### 1. 준비

- Node 22 이상, pnpm 10(`corepack enable`이면 레포의 `packageManager` 버전을 쓴다)
- 휴대폰에 **Expo Go**(App Store·Google Play 최신). 앱 정보에서 SDK 58을 지원하는지 확인한다.

### 2. 설치

레포 루트에서:

```sh
pnpm install
```

### 3. `.env` 만들기

값은 사람이 직접 넣는다. `.env`는 커밋하지 않는다(`.gitignore`가 막는다).

```sh
cp apps/mobile/.env.example apps/mobile/.env
```

`apps/mobile/.env`를 열어 두 줄을 채운다.

| 이름                                   | 넣을 값                                                        | 어디서                                                                          |
| -------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_SUPABASE_URL`             | 테스트 프로젝트 URL. `https://<프로젝트 ref>.supabase.co` 모양 | Supabase 대시보드 → 테스트 프로젝트 → Project Settings → Data API의 Project URL |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key. `sb_publishable_`로 시작                      | Supabase 대시보드 → 테스트 프로젝트 → Project Settings → API Keys               |

- `EXPO_PUBLIC_`으로 시작하는 값은 앱 코드에 그대로 들어간다. **비밀 키(`sb_secret_…`, service role key)는 절대 넣지 않는다.**
- 운영 프로젝트가 아니라 테스트 프로젝트의 값을 넣는다.
- `EXPO_PUBLIC_DEV_EMAIL_LOGIN`은 비워 둔다. 두 사람 테스트를 할 때만 `true`로 둔다(아래 6단계, #124).
- `.env`를 고친 뒤에는 개발 서버를 껐다 켠다(`--clear`를 붙이면 캐시도 지운다).

### 4. Supabase 로그인 돌아오는 주소 (처음 한 번)

Supabase 대시보드 → 테스트 프로젝트 → Authentication → URL Configuration → Redirect URLs에 `exps://**`(Expo Go 터널용)와 `vocals://auth/callback`을 넣는다. `exps://**`는 테스트 프로젝트에만 넣는다(`docs/tech-stack.md` 3.12). 빠지면 카카오 로그인 뒤 브라우저에 머물고 앱으로 돌아오지 않는다.

- 예전에 넣은 `exp://**`는 남아 있어도 된다. 다만 같은 Wi-Fi(LAN)로 켰을 때의 `exp://192.168.x.x:8081/--/auth/callback` 주소는 이 항목이 있어도 Supabase가 거부하고 Site URL로 보낸다. 그래서 실기기 로그인은 5단계의 터널로 켠다.

### 5. 개발 서버 켜기

레포 루트에서:

```sh
# 실기기 Expo Go에서 로그인까지 볼 때(기본). 돌아오는 주소가 exps://…exp.direct/--/auth/callback이 된다
pnpm --filter @vocals/mobile start:tunnel --go

# 로그인 없이 화면만 볼 때, 컴퓨터와 휴대폰이 같은 Wi-Fi일 때
pnpm --filter @vocals/mobile start --go
```

- **Expo Go로 열 때는 끝에 `--go`를 붙인다**: `pnpm --filter @vocals/mobile start:tunnel --go`. 앱에 `expo-dev-client`가 있어서 `--go` 없이 켜면 개발용 빌드용 QR이 나온다(Expo Go로 찍으면 열리지 않음). 켠 뒤 터미널에서 `s`를 눌러도 Expo Go ↔ 개발용 빌드가 바뀐다.
- `start:tunnel`은 `expo start --tunnel ngrok`이다(팀장 결정 2026-12-08, #69). 터널 주소는 켤 때마다 바뀌지만 `exps://**`로 통과한다.
- `@expo/ngrok`은 `apps/mobile`의 devDependency라 `pnpm install`로 함께 설치된다. 따로 설치하지 않는다.
- `start`(LAN)로 켜면 카카오 로그인 뒤 앱으로 돌아오지 않는다(4단계).
- 터미널에 QR 코드가 나온다.
  - iPhone: 기본 카메라 앱으로 QR을 찍고 Expo Go로 연다.
  - Android: Expo Go 앱의 "Scan QR code"로 찍는다.
- 코드를 고치면 앱이 바로 바뀐다. 터미널에서 `r`은 새로 고침, `Ctrl+C`는 종료.

### 6. 테스트 전용 이메일 로그인 (두 사람 테스트, 선택)

카카오 계정 하나로 트레이너와 학생 두 사람을 테스트할 때만 쓴다(#124, `docs/screens.md` C-02, `docs/tech-stack.md` 3.12). 사용자에게 보이는 로그인 수단이 아니다.

- `apps/mobile/.env`에 `EXPO_PUBLIC_DEV_EMAIL_LOGIN=true`를 넣고 개발 서버를 `--clear`로 껐다 켠다. 개발 모드(Expo Go)에서 값이 앞뒤 공백을 지우고 정확히 `true`일 때만 C-02 약관 줄 아래에 "테스트 전용 로그인(개발 모드)" 상자(이메일·비밀번호 칸, [이메일로 로그인])가 보인다. `false`·`TRUE`·`1`·빈 값이면 보이지 않는다.
- 출시·미리보기 빌드는 개발 모드가 아니라서 값이 들어가도 보이지 않는다. `.env`는 커밋하지 않는다. `eas.json`을 만들 때 production 프로필 `env`에 이 이름을 넣지 않는다.
- 테스트 계정(더미 학생)은 PM이 테스트 프로젝트 대시보드에서 만든다. 만드는 순서는 `supabase/README.md` "두 사람 테스트"를 따른다.
- 이메일·비밀번호는 `.env`나 다른 설정 값에 넣지 않는다. 비밀번호는 대시보드와 앱 입력 칸에만 쓴다. 앱은 입력값을 로그·안내·기기 저장소에 남기지 않는다.
- 로그인에 실패하면 상자 안에 "이메일 로그인에 실패했어요. 이메일과 비밀번호를 확인해 주세요."가 나온다. 이메일·비밀번호, 대시보드의 Email 공급자가 켜져 있는지, 계정을 Auto Confirm으로 만들었는지 확인한다.

### 문제가 생기면

- "Project is incompatible with this version of Expo Go": 휴대폰의 Expo Go를 최신으로 업데이트한다(SDK 58).
- QR을 찍어도 연결되지 않음: `start:tunnel --go`로 다시 켠다. Expo Go로 찍었는데 열리지 않으면 `--go`가 빠졌는지 본다(5단계).
- "설정 값이 없어요" 화면: `apps/mobile/.env`의 두 값을 확인하고 서버를 `--clear`를 붙여 껐다 켠다.
- 카카오 로그인 뒤 브라우저에 머물고 앱으로 돌아오지 않음(Chrome은 "연결이 안전하지 않음"):
  - `start`(같은 Wi-Fi, LAN)로 켰다면: `exp://192.168.x.x…` 주소는 Supabase가 거부한다. `pnpm --filter @vocals/mobile start:tunnel --go`로 다시 켠다.
  - 터널로 켰다면: 4단계 Redirect URLs에 `exps://**`가 있는지 확인한다.
- 터널이 "Couldn't create a signed tunnel URL"로 실패: Expo 계정 권한이 없을 때 기본 `--tunnel`에서 난다. `start:tunnel`은 `--tunnel ngrok`을 붙여 이 경로를 쓰지 않는다. 직접 `expo start --tunnel`을 쳤다면 `start:tunnel`로 켠다.
- "@expo/ngrok를 찾지 못함"(전역으로 설치했는데도): Expo는 전역 설치를 찾지 못한다. 이 레포는 `apps/mobile` devDependency로 이미 두었으므로 레포 루트에서 `pnpm install`만 다시 한다. 전역 설치는 필요 없다.
- "Cannot find native module 'ExpoCrypto'" 같은 네이티브 모듈 오류: 오래된 번들 캐시 때문이다. `pnpm --filter @vocals/mobile start:tunnel --go --clear`로 켜고, 휴대폰의 Expo Go 앱 캐시를 지운 뒤(Android: 설정 → 앱 → Expo Go → 저장공간 → 캐시 삭제, iPhone: Expo Go 지우고 다시 설치) QR을 다시 찍는다.
- 로그인 뒤 빨간 안내 "로그인하지 못했어요": 인터넷 연결, `.env` 값(테스트 프로젝트 것인지), Supabase 대시보드의 카카오 공급자 설정을 확인한다.

## 개발용 빌드 (EAS, 실기기 푸시·영상 줄이기 확인)

푸시(#85·#149)와 영상 720p 줄이기(#150)는 Expo Go에 없는 네이티브 기능이라 개발용 빌드(development build)를 EAS 클라우드에서 만들어 휴대폰에 설치해 본다. 근거와 결정은 `docs/tech-stack.md` 3.9 "개발용 빌드"(#155).

- 번들 ID: iOS·Android 모두 `com.bbak.vocals`(`app.json`). 스토어에 올리면 바꿀 수 없으므로 바꾸지 않는다.
- `eas.json`은 이 폴더(`apps/mobile`)에 있고 `development` 프로필 하나만 둔다. EAS CLI 명령은 모두 `apps/mobile`에서 친다.
- JS는 내 컴퓨터의 개발 서버에서 받으므로 `EXPO_PUBLIC_` 값은 내 `apps/mobile/.env`에서 들어간다. EAS에 환경 변수를 따로 넣지 않는다.
- 아래는 Windows + Android 기준이다. iOS는 Apple 개발자 프로그램(유료) 가입 뒤에 한다.

### 1. EAS CLI 설치와 로그인 (처음 한 번)

```sh
npm install -g eas-cli
eas login
```

`eas login`은 Expo 계정(expo.dev)으로 로그인한다.

### 2. EAS 프로젝트 만들기 (처음 한 번)

이 설정이 들어간 main을 받아 레포 루트에서 `pnpm install`을 한 뒤:

```sh
cd apps/mobile
eas init
```

- `eas init`이 `app.json`에 `owner`와 `extra.eas.projectId`를 직접 쓴다. 이 두 값은 비밀이 아니다. 그 변경을 커밋하거나 팀장에게 두 값을 알린다.
- 같은 프로젝트 ID를 `apps/mobile/.env`의 `EXPO_PUBLIC_EAS_PROJECT_ID`에 넣는다(앱은 푸시 토큰을 받을 때 이 값만 읽는다). 값은 레포·이슈·채팅에 붙이지 않는다.

### 3. Android 푸시 준비: Firebase (처음 한 번)

1. Firebase 콘솔에서 프로젝트를 만들고 Android 앱(패키지 `com.bbak.vocals`)을 더한다. 받은 `google-services.json`을 `apps/mobile/`에 둔다. 이 파일은 공개 식별자만 들어 있어 커밋한다(커밋한 뒤 `app.json`에 `android.googleServicesFile`을 더한다. 파일 없이 값만 있으면 빌드가 실패한다).
2. 같은 콘솔의 프로젝트 설정 → 서비스 계정에서 FCM V1용 비공개 키(JSON)를 받는다. **이 키는 비밀값이다.** 레포 폴더 밖에 저장한다(`.gitignore`가 `*firebase-adminsdk*.json` 이름을 막지만 레포 안에 두지 않는다).
3. `apps/mobile`에서 키를 EAS에 올린다.

   ```sh
   eas credentials
   ```

   Android → `development` 프로필 → Google Service Account → FCM V1 → 받은 키 파일 선택. expo.dev 프로젝트 설정 → Credentials에서 올려도 된다. 올린 뒤에도 키 파일은 레포 밖에 둔다.

- Supabase 함수 쪽 `EXPO_ACCESS_TOKEN`과 함수 배포는 `docs/tech-stack.md` 3.6. 비밀값은 Firebase·EAS·Supabase 대시보드에만 둔다.

### 4. 빌드와 설치

`apps/mobile`에서:

```sh
eas build --profile development --platform android
```

- 첫 빌드에서 Android 서명 키를 물으면 "Generate a new Android Keystore"를 고른다. EAS가 만들어 보관한다.
- 빌드가 끝나면 나오는 링크·QR로 휴대폰에서 APK를 받아 설치한다(알 수 없는 앱 설치 허용). 앱 이름은 `vocals`다.
- 네이티브 설정(`app.json` 플러그인, 네이티브 모듈 추가)이 바뀌었을 때만 다시 빌드한다. JS만 바뀌었으면 다시 빌드하지 않는다.

### 5. 개발 서버에 연결하기

레포 루트에서:

```sh
pnpm --filter @vocals/mobile start:tunnel
```

- `--go` 없이 켜면 개발용 빌드용 QR이 나온다(Expo Go로 볼 때만 `--go`, 위 "내 컴퓨터에서 실행하기" 5단계). 켠 뒤 터미널에서 `s`로 바꿀 수도 있다.
- 설치한 `vocals` 앱을 열고 첫 화면에서 "Scan QR code"로 터미널의 QR을 찍거나 목록에서 개발 서버를 고른다.
- 카카오 로그인 뒤에는 `vocals://auth/callback`으로 돌아온다(테스트 프로젝트 Redirect URLs에 이미 있다, 위 "내 컴퓨터에서 실행하기" 4단계).

### 6. 확인 순서

1. 카카오 로그인 → 알림 권한 허용
2. 트레이너 계정으로 숙제 등록·피드백 등으로 알림을 만들어 휴대폰에 푸시가 오는지 본다.
3. 영상을 고르면 "영상 줄이는 중"이 보이고, 올라간 영상이 720p 이하인지 본다(`docs/tech-stack.md` 3.3).

## 웹으로 실행·배포 (Cloudflare Pages, #195)

같은 앱을 브라우저용으로 내보내(웹 export) Cloudflare Pages 무료 플랜에 `dist` 폴더만 직접 올린다(Direct Upload). 호스팅에서 빌드하지 않고 PM 컴퓨터에서 export한다. 결정과 근거는 이슈 #195, `docs/tech-stack.md` 3.13, `docs/decisions.md` 2026-12-28. 실제 배포(계정·도메인·대시보드 설정)는 PM이 한다.

### 내 컴퓨터에서 웹으로 보기

레포 루트에서:

```sh
pnpm --filter @vocals/mobile start --go --web
```

- 브라우저에서 `http://localhost:8081`이 열린다. 값은 `apps/mobile/.env`에서 들어간다(위 "내 컴퓨터에서 실행하기" 3단계).
- 로컬 웹에서 카카오 로그인까지 보려면 Redirect URLs에 `http://localhost:8081/auth/callback`이 있어야 한다. 이 주소는 테스트 프로젝트에만 넣는다(`supabase/README.md` "웹 앱 CORS (#192)").

### 환경 변수

export할 때 `apps/mobile/.env`의 값이 번들(JS)에 그대로 들어간다. 호스팅에서 빌드하지 않으므로 Cloudflare 대시보드에는 환경 변수를 넣지 않는다.

| 이름                                   | 넣을 값                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_SUPABASE_URL`             | 테스트 프로젝트 URL                                                                             |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 테스트 프로젝트 publishable key(`sb_publishable_…`)                                             |
| `EXPO_PUBLIC_SUPPORT_EMAIL`            | 문의처 이메일                                                                                   |
| `EXPO_PUBLIC_TERMS_URL`                | 이용약관 주소                                                                                   |
| `EXPO_PUBLIC_PRIVACY_URL`              | 개인정보 처리방침 주소                                                                          |
| `EXPO_PUBLIC_WEB_URL`                  | `https://<도메인>`(끝에 `/` 없이). T-05 트레이너 링크가 `https://<도메인>/t/<link_slug>`가 된다 |

- 웹 export에는 이 여섯 개만 넣는다.
- `.env`는 고치지 않고 그대로 둔다. 아래 export 명령이 `EXPO_PUBLIC_EAS_PROJECT_ID`를 비워서 export한다(웹은 푸시 토큰을 등록하지 않는다). 이미 정해진 환경 변수는 빈 값이어도 `.env` 값으로 덮이지 않는다.
- `EXPO_PUBLIC_DEV_EMAIL_LOGIN`은 `.env`에 있어도 웹 번들에 들어가지 않는다(`__DEV__`일 때만 읽고, export 번들은 `__DEV__`가 아니다).
- 값은 테스트 프로젝트 것을 넣는다. 운영 프로젝트에 연결한 웹은 승인 항목이라 PM 승인 없이 하지 않는다(#164 T3).
- 비밀값(`sb_secret_…`, service role key, Cloudflare API 토큰)은 `.env`·레포·이슈·채팅에 쓰지 않는다. `EXPO_PUBLIC_` 값은 누구나 볼 수 있는 JS에 들어간다.

### export와 배포 명령

main을 받은 뒤 `apps/mobile`에서:

```sh
cd apps/mobile
EXPO_PUBLIC_EAS_PROJECT_ID= pnpm exec expo export -p web  # EAS_PROJECT_ID는 비워서 export
npx wrangler pages deploy dist --branch=main
```

- `expo export -p web`이 `apps/mobile/dist/`를 만든다(`index.html`, `_expo/static/…`, `public/`에서 복사된 `_headers`). `dist/`는 커밋하지 않는다(`.gitignore`).
- 명령 앞의 `EXPO_PUBLIC_EAS_PROJECT_ID=`는 그 명령 한 번에만 값을 비워 둔다. 개발용 빌드로 돌아갈 때 `.env`를 다시 채울 일이 없다.
- wrangler는 레포 의존성에 넣지 않았다. `npx wrangler`가 그때그때 받아 실행한다(처음에 설치를 물으면 `y`). 처음 한 번 `npx wrangler login`으로 Cloudflare 계정에 로그인한다(브라우저가 열린다). API 토큰을 만들어 붙이지 않는다.
- 처음 배포할 때 새 Pages 프로젝트를 만들지 묻는다. 이름(예: `vocals`)을 넣고 production branch는 `main`으로 둔다. 끝나면 `https://<프로젝트>.pages.dev`에서 열린다.
- `--branch=main`: 이것을 빼면 wrangler는 지금 git 브랜치 이름으로 배포해서, production branch(`main`)가 아닌 브랜치에서는 미리보기 배포가 되어 도메인에 나가지 않는다. 그래서 늘 `--branch=main`으로 production에 올린다. 올리는 코드는 main을 받은 것이어야 한다.
- 캐시: `public/_headers`가 `/_expo/static/*`(이름에 해시가 붙은 번들)은 1년 캐시, `/`·`/index.html`은 매번 확인(`max-age=0`)으로 보낸다.
- 주소창에 직접 친 경로: `public/` 아래에 `404.html`을 두지 않는다. 없으면 Cloudflare가 없는 경로에 `index.html`을 주고 앱이 그 경로의 화면을 연다. `_redirects`는 두지 않는다.
- 이후 배포: JS·화면을 고칠 때마다 main을 받고 위 두 명령으로 다시 export → 배포한다. `index.html`을 매번 확인하므로 새로고침하면 새 번들이 열린다.
- 웹 export CI 단계는 CI 변경이라 승인 항목이다(#195에서는 제안만).

### PM 배포 순서 (처음 한 번)

돈 드는 것은 (유료) 표시. 비밀값은 레포·이슈·채팅에 쓰지 않는다.

1. **도메인 사기** (유료, 연 단위): 어느 등록 업체든 된다. Cloudflare Registrar에서 사면 DNS 연결이 가장 짧다.
2. **호스팅 연결** (무료): Cloudflare 계정을 만든다 → `apps/mobile/.env`(테스트 프로젝트 값, `EXPO_PUBLIC_WEB_URL=https://<도메인>` 포함)를 확인한다 → 위 두 명령으로 웹 export → `npx wrangler pages deploy dist --branch=main`(처음 한 번 프로젝트 만들기). 기본 주소 `https://<프로젝트>.pages.dev`에서 열리는지 본다.
3. **DNS**: Cloudflare 대시보드 → Pages 프로젝트 → Custom domains → 도메인 추가. 도메인을 Cloudflare DNS에 두면 레코드가 자동으로 생기고, 다른 곳이면 안내된 CNAME을 그 업체 DNS에 넣는다.
4. **HTTPS**: 인증서는 Cloudflare가 자동으로 만든다. `https://<도메인>`이 열릴 때까지 기다린다.
5. **Supabase Auth**(테스트 프로젝트): Authentication → URL Configuration → Redirect URLs에 `https://<도메인>/auth/callback`을 더한다(로컬 확인용 `http://localhost:8081/auth/callback`도 테스트 프로젝트에만). Site URL은 `https://<도메인>`. 기존 `vocals://auth/callback`·Expo Go 주소는 그대로 둔다.
6. **함수 비밀값**(테스트 프로젝트): Edge Functions → Secrets의 `CORS_ALLOWED_ORIGINS`에 `https://<도메인>`을 쉼표로 더한다(`*` 금지, 기존 `http://localhost:8081` 유지, #192 T2).
7. **함수 열두 개 다시 올리기**(#192): `supabase/README.md` "서버 함수 배포"의 "순서"대로 다시 올린다(이미 CORS가 들어간 코드로 올렸다면 건너뛴다).
8. **`EXPO_PUBLIC_WEB_URL`**: 2에서 넣지 않았다면 `https://<도메인>`을 넣고 다시 export → 배포한다(T-05 링크 주소, #193 T7).
9. **확인**: 아이폰 사파리(LTE·Wi-Fi)에서 `https://<도메인>` → 카카오 로그인 → 역할 홈, 트레이너 링크 `https://<도메인>/t/<link_slug>`와 `https://<도메인>/auth/callback` 직접 열기·새로고침(404가 아니라 앱 화면). 결과는 이슈 #195 확인 목록에 남긴다.
10. **카카오 디벨로퍼스**: 바꿀 것 없음(Redirect URI는 Supabase 콜백 그대로, `docs/tech-stack.md` 3.12). 웹 로그인이 KOE 오류로 실패하면 그때 플랫폼 → Web 사이트 도메인에 `https://<도메인>`을 등록한다.

운영 프로젝트(생기면)에 연결한 웹 배포는 승인 항목이라 이 순서에 없다(#164 T3). 이후 배포는 위 "이후 배포"처럼 main을 받고 위 두 명령(export → `npx wrangler pages deploy dist --branch=main`)만 다시 한다.

## 코드 구조

| 위치             | 내용                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `app/`           | 화면 주소. `index`(첫 화면 분기), `auth/callback`(로그인 뒤 돌아오는 주소), `tab-preview`     |
| `app/(student)/` | 학생 화면(#63). `home`(홈·찾기·레슨 탭), `trainer/[id]`(S-01), `homework/[id]`(S-14)          |
| `src/theme`      | 디자인 토큰(`docs/design.md` 2장 이름을 camelCase로)                                          |
| `src/components` | Button, StateView, TabBar, Icon, AppBar, StatusBadge, Skeleton, BottomSheet, Chips 등         |
| `src/auth`       | Supabase 클라이언트, 카카오 로그인, 암호화 세션 저장소, 로그인 상태(AuthProvider)             |
| `src/account`    | 로그인 뒤 갈 화면(AUTH-02): 내 `users` 행·수강 관계 수 → shared `landingScreen`               |
| `src/data`       | 학생 화면 조회(테이블·컬럼은 `docs/erd.md`). 쓰기는 없다                                      |
| `src/screens`    | C-02, 가입 이어서 하기, 역할 준비 중, S-04·S-05, S-20, S-01, S-13, S-14, 탭 미리보기          |
| `src/navigation` | 역할별 하단 탭(`docs/screens.md` 1장), 학생 틀(StudentShell: 탭 위 스택, 탭바는 탭 첫 화면만) |
| `src/lib`        | 표시 형식, 불러오기 상태(스켈레톤 300ms), "준비 중이에요" 안내                                |

- 첫 화면: 세션 확인 중에는 스플래시 → 로그인 안 됨이면 C-02 → 로그인됨이면 `users` 행 확인(스플래시 유지) → 행 없음 "가입 이어서 하기", 학생 `/home`(수강 관계 0개면 S-05), 트레이너·운영자·탈퇴 "준비 중" 자리 표시. `users` 조회 실패는 오류 + [다시 시도](#63 결정 1). 탭 미리보기는 개발 모드에서만.
- 이번 범위 밖 화면(결제·영상 재생·제출·피드백·채팅 등)으로 가는 버튼·줄은 "준비 중이에요" 안내(Alert)만 띄운다(이슈 #63). S-01·S-14는 탭 위 스택으로 열고 탭바가 없다(디자인 답 2026-11-30). 실기기에서 테스트 프로젝트 데이터로 보려면 `supabase/README.md` "테스트 프로젝트 더미 데이터".
- 세션: 암호화 키(32바이트)는 `expo-secure-store`, AES-256-GCM 암호문은 AsyncStorage(결정 6). 토큰 자동 갱신은 앱이 앞에 있을 때만.

## 테스트

앱 테스트는 jest(`jest-expo` 프리셋)와 React Native Testing Library로 돈다. 루트 `pnpm test`·`pnpm check`에 함께 들어간다. 테스트 범위는 `jest.config.js`가 정한다(하네스 파일, 바꾸면 `harness` 라벨).

```sh
pnpm --filter @vocals/mobile test                            # 앱 테스트 전체
pnpm --filter @vocals/mobile test -- tests/acceptance/56      # 경로·이름으로 거르기
pnpm --filter @vocals/mobile typecheck                       # 타입 검사
```

| 위치                                      | 누가 | 내용                                                                                            |
| ----------------------------------------- | ---- | ----------------------------------------------------------------------------------------------- |
| `tests/acceptance/<이슈번호>-*.test.tsx`  | QA   | 인수 테스트. 폴더 전체(테스트 대역·헬퍼 포함)가 보호 경로다(`Acceptance: qa`, acceptance-guard) |
| `tests/*.test.tsx`, `src/**/*.test.ts(x)` | 개발 | 단위·스모크 테스트                                                                              |

### 렌더하는 방법

실제 `app/` 라우트를 그대로 렌더하려면 `expo-router/testing-library`의 `renderRouter`를 쓴다. RNTL 14부터 렌더가 비동기라 `await`가 필요하다.

```tsx
import { renderRouter, screen } from "expo-router/testing-library";

it("첫 화면", async () => {
  await renderRouter("./app", { initialUrl: "/" }); // 경로는 apps/mobile 기준
  expect(await screen.findByText("vocals")).toBeOnTheScreen();
  expect(screen).toHavePathname("/");
});
```

- 화면 주소 확인은 `toHavePathname`·`toHaveSegments`, 이동은 `testRouter.push("/…")`. 딥링크로 돌아오는 경우는 `initialUrl`에 주소를 넣는다.
- 컴포넌트 하나만 볼 때는 `@testing-library/react-native`의 `render`(역시 `await`).
- 예: `tests/smoke.test.tsx`.

### 환경·외부 모듈

- jest는 `apps/mobile/.env`를 읽지 않는다. 설정 값은 테스트 안에서 `process.env.EXPO_PUBLIC_SUPABASE_URL = "…"`처럼 넣고 지운다(앱 코드는 실행할 때 읽는다).
- `__DEV__`는 jest에서 `true`다. 운영 번들 조건은 `globalThis.__DEV__ = false`로 바꿔 렌더한 뒤 되돌린다.
- 외부 연결은 테스트 안에서 라이브러리 경계를 `jest.mock`으로 대역을 둔다(제품 코드에는 mock이 없다). 앱이 쓰는 경계 라이브러리:
  - `@supabase/supabase-js`(`createClient`, `auth.*`)
  - `expo-web-browser`(`openAuthSessionAsync` 등), `expo-auth-session`(`makeRedirectUri`), `expo-linking`
  - `expo-secure-store`, `@react-native-async-storage/async-storage`(공식 대역: `@react-native-async-storage/async-storage/jest/async-storage-mock`. jest에는 네이티브 모듈이 없어 앱을 렌더하는 테스트는 이 대역이 필요하다)
- `expo-crypto`·`expo-font`·`expo-splash-screen` 같은 Expo 네이티브 모듈은 jest-expo가 `expo-modules-core`를 바꿔 끼워 대역을 준다. `jest.resetModules()`로 앱을 다시 읽을 때 `jest.requireActual("expo-modules-core")`를 다시 넣으면 이 대역이 빠져 "Cannot find native module 'ExpoCrypto'"가 난다.
