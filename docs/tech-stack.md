# 보컬 레슨 플랫폼 기술 스택 — 1단계

- 상태: 초안 (모든 항목 확정)
- 기준 문서: `docs/prd.md`(PR #2), `docs/screens.md`(PR #3), `docs/erd.md`(PR #4). 괄호 안의 `HW-06` 같은 ID가 그 선택이 다루는 요구사항이다.
- 가격과 버전은 2026년 11월 기준으로 조사했다. 계약·도입 전에 각 서비스 페이지에서 다시 확인한다.
- 표기: **[결정 n]**은 이 문서 끝 "결정 필요" n번과 연결된 항목이다.

## 1. 고르는 기준

1. **적은 인원으로 빨리 만들 수 있을 것** — 직접 서버를 운영하기보다 관리형 서비스를 쓴다.
2. **React 경험을 그대로 쓸 수 있을 것** — 앱, 운영자 웹, 공용 코드가 모두 TypeScript·React로 이어지게 한다.
3. **한국 서비스에 맞을 것** — 카카오 로그인, 휴대폰 본인인증, 국내 PG 결제, 법에 맞는 정산.
4. **처음에는 싸고, 커질 때 비용을 예측할 수 있을 것**

## 2. 한눈에 보기 (확정)

| 영역 | 추천 | 대안 | 관련 요구사항 |
|---|---|---|---|
| 앱 | Expo (React Native) | Flutter | NFR-01 |
| 백엔드·DB·로그인 | Supabase (Postgres) | Firebase, 직접 구축 | AUTH, 전체 데이터 |
| 영상 | Mux | Cloudflare Stream | HW, TRN-07, NFR-03, NFR-04 |
| 결제·본인인증·정산 | 포트원(PortOne) V2 + 파트너 정산 | PG사 직접 연동(토스페이먼츠 등) | PAY, AUTH-03, STL |
| 채팅 | Supabase Realtime으로 직접 구현 | Sendbird | CHAT, DM |
| 푸시 알림 | Expo Notifications | FCM·APNs 직접 | NOTI |
| 딥링크 | Airbridge DeepLink Plan | Branch, AppsFlyer | NFR-05 |
| 운영자 웹 | Next.js | Supabase 대시보드 직접 사용 | ADM |
| 오류 추적 | Sentry | — | — |
| 빌드·배포·CI | EAS Build·Submit + GitHub Actions | — | — |

## 3. 영역별 비교

### 3.1 앱: Expo (React Native)

- **Expo**: React Native 위에서 빌드, 푸시, 카메라, 업데이트 같은 기능을 묶어 주는 도구다. npm 기준 최신은 Expo SDK 58(React Native 0.88)이고, React Native는 0.82부터 New Architecture만으로 돌아간다. 예전처럼 "성능 때문에 네이티브가 낫다"는 차이는 거의 없다.
- **Flutter**: 성능과 완성도는 비슷하지만 Dart를 새로 배워야 하고, 운영자 웹(React)과 코드를 나눠 쓸 수 없다.
- **추천: Expo**
  - React·TypeScript로 앱과 운영자 웹을 같이 만들 수 있고, 타입과 도메인 로직을 공용 패키지로 나눠 쓸 수 있다.
  - 이 앱에 필요한 카메라 촬영(HW-09), 푸시(NOTI), 딥링크(NFR-05)를 Expo 기본 기능으로 처리할 수 있다.
  - 주의: 원격 푸시 테스트는 Expo Go 앱으로 안 되고, 개발용 빌드(development build)가 필요하다.

### 3.2 백엔드·DB·로그인: Supabase

| | Supabase | Firebase | 직접 구축 (예: NestJS + Postgres) |
|---|---|---|---|
| DB | Postgres (관계형) | Firestore (문서형) | Postgres |
| 이 서비스와 맞는 정도 | 수강권·회차·출결·정산처럼 서로 얽힌 데이터에 맞음 | 관계가 많은 데이터는 다루기 불편 | 맞음 |
| 로그인 | 카카오, 구글, 애플 기본 지원 | 카카오는 직접 연동 | 직접 연동 |
| 권한 | DB 정책(RLS)으로 "내 학생 숙제만" 같은 규칙 | 보안 규칙 | 코드로 직접 |
| 실시간 | Realtime (채팅) | 기본 제공 | 직접 구축 |
| 서버 운영 | 없음 | 없음 | 직접 |

- **추천: Supabase**
  - `docs/erd.md`의 모델이 그대로 Postgres 테이블이 된다.
  - 숙제 영상 열람 권한(HW-12)처럼 "누가 무엇을 볼 수 있는지"를 DB 정책(RLS)으로 한 곳에서 강제할 수 있다.
  - 결제 확인, 본인인증 결과 저장, 월 정산 계산, 출결 미체크 알림처럼 서버에서 해야 하는 일은 Edge Functions와 예약 작업(pg_cron)으로 처리한다.
- **비용**: Pro 플랜 월 25달러부터 시작한다. 무료 플랜은 일주일 동안 접속이 없으면 멈추므로 실제 서비스에는 Pro가 필요하다.
- **주의**: Realtime 동시 접속 수는 플랜별 한도가 있다(Pro 500). 처음에는 충분하지만, 채팅 사용자가 크게 늘면 한도를 다시 본다.

#### 보관 기간 뒤 삭제 배치 (#172, 결정 대기 D1~D6)

데이터 쪽 규칙(대상, 지우는 행·남기는 행, 순서)은 `docs/erd.md` 2장 "보관 기간 뒤 삭제 배치"와 5장 "보관 기한"이 기준이다.

- 서버 함수 `purge-expired`: 예약 작업이 부르므로 Supabase 로그인 검사(JWT)를 끄고 배포하고 `Authorization: Bearer <CRON_SECRET>`으로 부른 쪽을 확인한다. 비밀값 `CRON_SECRET`(`scheduled-pushes`와 같은 값), `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`. 하나라도 없으면 `not_configured`를 돌려주고 아무것도 바꾸지 않는다. Auth 관리 API(soft delete)와 Storage는 함수 기본 환경의 서비스 롤로 부른다.
- 예약 작업: pg_cron이 매일 04:00(Asia/Seoul, cron은 UTC `0 19 * * *`) pg_net으로 부른다(결정 D5 추천 A). 함수 주소·`CRON_SECRET`은 Vault에 두고 `vault.decrypted_secrets`에서 읽는다(3.6 "예약 작업"과 같은 방식). 한 번에 처리하는 수에 상한을 두어 함수 실행 시간 제한 안에 끝내고, 남은 대상은 다음 날 처리한다.
- Mux: 재생 ID로 자산을 찾아(`GET /video/v1/playback-ids/{id}`) 자산을 지운다(`DELETE /video/v1/assets/{id}`). 404는 이미 지워진 것으로 본다.
- 로그·응답에는 단계별 건수와 실패 종류만 남긴다. 사용자·영상 id, 닉네임, 이메일, 파일 경로, 재생 ID, 토큰은 남기지 않는다.
- 테스트 안에서만 Mux·Storage·Auth 호출을 대역으로 바꾼다(앱·서버에 대역을 두지 않음).
- 설정은 테스트 프로젝트에만 한다. 순서(PM): ① `pg_cron`·`pg_net`이 켜져 있는지 확인(#149에서 켬) ② `purge-expired` 배포(JWT 검사 끔) ③ 함수 비밀값 확인(`CRON_SECRET`·Mux는 이미 있음) ④ SQL Editor에서 `supabase/test-project/purge-expired-on.sql`을 맨 앞 입력 두 줄(함수 주소·`CRON_SECRET` 값)을 붙여 실행 ⑤ 확인이 필요하면 지워도 되는 탈퇴 테스트 계정 하나에 `purge-expired-backdate.sql`(맨 앞 입력: 사용자 id)을 실행하고 다음 실행 뒤 `cron.job_run_details`·`net._http_response`와 그 계정의 `purged_at`을 본다. 끄기는 `purge-expired-off.sql`. 비밀값은 레포·이슈·채팅에 쓰지 않는다. backdate는 되돌릴 수 없는 삭제로 이어지므로 테스트 프로젝트에서만 쓴다.
- 운영 DB에는 운영 프로젝트를 만들 때 PM 승인 뒤에 같은 순서로 한다(backdate 제외).

### 3.3 영상: Mux

두 서비스 모두 이 앱에 필요한 기능을 갖췄다: 끊겨도 이어 올리기(NFR-03), 인코딩 자동 처리, 서명된 주소로만 재생(NFR-04, 영상 주소를 알아도 남은 못 보게).

| | Mux | Cloudflare Stream |
|---|---|---|
| 인코딩 | 무료 (기본 화질) | 무료 |
| 저장 | 분당 월 0.0024달러(720p) ~ 0.003달러(1080p), 저장 해상도는 올린 영상 해상도를 넘지 않음(올린 영상이 720p면 720p 단가), 오래 안 본 영상은 더 싸짐 | 1,000분당 월 5달러 (분당 0.005달러) |
| 재생 | 매달 10만 분 무료, 이후 분당 0.0008달러(720p 영상)부터 | 1,000분당 1달러 |

- 이 앱의 영상은 **많이 쌓이고 적게 본다**. 연습 영상은 그 학생과 트레이너만 몇 번 본다. 그래서 저장 단가가 낮고 재생이 매달 10만 분까지 무료인 Mux가 유리하다.
- 예시 계산 (가정: 트레이너 50명 × 학생 10명 × 매주 3분짜리 연습 영상 1개)
  - 1년 뒤 쌓인 영상: 약 78,000분
  - Mux(1080p): 저장 월 약 230달러, 재생은 무료 구간 안
  - Cloudflare Stream: 저장 월 약 390달러 + 재생
  - 올린 영상이 720p면 720p로 저장되어 Mux는 더 싸진다. 업로드 설정의 최대 해상도는 720p로 고를 수 없으므로(아래 업로드 설정), 720p로 맞추려면 앱에서 영상을 줄여 올려야 한다.
  - 앱에서 720p로 줄여 올린다(PM 결정 2026-12-21, #150). 아래 "앱에서 영상 줄이기".
  - 연습 영상은 수강권이 끝나고 1년 뒤 지운다(6장). 그래서 위 예시처럼 끝없이 쌓이지 않는다.
- **추천: Mux**. 비용이 예측하기 쉬운 쪽을 원하면 Cloudflare Stream도 충분하다.

#### Mux 연결 방식 (팀장 결정 2026-12-11, #76)

데이터 쪽 규칙(행을 만드는 때, 상태 변화, 재생 권한)은 `docs/erd.md` 5장 "업로드·재생"이 기준이다.

- 서버 함수(Edge Function) 셋. Mux 비밀값은 이 함수들만 읽고 앱에는 두지 않는다.

  | 함수 | 하는 일 | 쓰는 비밀값 |
  |---|---|---|
  | `create-video-upload` | 로그인한 사용자의 요청을 확인하고 `videos` 행(`uploading`)을 만든 뒤 Mux direct upload 주소를 돌려준다. 예시 영상은 트레이너(`approved`·`suspended`, 탈퇴 아님), 연습 영상은 그 숙제의 대상 학생(`active`)만 | `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET` |
  | `video-playback` | 볼 수 있는 `ready` 영상의 재생 주소와 서명 토큰을 돌려준다 | `MUX_SIGNING_KEY_ID`, `MUX_SIGNING_PRIVATE_KEY` |
  | `mux-webhook` | Mux 웹훅을 받아 서명을 확인하고 `videos` 상태를 바꾼다. 길이가 벗어난 자산은 지운다. Mux가 부르므로 Supabase 로그인 검사(JWT)를 끄고 배포한다 | `MUX_WEBHOOK_SECRET`, `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET` |

- 비밀값이 없으면 함수는 `not_configured` 오류를 돌려주고 행을 만들거나 바꾸지 않는다. 앱·서버에 대역(mock)을 두지 않는다. 테스트 안에서만 Mux 호출을 대역으로 바꾼다.
- 웹훅: 서명 헤더(`mux-signature`)를 `MUX_WEBHOOK_SECRET`으로 확인하고, 서명이 틀리거나 시각이 5분보다 오래되면 아무것도 바꾸지 않고 거절한다. 모르는 영상(`passthrough`)이나 다루지 않는 이벤트는 바꾸지 않고 성공으로 답한다(Mux가 다시 보내지 않게).
- 업로드 설정: 재생 정책은 `signed`만(public 재생 ID를 만들지 않음), `passthrough` = `videos.id`, 화질 `basic`, 최대 해상도(`max_resolution_tier`) `1080p`, `cors_origin` `"*"`. Mux는 최대 해상도로 `1080p`·`1440p`·`2160p`만 받으므로(720p는 400 `invalid_parameters`) 가장 낮은 허용 값을 쓴다. 실제 저장 해상도는 올린 영상 해상도를 넘지 않는다. `cors_origin`은 Mux 문서상 필수라 넣는다(앱은 브라우저가 아니다). (팀장 결정 2026-12-14, #129). 720p는 앱에서 줄여 올린다(PM 결정 2026-12-21, #150, 아래 "앱에서 영상 줄이기").
- 업로드 이어 올리기(NFR-03): 앱이 받은 업로드 주소로 파일을 나눠 보내고, 끊기면 앱이 켜져 있는 동안 마지막으로 받아들여진 곳부터 다시 보낸다. 앱을 다시 켜면 새 업로드로 처음부터 올린다.
- 재생(NFR-04): 토큰은 RS256 서명, 대상 `v`(영상), 유효 1시간. 재생 주소는 `https://stream.mux.com/<재생 ID>.m3u8?token=…`이고 앱은 `expo-video`로 HLS 스트리밍한다. 썸네일 토큰, Mux Data(시청 분석)와 Mux 플레이어 SDK는 쓰지 않는다(시청 정보를 Mux에 더 보내지 않음).
- 테스트 프로젝트에는 Mux Development 환경을 쓴다. 웹훅 주소(`…/functions/v1/mux-webhook`)와 `MUX_WEBHOOK_SECRET`은 함수를 배포한 뒤 PM이 넣는다.

#### 앱에서 영상 줄이기 (PM 결정 2026-12-21, 팀장 결정 2026-12-21, #150)

- 기준: 긴 변 1280, 짧은 변 720을 넘지 않게 비율을 지켜 줄인다(세로 영상은 720×1280). 이미 그 안이면 줄이지 않고 원본을 올린다. 5분 길이 판정은 고른 직후 원본으로 한다(지금 그대로).
- 개발용 빌드·출시 앱: iOS·Android 모두 `react-native-compressor`(Expo 설정 플러그인)로 H.264 영상을 만든다. 마이너 의존성 추가라 팀장 결정이다. 설치 때 Expo SDK 58·React Native 0.88(새 아키텍처) 호환을 확인한다(확인 필요). 소리(노래)는 줄이지 않거나 레슨 확인에 충분한 품질이어야 한다(확인 필요, 실기기에서 PM이 듣고 본다).
- `expo-image-picker`의 `videoExportPreset`(`H264_1280x720`)·`videoQuality`는 iOS 전용이고 `videoExportPreset`은 문서에 deprecated로 표시되어 있어 쓰지 않는다(Expo ImagePicker 문서 v59).
- Expo Go에는 이 네이티브 모듈이 없다. 모듈이 없는 환경과 줄이기가 실패한 경우에는 원본을 그대로 올린다(업로드를 막지 않음, Mux가 최대 1080p로 저장). 실제 줄이기는 개발용 빌드(3.9 "개발용 빌드", #155)로 실기기에서 확인한다.
- 줄인 임시 파일은 업로드가 끝나거나 실패하면 지운다.

### 3.4 결제·본인인증·정산: 포트원 V2 + 파트너 정산

이 영역은 법 규정이 선택을 좌우한다.

- **정산은 PG 라이선스가 있는 곳을 거쳐야 한다.** 전자금융거래법 제28조에 따라, 파트너에게 정산금을 지급하는 플랫폼은 PG 라이선스를 가진 제3자를 통해 지급해야 한다. 플랫폼 통장에서 트레이너 통장으로 직접 보내면 안 된다. `docs/idea.md`에서 정한 "PG 지급대행"이 이 때문에 필요하다.
- **PG사 지급대행만으로는 막히는 부분이 두 가지 있다.**
  - 간편결제(카카오페이, 네이버페이, 토스페이)는 지급대행을 제공하지 않는다. 간편결제로 받은 돈을 PG 지급대행 계좌로 옮기려면 플랫폼이 직접 돈을 움직여야 해서 규정에 걸린다. 1단계에서 간편결제를 넣기로 했으므로(PAY-01) 이 문제가 생긴다.
  - PG사 지급대행은 사업자등록이 없는 개인에게 지급하지 못하는 경우가 많다. 개인 보컬 트레이너 중에는 사업자등록이 없는 사람이 많다. 사업자등록이 없는 개인 트레이너도 받기로 했다(6장).
- **포트원**
  - 여러 PG와 간편결제를 한 번에 연동한다. React Native SDK가 있다.
  - 휴대폰 본인인증을 같은 방식으로 붙일 수 있다(앱에서 인증 → 서버가 포트원 API로 결과 확인). 본인인증 업체와 결제 PG사가 달라도 된다.
  - "파트너 정산" 서비스가 정산금 계산, 지급대행, 세금계산서 역발행, 개인 파트너의 원천징수(3.3%) 처리, 계좌·예금주 검증까지 해 준다. 간편결제 대금까지 모아서 적법하게 지급한다.
- **추천: 포트원 V2 결제 + 본인인증 + 파트너 정산**. 실제 결제 PG사(카드)와 본인인증 업체는 포트원 상담 때 수수료를 비교해 고른다.
- **`docs/erd.md`에 주는 영향**: `trainer_business_profiles.payout_seller_id`는 "포트원 파트너 ID"가 된다. 정산 계좌는 그대로 포트원에만 맡기고 우리는 ID와 "은행명·끝 4자리"만 저장한다. 트레이너의 사업자 유형 필드가 추가된다(6장).
- **주의**: 포트원 React Native SDK가 지금 쓰는 Expo SDK 버전에서 동작하는지 첫 구현 때 확인한다.

### 3.5 채팅: Supabase Realtime으로 직접 구현

| | Supabase Realtime 직접 구현 | Sendbird |
|---|---|---|
| 비용 | Supabase 요금에 포함 | 무료 개발 플랜은 MAU 100명, 유료는 월 수백 달러부터 |
| 금칙어 필터·신고·차단 | 직접 만든다 (ERD에 이미 `reports`, `blocks` 있음) | 기본 제공 |
| 데이터 위치 | 우리 DB (운영자 열람, 탈퇴 처리와 한곳에서) | Sendbird 서버 |

- **추천: 직접 구현**. 1단계 채팅은 텍스트와 사진만 보내는 단체방과 1:1 대화라 기능이 단순하다. 운영자 화면, 탈퇴 처리, 수강권 종료 시 자동 퇴장(CHAT-03)을 우리 DB와 한곳에서 다루는 게 쉽다.
- 금칙어 필터(CHAT-07, DM-05)는 메시지를 저장하기 전에 서버 함수에서 금칙어 목록으로 거른다. 후기와 후기 답글도 사용자 생성 콘텐츠라(NFR-02) 같은 서버 함수 방식으로 거른다. 신고가 많아지면 AI 판별을 붙이거나 Sendbird로 옮기는 것을 다시 검토한다.

### 3.6 푸시 알림: Expo Notifications

- Expo Notifications가 Android(FCM)와 iOS(APNs)를 하나의 토큰과 API로 묶어 준다. 서버(Supabase Edge Functions)에서 Expo 푸시 서비스로 보낸다. (NOTI-01, NOTI-02)
- 알림을 누르면 해당 화면으로 가도록 `notifications.payload`에 이동할 화면 정보를 넣는다.

#### Expo 푸시 연결 방식 (팀장 결정 2026-12-11, #85)

데이터 쪽 규칙(보낼 알림을 고르는 법, 받는 사람, 토큰 정리)은 `docs/erd.md` 8장 "푸시 보내기"·"기기 토큰 등록·해제"가 기준이다.

- 앱: `expo-notifications`(Expo SDK 58에 맞는 버전, `npx expo install`로 넣는다). 기기 토큰은 Expo 푸시 토큰(`getExpoPushTokenAsync`)이고 EAS 프로젝트 ID가 필요하다. 프로젝트 ID는 앱 설정 값 `EXPO_PUBLIC_EAS_PROJECT_ID`(공개 값)로 받고, 비어 있거나 토큰을 받을 수 없으면(Expo Go, 시뮬레이터) 등록하지 않고 조용히 넘어간다. Android 알림 채널은 기본 하나다. 앱 아이콘 숫자(배지)는 쓰지 않는다.
- 서버 함수와 비밀값. 비밀값은 서버 함수만 읽고 앱에는 두지 않는다.

  | 함수 | 하는 일 | 쓰는 비밀값 |
  |---|---|---|
  | `register-push-token` | 로그인한 사용자의 기기 토큰을 등록한다(같은 토큰이 다른 계정에 있으면 부른 사람으로 옮김) | 없음 |
  | `unregister-push-token` | 로그아웃 직전, 부른 사람의 그 토큰 줄을 지운다 | 없음 |
  | `send-pending-pushes` | 보내지 않은 최근 10분의 알림 행을 푸시로 보낸다. 숙제 등록·피드백을 쓴 앱이 부른다. 돌려주는 값에 다른 사람의 알림 정보를 담지 않는다 | `EXPO_ACCESS_TOKEN` |
  | `check-attendance`, `set-fixed-schedule` | 알림 행을 만든 뒤 같은 보내기 동작을 부른다 | `EXPO_ACCESS_TOKEN` |
  | 회차 시간 변경·회차 취소·보강 만들기(#178, 이름은 개발이 정함) | 회차를 바꾼 뒤 `schedule_changed` 알림 행을 만들고 같은 보내기 동작을 부른다(`docs/erd.md` 4장) | `EXPO_ACCESS_TOKEN` |
  | `send-message` | 메시지를 저장한 뒤 채팅 푸시를 보낸다 | `EXPO_ACCESS_TOKEN` |
  | `scheduled-pushes` | 예약 작업(pg_cron, 5분마다)이 부른다. 출결 미체크 알림 행(`attendance_unchecked`)을 만들고 보내지 않은 최근 10분의 알림을 보낸다(#149). Supabase 로그인 검사(JWT)를 끄고 배포하고, `Authorization: Bearer <CRON_SECRET>`으로 부른 쪽을 확인한다 | `CRON_SECRET`, `EXPO_ACCESS_TOKEN` |

- 보내기는 Expo 푸시 API(`https://exp.host/--/api/v2/push/send`)에 접근 토큰을 붙여 한 번에 100개까지 묶어 보낸다. EAS 프로젝트에서 "향상된 푸시 보안"(접근 토큰 필수)을 켠다.
- `EXPO_ACCESS_TOKEN`이 없으면 `send-pending-pushes`는 `not_configured`를 돌려주고 아무것도 바꾸지 않는다. 다른 함수는 원래 작업만 하고 푸시를 건너뛴다. 앱·서버에 대역(mock)을 두지 않고 테스트 안에서만 Expo 호출을 대역으로 바꾼다(Mux와 같은 방식).
- 원격 푸시는 Expo Go로 확인할 수 없다. 실제 기기 확인은 개발용 빌드(EAS Build)와 아래 PM 준비가 끝난 뒤 한다. 그 전에는 서버 함수 테스트(대역)와 앱의 C-06·이동 테스트로 확인한다.
- PM 준비: EAS 계정·프로젝트(프로젝트 ID, 접근 토큰), Apple 개발자 계정과 APNs 키(EAS에 올림), Firebase 프로젝트와 FCM 자격 증명(`google-services.json`, FCM V1 서비스 계정 키를 EAS에 올림). `EXPO_ACCESS_TOKEN`은 Supabase 함수 비밀값으로 PM이 넣는다. 번들 ID는 `com.bbak.vocals`(PM 결정 2026-12-21, #155). 순서와 어디에 무엇을 두는지는 3.9 "개발용 빌드".
- 예약 작업(PM 결정 2026-12-21, #149, `docs/prd.md` 결정 필요 8): pg_cron이 5분마다 pg_net으로 `scheduled-pushes`를 부른다. 함수 주소와 `CRON_SECRET`은 DB Vault(`vault.create_secret`)에 두고 예약 작업이 `vault.decrypted_secrets`에서 읽는다. 서비스 롤 키는 DB에 두지 않는다. 앱이 `send-pending-pushes`를 부르지 못해 빠진 푸시도 이 호출로 10분 창 안에 보내진다.
  - `CRON_SECRET`이 함수에 없으면 함수는 `not_configured`를 돌려주고 아무것도 바꾸지 않는다. `EXPO_ACCESS_TOKEN`만 없으면 알림 행은 만들고 푸시는 보내지 않는다(다른 함수와 같음).
  - 설정은 테스트 프로젝트에만 한다. 순서(PM): ① 대시보드 Database → Extensions에서 `pg_cron`·`pg_net` 켜기 ② `scheduled-pushes` 배포(JWT 검사 끔) ③ 함수 비밀값 `CRON_SECRET`(무작위 32바이트 이상) 넣기 ④ SQL Editor에서 `supabase/test-project/scheduled-pushes-on.sql`을 맨 앞에 입력 두 줄(함수 주소·`CRON_SECRET` 값)을 붙여 실행 ⑤ `cron.job_run_details`와 `net._http_response`로 확인. 끄기는 `scheduled-pushes-off.sql`. 비밀값은 레포·이슈·채팅에 쓰지 않는다.
  - 운영 DB에는 운영 프로젝트를 만들 때 PM 승인 뒤에 같은 순서로 한다.

### 3.7 딥링크: Airbridge DeepLink Plan

- 앱이 없는 학생이 트레이너 링크를 누르면 설치 후 그 트레이너 프로필로 바로 가야 한다(NFR-05). 이걸 "디퍼드 딥링크"라고 한다.
- 예전에 많이 쓰던 Firebase Dynamic Links는 2025년 8월 25일에 서비스가 끝났다. 지금은 Branch, AppsFlyer, Airbridge 같은 딥링크 서비스를 쓰거나, OS 기본 기능(Universal Links / App Links)으로 직접 만든다. OS 기본 기능만으로는 설치 후 이어지기가 안 된다.
- **Airbridge DeepLink Plan**: 월 사용자 1만 명까지 무료이고, 그 뒤로 1,000명당 월 3달러다. 디퍼드 딥링크, 우리 도메인 링크, QR 코드, 클릭·설치 통계를 준다. 국내 회사라 카카오톡 공유 환경을 잘 안다.
- **추천: Airbridge**. 도입 전에 Expo 환경 SDK 지원을 확인한다. 이로써 PRD 결정 필요 1(딥링크 방식)이 정해진다.
- **파일럿**(PM 결정 2026-12-09, #77): Airbridge 없이 앱 scheme 링크(`vocals://…`)와 링크 붙여 넣기(S-05)로 합류한다. 앱은 TestFlight·Play 비공개 테스트로 먼저 설치한다. Airbridge는 정식 출시 전에 붙인다.
  - 링크 형식(팀장 결정 2026-12-11, #81): `vocals://t/<link_slug>`. Expo Go 확인은 `exps://<터널 주소>/--/t/<link_slug>`. 공유는 기기 공유 시트(OS 공유)만 쓰고 카카오 SDK는 붙이지 않는다. 링크를 받은 학생은 S-05에 붙여 넣는 것을 기본으로 안내한다(`docs/screens.md` C-01·S-05·T-05).

### 3.8 운영자 웹: Next.js

- 운영자 기능은 앱 안(운영자 계정)과 별도 웹 양쪽에 있다(ADM-06).
- 웹은 Next.js(React)로 만들고 Supabase에 바로 연결한다. 앱과 같은 공용 타입·로직 패키지를 쓴다. 운영자만 쓰는 화면이라 디자인보다 표·검색·필터 위주로 만든다.

### 3.9 오류 추적·빌드·CI

- **Sentry**: 앱과 운영자 웹의 오류·크래시를 모은다.
- **EAS Build·Submit**: 앱 빌드와 스토어 제출. **EAS Update**로 심사 없이 JS 코드만 고쳐 배포할 수 있다(긴급 수정용).
#### 개발용 빌드 (PM 결정 2026-12-21, 팀장 결정 2026-12-21, #155)

푸시(#85·#149)와 영상 줄이기(#150)는 Expo Go로 확인할 수 없어 개발용 빌드(development build)를 EAS 클라우드에서 만든다. 스토어 제출·미리보기(preview)·출시(production) 빌드와 EAS Update는 이 범위가 아니다(아래 "파일럿 배포 빌드", #164).

- **번들 ID**: iOS `ios.bundleIdentifier`와 Android `android.package` 모두 `com.bbak.vocals`. 스토어에 한 번 올리면 바꿀 수 없으므로 다른 값으로 바꾸지 않는다.
- **`apps/mobile/app.json`**
  - `ios.bundleIdentifier`, `android.package`: 위 값.
  - `android.googleServicesFile`: `./google-services.json`(아래 FCM). 파일이 레포에 들어온 뒤에 더한다. 파일 없이 이 값만 있으면 빌드가 실패한다.
  - `owner`, `extra.eas.projectId`: PM이 `apps/mobile`에서 `eas init`을 하면 EAS CLI가 app.json에 직접 쓴다. 개발이 미리 가짜 값을 넣지 않는다. 두 값은 비밀이 아니므로 그 변경을 그대로 커밋한다(PM이 커밋하거나 값을 팀장에게 알려 개발이 커밋).
  - `updates`·`runtimeVersion`은 두지 않는다. EAS Update(`expo-updates`)를 쓸 때 필요한 값이고 개발용 빌드에는 필요 없다.
- **`EXPO_PUBLIC_EAS_PROJECT_ID`와의 관계**: 앱은 푸시 토큰을 받을 때 이 값만 읽는다(3.6, 코드 변경 없음). `extra.eas.projectId`는 EAS CLI가 빌드할 프로젝트를 찾는 값이다. 둘은 같은 프로젝트 ID이므로 PM이 `apps/mobile/.env`에 같은 값을 넣는다. 개발용 빌드는 JS를 PM 컴퓨터의 개발 서버(Metro)에서 받으므로 `EXPO_PUBLIC_` 값은 PM의 로컬 `.env`에서 들어간다. EAS 클라우드에 환경 변수를 따로 넣지 않는다(미리보기·출시 빌드를 만들 때 다시 정한다).
- **`apps/mobile/eas.json`**: Expo 모노레포 안내대로 앱 폴더에 두고, EAS CLI는 `apps/mobile`에서 실행한다.
  - `build.development`: `developmentClient: true`, `distribution: "internal"`. Android는 디버그 APK로 나온다(`developmentClient`가 `buildType`보다 앞선다). iOS는 `distribution: internal`이면 실기기용(Apple 개발자 계정 필요)이다.
  - `node`는 `22`대, `pnpm`은 루트 `package.json`의 `packageManager`와 같은 `10.34.9`로 적는다. EAS가 루트 `pnpm-lock.yaml`로 워크스페이스 전체를 설치하는지는 첫 빌드 로그로 확인한다(확인 필요).
  - `env`는 두지 않는다(3.12 테스트 전용 이메일 로그인). `cli.appVersionSource`는 `remote`.
  - `preview`·`production` 프로필은 만들지 않는다.
- **의존성**: `expo-dev-client`를 `npx expo install`로 SDK 58에 맞는 버전으로 더한다(마이너 의존성 추가, 팀장 결정). pnpm은 지금처럼 격리 설치(isolated)를 쓴다(SDK 54부터 지원). 네이티브 모듈(`react-native-compressor` 등) 때문에 빌드가 실패해 `nodeLinker: hoisted`가 필요하면 레포 전체 설치 방식이 바뀌므로 개발이 `[질문]`으로 올린다.
- **Android 푸시(FCM)**
  - `google-services.json`: Firebase 프로젝트에 Android 앱(패키지 `com.bbak.vocals`)을 만들고 받은 파일. Expo 문서상 공개 식별자만 들어 있어 커밋해도 된다. `apps/mobile/google-services.json`에 커밋한다.
  - FCM V1 서비스 계정 키(JSON): **비밀값**. PM이 `eas credentials`(Android → 프로필 선택 → Google Service Account → FCM V1, 키는 패키지 `com.bbak.vocals`에 붙는다) 또는 expo.dev 프로젝트 설정 → Credentials에 올린다. 레포·이슈·채팅에 두지 않는다. 실수로 커밋하지 않게 `.gitignore`에 `*firebase-adminsdk*.json`을 더한다.
  - Android 서명 키(keystore)는 EAS가 만들어 보관한다(첫 빌드 때 "Generate a new Android Keystore" 선택).
- **iOS**: 실기기 개발용 빌드와 APNs 키에는 Apple 개발자 프로그램 가입(유료)이 필요하다. EAS가 인증서·프로비저닝·APNs 키를 만들어 보관한다. 기기 등록은 `eas device:create`. 이 이슈에서는 설정 값(`ios.bundleIdentifier`)만 두고, iOS 빌드는 PM이 Apple 계정을 준비한 뒤 한다.
- **로그인 돌아오는 주소**: 개발용 빌드는 Expo Go가 아니므로 `vocals://auth/callback`(3.12 표, 이미 테스트 프로젝트에 있음)으로 돌아온다.
- **개발 서버 연결**: 설치한 개발용 빌드 앱이 PM 컴퓨터의 개발 서버에 붙는다. `expo-dev-client`가 있으면 `expo start`가 개발용 빌드용으로 켜진다. Windows 방화벽·다른 Wi-Fi 문제를 피하려고 지금처럼 `pnpm --filter @vocals/mobile start:tunnel`을 기본으로 쓴다. 앱 첫 화면에서 터미널의 QR을 찍거나 주소를 고른다.
- **CI**: GitHub Actions(`.github/workflows/`)는 바꾸지 않는다. 빌드는 PM이 EAS CLI로 직접 돌린다. 그래서 CLAUDE.md 승인 항목(CI 설정 변경)이 아니다.
- **PM 순서(Windows + Android)**
  1. `npm install -g eas-cli` → `eas login`(Expo 계정)
  2. 이 이슈의 코드 PR을 받은 main에서 `pnpm install` → `apps/mobile`에서 `eas init`(app.json에 `owner`·`extra.eas.projectId`가 써짐) → 그 변경을 커밋하거나 팀장에게 두 값을 알림
  3. `apps/mobile/.env`의 `EXPO_PUBLIC_EAS_PROJECT_ID`에 같은 프로젝트 ID를 넣는다
  4. Firebase 콘솔에서 프로젝트를 만들고 Android 앱(`com.bbak.vocals`)을 더해 `google-services.json`을 받아 `apps/mobile/`에 둔다(커밋 방법은 #155 결정). 같은 콘솔의 서비스 계정에서 FCM V1용 비공개 키(JSON)를 받는다
  5. `eas credentials`로 FCM V1 키를 올린다. 올린 뒤 키 파일은 레포 밖에 보관한다
  6. `apps/mobile`에서 `eas build --profile development --platform android` → 끝나면 나오는 링크·QR로 휴대폰에 APK를 설치한다(알 수 없는 앱 설치 허용)
  7. 레포 루트에서 `pnpm --filter @vocals/mobile start:tunnel` → 설치한 앱에서 QR을 찍어 연결
  8. 확인: 카카오 로그인 → 알림 권한 허용 → 트레이너 계정으로 숙제 등록·피드백 등으로 알림을 만들어 푸시가 오는지(Supabase `EXPO_ACCESS_TOKEN`·함수 배포는 3.6) → 영상을 골라 "영상 줄이는 중"이 보이고 올라간 영상이 720p 이하인지(3.3)
  - 비밀값(FCM 키, `EXPO_ACCESS_TOKEN`, Apple 키)은 Firebase·EAS·Supabase 대시보드에만 둔다.


#### 파일럿 배포 빌드 (PM 결정 2026-12-22, #164)

파일럿 사용자에게 줄 앱이다. iOS는 TestFlight 외부 테스트 공개 링크, Android는 EAS 내부 배포 APK 링크다(#164 P1, PM 미답이라 추천대로 진행, 2026-12-09의 Play 비공개 테스트를 바꿈, 되돌릴 수 있음). 앱 아이콘·스플래시는 파일럿 동안 Expo 기본 아이콘이고 출시 전에 바꾼다(#164 P2, 같은 방식). EAS Update·버전·운영 프로젝트는 팀장 결정(2026-12-22, #164 T1~T3). `docs/decisions.md` 2026-12-22.

- **`apps/mobile/eas.json` 프로필**

  | 프로필 | 쓰임 | 배포 | EAS 환경 | 비고 |
  |---|---|---|---|---|
  | `development` | 개발용 빌드(#155) | internal | 없음(PM `.env`) | 그대로 |
  | `preview` | PM이 파일럿 전에 직접 확인 | internal, Android APK. iOS는 등록한 기기만(ad hoc) | `preview` → 테스트 프로젝트 값 | |
  | `production` | 파일럿 사용자 배포 | iOS 스토어 배포 → `eas submit` → TestFlight. Android는 internal APK(#164 P1) | `production` → 운영 프로젝트 값 | `autoIncrement: true` |

  - `node`·`pnpm`은 세 프로필이 같다. 어느 프로필에도 `env`를 두지 않는다.
- **EAS 환경 변수**: 클라우드 빌드에는 PM의 `.env`가 올라가지 않으므로(`.gitignore`), `EXPO_PUBLIC_` 값은 expo.dev 프로젝트 → Environment variables에 환경(`preview`·`production`)별로 넣는다. 넣는 이름은 `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_SUPPORT_EMAIL`, `EXPO_PUBLIC_EAS_PROJECT_ID`, `EXPO_PUBLIC_WEB_URL`(모두 공개 값, 3.12). `EXPO_PUBLIC_DEV_EMAIL_LOGIN`은 넣지 않는다. 비밀값(service role key 등)은 `EXPO_PUBLIC_` 이름으로 어디에도 두지 않는다.
- **`apps/mobile/app.json`**
  - `version`: `0.1.0`(팀장 결정 #164 T2). 빌드 번호는 EAS 원격(`appVersionSource: remote`)이 올린다.
  - `ios.config.usesNonExemptEncryption: false`: HTTPS 말고 암호화를 쓰지 않으므로 수출 규정 문서 없이 제출한다.
  - `expo-image-picker` 권한 문구: S-15·T-15 [새로 촬영](HW-09)이 카메라를 열고 노래 영상은 소리가 필요하므로 사진·카메라·마이크 문구를 모두 둔다(#164). iOS는 문구 없이 카메라·마이크를 쓰면 앱이 종료된다.
  - `ios.usesAppleSignIn: true`(#163, 3.12 "애플 로그인").
- **EAS Update** (팀장 결정 2026-12-22, #164 T1: 쓴다): `expo-updates`, `runtimeVersion: { policy: "fingerprint" }`, `updates.url`, 프로필 `channel`(`preview`·`production`). JS만 고친 것은 `eas update --channel production`으로 보내고, 네이티브가 바뀌면 새 빌드를 낸다. 업데이트 번들도 개발 모드가 아니므로(`__DEV__ = false`) 테스트 전용 이메일 로그인은 보이지 않는다.
- **연결할 Supabase 프로젝트**: `production`은 운영 프로젝트다(PM 결정 2026-12-09, 트레이너 승인을 운영 DB에서 함). 운영 프로젝트를 만들고 마이그레이션·서버 함수·함수 비밀값·Auth 설정(카카오, 애플, Redirect URL `vocals://auth/callback`)을 넣는 일은 운영 DB 작업이라 승인 항목이고 별도 이슈로 한다(팀장 결정 #164 T3).
- **PM 순서(iOS, Windows에서 가능)**. 비밀값(Apple 키·인증서, FCM 키, `EXPO_ACCESS_TOKEN`)은 Apple·EAS·Supabase·Firebase 대시보드의 Secrets·Credentials 화면에만 넣고, 레포·이슈·채팅·EAS 환경 변수(`EXPO_PUBLIC_`)에 두지 않는다.
  1. Apple Developer Program 가입(개인, 연 99달러). 승인까지 하루~며칠.
  2. App Store Connect → 앱 → 새 앱: 번들 ID `com.bbak.vocals`, 이름(파일럿용, 나중에 바꿀 수 있음). 번들 ID가 목록에 없으면 3을 먼저 하면 EAS가 만든다.
  3. `apps/mobile`에서 `eas build --profile production --platform ios` → Apple 계정으로 로그인하라고 하면 로그인 → 배포 인증서·프로비저닝 프로필·푸시 키(APNs)를 EAS가 만들어 보관하게 고른다(모두 "Yes/Generate"). App ID의 Sign in with Apple 기능도 이때 켜진다.
  4. `eas submit --platform ios --latest` → App Store Connect에 올라간다. 처음에는 App Store Connect API 키를 EAS가 만들게 고른다(키는 EAS에만 보관).
  5. App Store Connect → TestFlight: 테스트 정보(연락 이메일, 베타 앱 설명)와 심사용 로그인 정보(데모 계정, `docs/idea.md` 파일럿)를 적는다 → 외부 테스트 그룹을 만들고 빌드를 넣어 베타 앱 심사를 받는다(보통 하루 안) → 승인되면 그룹의 공개 링크를 켜서 파일럿 사용자에게 보낸다. 사용자는 TestFlight 앱을 받고 링크를 연다.
  6. 이후 빌드: JS만 바뀌면 EAS Update(#164 T1), 네이티브가 바뀌면 3·4를 다시 하고 같은 외부 그룹에 빌드를 넣는다. TestFlight 빌드는 90일이 지나면 열리지 않으므로 그 전에 새 빌드를 낸다.
  - 애플 로그인 Supabase 설정은 3.12 "애플 로그인". 푸시·출결 알림 실기기 확인은 파일럿 중에 한다(PM 결정 2026-12-22).

- **GitHub Actions**: PR마다 lint, 타입 검사, 테스트를 돌린다. main 브랜치 보호로 통과하지 못한 PR은 merge할 수 없게 한다. 구현 단계에 들어갈 때 CLAUDE.md, 훅과 함께 세팅한다.

### 3.10 레포 구조

하나의 레포(모노레포)에 아래처럼 둔다.

```
apps/
  mobile/      Expo 앱 (학생·트레이너·운영자)
  admin/       Next.js 운영자 웹
packages/
  shared/      타입, 도메인 규칙(차감·정산 계산 등), 상수(장르·지역)
supabase/
  migrations/  DB 스키마 (docs/erd.md 기준)
  functions/   Edge Functions (결제 확인, 정산, 알림, 금칙어 필터)
docs/
```

- 차감·정산 같은 규칙을 `packages/shared`에 한 번만 쓰고 앱·웹·서버 함수가 같이 쓴다.
- 규칙을 Supabase 전용 기능에 덜 기대게 해 두면, 사용자가 크게 늘었을 때 API만 Express·NestJS 같은 직접 구축 서버로 옮길 수 있다. DB는 같은 Postgres라 그대로 쓴다.

### 3.11 보안 기본 원칙

- 모든 테이블에 DB 정책(RLS)을 켠다. 정책이 없는 테이블은 앱에서 바로 읽힐 수 있으므로, 새 테이블을 만들 때 정책을 함께 만든다.
- "다른 트레이너의 학생 숙제를 볼 수 없다" 같은 권한 테스트를 CI에서 돌린다. 테스트가 실패하면 merge하지 않는다.
- 관리자 권한 키(service role key)는 서버 함수에서만 쓰고, 앱과 운영자 웹 코드에는 절대 넣지 않는다.
- 연습 영상(얼굴이 나옴)은 해외 서비스(Mux)에 저장되므로, 개인정보 처리방침에 해외 이전 사실을 적는다. Supabase 프로젝트 리전은 서울로 둘 수 있는지 확인한다. 파일럿 동안 안내·동의는 만들지 않고, 실제 파일럿 사용자가 영상을 올리기 전에 처리방침(해외 보관 항목)을 둔다(PM 결정 2026-12-21, `docs/prd.md` 결정 필요 7).

### 3.12 앱 설정 값과 로그인 연결 (팀장 결정 2026-11-23, #56)

앱(`apps/mobile`)이 Supabase와 소셜 로그인에 붙는 방법이다. 여기 값은 모두 공개 값이다.

- **환경 변수**: 앱은 아래 값만 읽는다. Expo는 앱 폴더의 `.env`에서 `EXPO_PUBLIC_`로 시작하는 변수를 빌드할 때 코드에 넣으므로, 이 이름에는 공개 값만 둔다. 비밀 키(service role key, `sb_secret_…`)를 이 이름으로 두면 앱에 그대로 들어간다(3.11).

  | 이름 | 값 |
  |---|---|
  | `EXPO_PUBLIC_SUPABASE_URL` | Supabase 프로젝트 URL (`https://<프로젝트 ref>.supabase.co`) |
  | `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (`sb_publishable_…`) |
  | `EXPO_PUBLIC_SUPPORT_EMAIL` | 앱 안 문의처 이메일. 값은 PM이 정한다(PM 결정 2026-12-09, #77, `docs/idea.md` 파일럿). 처음 쓰는 이슈가 `.env.example`에 키 이름을 더한다 |
  | `EXPO_PUBLIC_EAS_PROJECT_ID` | EAS 프로젝트 ID(푸시 토큰 받기, 3.6). 값은 PM이 EAS 프로젝트를 만든 뒤 넣는다. 비어 있으면 앱은 기기 토큰을 등록하지 않는다. #85가 `.env.example`에 키 이름을 더한다 |
  | `EXPO_PUBLIC_TERMS_URL`, `EXPO_PUBLIC_PRIVACY_URL` | 이용약관·개인정보 처리방침 공개 웹 주소(C-07, C-02 약관 낱말, #182 P1 A 추천, 결정 대기). 값은 PM이 문서를 올린 뒤 넣는다. 비어 있으면 앱은 그 줄을 보이지 않는다. #182가 `.env.example`에 키 이름을 더한다 |
  | `EXPO_PUBLIC_WEB_URL` | 웹 앱 주소(`https://<웹 주소>`). T-05 https 트레이너 링크와 S-05 https 링크 받기에 쓴다(T7, #193, `docs/decisions.md` 2026-12-28). 앞뒤 공백을 지우고 끝의 `/`를 뗀다. 비어 있으면 웹은 `location.origin`, 네이티브는 `vocals://`를 쓴다. 값은 PM이 웹 배포(#195) 뒤 넣는다. #193이 `.env.example`에 키 이름을 더한다 |
  | `EXPO_PUBLIC_DEV_EMAIL_LOGIN` | 테스트 전용 이메일 로그인 켜기(C-02, #124). 앞뒤 공백을 지우고 정확히 `true`이고 개발 모드(`__DEV__`)일 때만 C-02에 이메일·비밀번호 입력이 보인다. 테스트 프로젝트로 Expo Go를 쓰는 PM의 `.env`에만 `true`로 둔다. 비밀번호·이메일 값은 앱 설정 값으로 두지 않는다. #124가 `.env.example`에 키 이름을 더한다 |

- **테스트 전용 이메일 로그인이 출시 앱에 나오지 않는 근거** (팀장 결정 2026-12-14, #124)
  - 앱 코드가 `__DEV__ && 값 === "true"`로만 켠다. 출시·미리보기 빌드와 EAS Update 번들은 개발 모드가 아니어서(`__DEV__ = false`) 값이 실수로 들어가도 보이지 않는다.
  - `.env`는 커밋하지 않으므로(`.gitignore`) EAS 클라우드 빌드에 올라가지 않는다.
  - `eas.json`(#155, 3.9)에는 `development` 프로필만 있고 `env`를 두지 않는다. 나중에 preview·production 프로필을 만들 때도 `env`·EAS 환경 변수에 이 이름을 넣지 않는다.
  - 테스트 프로젝트 대시보드에서 Email 공급자를 켜되 "Confirm email"은 켠 채 둔다(테스트 계정은 Add user의 Auto Confirm으로 만든다). 운영 프로젝트(생기면)에는 Email 공급자를 켜지 않는다.

- **`.env` 다루기**: 키 이름은 `.env.example`에만 적고, 값이 든 `apps/mobile/.env`는 사람이 만든다(CLAUDE.md 보안). 값이 없으면 앱은 대체 값 없이 설정 오류 화면을 보여 준다.
- **로그인과 `users` 행**: 로그인·세션은 Supabase Auth만 쓴다. `users` 행은 본인인증(C-03) 뒤에 만든다(`docs/erd.md` 2장).
  - 파일럿 예외(PM 결정 2026-12-09, #77): 본인인증이 없으므로 `users` 행은 본인인증 대신 가입 단계에서 서버가 만든다. 이때 역할(직접 설치는 C-04에서 고름, 링크 진입은 학생)과 닉네임(C-05, `users.nickname` 필수)이 필요하다. `users`에는 클라이언트 insert 권한이 없다(`docs/erd.md` 2장). 클라이언트가 `admin` 역할을 만들 수 없게 서버가 학생·트레이너만 받는다.
    - 서버 함수는 `complete-signup`(Edge Function)이다. 가입 마지막 단계(학생 C-05, 트레이너 T-01)에서 한 번 부르고, 한 트랜잭션으로 `users`·`user_account_records`(트레이너면 `trainer_profiles`·`trainer_business_profiles`까지)를 만든다. 중간에 그만두면 아무 행도 남지 않고 C-04부터 다시 한다. (팀장 결정 2026-12-10, #79, `docs/erd.md` 2장)
- **소셜 로그인 방식**: Supabase `signInWithOAuth` + 기기 웹 브라우저 인증 세션 + PKCE. 로그인이 끝나면 앱 scheme 주소로 앱에 돌아와 코드를 세션으로 바꾼다.
- **애플 로그인 (iOS만, PM 결정 2026-12-22, #163)**: 웹 OAuth가 아니라 기기 기본 애플 로그인 창(`expo-apple-authentication`) → Supabase `signInWithIdToken({ provider: "apple", token: identityToken, nonce })`. 돌아오는 주소·Redirect URL이 필요 없다.
  - nonce: 앱이 무작위 값을 만들고 SHA-256 값(`expo-crypto`)을 Apple에, 원래 값을 Supabase에 넘긴다(재사용 공격 방지).
  - 요청 범위는 `EMAIL`만. 이름은 요청하지 않는다. 닉네임은 C-05에서 사용자가 쓴다. Apple은 이름·이메일을 첫 로그인 때만 주지만 앱이 둘 다 쓰지 않으므로 문제가 없다. 이메일("이메일 가리기"면 `@privaterelay.appleid.com`)은 `auth.users`에만 남고 앱·`public` 테이블은 읽거나 저장하지 않는다. 사용자에게 메일을 보내지 않으므로 Apple 개인 메일 중계 등록은 하지 않는다.
  - 버튼은 `AppleAuthentication.isAvailableAsync()`가 true인 iOS에서만 보인다. Android에는 없다(AUTH-01).
  - 같은 사람이 카카오와 애플로 따로 로그인하면 계정이 둘이 된다. 연결 화면은 없다. Supabase 자동 연결(같은 확인된 이메일)은 기본값 그대로.
  - 탈퇴(AUTH-07) 때 Apple 토큰 취소(지침 5.1.1(v), Apple "Offering account deletion in your app": Sign in with Apple을 쓰는 앱은 REST API로 토큰을 취소한다). 신원 토큰(identity token)으로는 취소할 수 없고 `authorizationCode`를 서버에서 교환한 refresh token이 필요하다. 방식(팀장 결정 2026-12-22, #169 T1·T2): 탈퇴 때 앱이 기기 애플 확인 창을 다시 띄워 새 `authorizationCode`를 받아 `delete-account`에 넘기고, 서버가 `https://appleid.apple.com/auth/token`으로 교환한 뒤 바로 `/auth/revoke`로 취소한다. refresh token은 저장하지 않는다. `client_id`는 `com.bbak.vocals`, `client_secret`은 서버가 만드는 ES256 JWT(Team ID·Key ID·.p8). 필요한 값은 Edge Function 비밀값 `APPLE_TEAM_ID`·`APPLE_KEY_ID`·`APPLE_PRIVATE_KEY`(PM이 Apple 개발자 계정에서 Sign in with Apple을 켠 키를 만들어 넣음). Supabase 대시보드의 Apple Secret Key(OAuth)는 여전히 비워 둔다. 비밀값이 없거나(Apple 계정 전, Expo Go `host.exp.Exponent`) 취소가 실패해도 탈퇴는 진행하고 함수 로그에 남긴다. 사용자가 애플 확인 창을 취소하면 탈퇴하지 않는다.
  - PM 설정: Supabase 대시보드 → Authentication → Sign In / Providers → Apple 켜기 → Client IDs에 `com.bbak.vocals`. 테스트 프로젝트에는 아이폰 Expo Go 확인용 `host.exp.Exponent`도 넣는다(Apple 개발자 계정 없이 확인 가능, 팀장 결정 2026-12-22 #163 T3). 운영 프로젝트에는 `com.bbak.vocals`만. 네이티브 로그인만 쓰므로 Secret Key(OAuth)는 비워 둔다.
- **앱 scheme**: `vocals`. 돌아오는 주소는 `vocals://auth/callback`.
- **Supabase Auth Redirect URLs**(대시보드 Authentication → URL Configuration)

  | 주소 | 쓰임 | 넣는 프로젝트 |
  |---|---|---|
  | `exps://**` | Expo Go 실기기 테스트(터널). 돌아오는 주소가 `exps://<터널 주소>.exp.direct/--/auth/callback`이고 실행할 때마다 바뀐다 | 테스트 프로젝트만 |
  | `exp://**` | 예전 Expo Go(LAN) 항목. 아래처럼 LAN 주소는 이 항목이 있어도 거부되므로 실기기 로그인에는 쓰이지 않는다 | 테스트 프로젝트만 |
  | `vocals://auth/callback` | 개발용 빌드·출시 앱 | 테스트·운영 |

  허용 목록에 없는 주소로 돌아오려 하면 Supabase가 Site URL로 보내 앱으로 돌아오지 못한다.
- **Expo Go 실기기 로그인은 터널로 켠다** (팀장 결정 2026-12-08, #69): 레포 루트에서 `pnpm --filter @vocals/mobile start:tunnel --go`(`expo start --tunnel ngrok --go`). #155에서 `expo-dev-client`가 들어와 `--go` 없이 켜면 개발용 빌드용 QR이 나오므로 Expo Go로 볼 때는 `--go`를 붙인다. 실행 순서와 문제 해결은 `apps/mobile/README.md`.
  - 같은 Wi-Fi(LAN)로 켜면 돌아오는 주소가 `exp://192.168.x.x:8081/--/auth/callback`이 된다. Redirect URLs에 `exp://**`나 이 주소를 그대로 넣어도 Supabase가 거부하고 Site URL로 보낸다(2026-12-08 Supabase 로그로 확인).
  - 터널이면 `exps://…exp.direct/--/auth/callback`이 되고 `exps://**`로 통과한다.
  - 기본 `--tunnel`은 Expo 계정 권한이 없으면 "Couldn't create a signed tunnel URL"로 실패하므로 `ngrok`을 붙인다. `@expo/ngrok`은 전역 설치로는 Expo가 찾지 못해 `apps/mobile`의 devDependency로 둔다.
- **소셜 로그인 공급자 콘솔**: 카카오 디벨로퍼스의 Redirect URI는 Supabase 콜백(`https://<프로젝트 ref>.supabase.co/auth/v1/callback`)이다. 앱 scheme이 아니다.
- **세션 저장**: 기기에 평문으로 두지 않는다. 암호화 키는 `expo-secure-store`(기기 보안 저장소), 암호화한 세션은 AsyncStorage에 둔다(SecureStore 값 크기 한도 때문). 세션 자동 갱신은 앱이 앞에 있을 때만 돈다. 토큰·사용자 정보는 로그에 남기지 않는다.
  - 웹 앱은 예외로 브라우저 localStorage에 둔다(PM 결정 2026-12-28, #192 P4, 3.13).

### 3.13 웹 앱 (PM 결정 2026-12-28, #192~#195)

파일럿 사용자 대부분이 아이폰이고 앱 심사가 오래 걸려, 같은 Expo 앱(`apps/mobile`)을 react-native-web으로 웹에도 내보내 주소만으로 쓰게 한다. 화면과 흐름은 앱과 같고 모바일 한 단 배치를 넓은 화면에서도 쓴다(#194). 아래는 2026-12-28 origin/main 기준 조사 결과와 결정(PM P1~P6, 팀장 T1~T8, `docs/decisions.md` 2026-12-28)이다.

- **앱 배포와의 관계**: 웹을 더하고 TestFlight·Android APK(#164)는 그대로 둔다(P1 A).
- **반응형**: 모바일 한 단 배치를 최대 폭(480~560, 값은 `docs/design.md`)으로 가운데 정렬한다. 데스크톱 전용 배치는 만들지 않는다(T1).

- **작업 순서**: #192 웹 번들·카카오 로그인·서버 함수 CORS → #193 웹에서 안 되는 기능 대체 → #194 반응형 레이아웃 → #195 배포 설정(배포는 PM).
- **지금 막히는 것**: `react-native-web`이 의존성에 없어 웹 export가 되지 않는다. 사용자가 부르는 서버 함수는 OPTIONS에 405를 주고 CORS 헤더가 없어 브라우저에서 모두 실패한다(#192).
- **기능별 웹 동작**

  | 기능 | 웹에서 | 대체(이슈) |
  |---|---|---|
  | 세션 저장 | `expo-secure-store` 웹 미지원 | 브라우저 localStorage(Supabase 기본, 암호화 없음). 3.12 "기기에 평문으로 두지 않는다"의 웹 예외(P4 A, #192) |
  | 카카오 로그인 | 앱 scheme으로 돌아올 수 없음, 인증 팝업은 아이폰 사파리에서 막힐 수 있음 | 같은 창 이동 + `https://<웹 주소>/auth/callback`에서 코드 교환(#192) |
  | 애플 로그인 | `expo-apple-authentication` 웹 미지원 | 웹은 카카오만, 애플 버튼을 그리지 않는다(P6 A, #192) |
  | 서버 함수 호출 | CORS 없음 | OPTIONS 응답 + 허용 출처. 허용 출처는 함수 비밀값의 목록만, `*` 금지, 테스트 프로젝트는 `http://localhost:8081` 포함(T2, #192) |
  | 영상 업로드 | `expo-file-system` 웹 미지원 | 고른 파일을 조각내 같은 Mux 주소에 PUT, 이어 올리기 유지(#193). Mux `cors_origin`은 이미 `*` |
  | 720p 줄이기 | `react-native-compressor` 웹 미지원 | 원본을 올린다(3.3 "모듈이 없으면 원본")(#193) |
  | 촬영·고르기 | 파일 선택 창. 촬영 5분 멈춤 없음, 길이를 주지 않을 수 있음 | 고른 뒤 판정, 길이를 모르면 서버 웹훅이 판정(T6, #193) |
  | 영상 재생 | `<video>`. 사파리는 HLS 기본 재생, 다른 브라우저는 확인 필요 | 필요하면 hls.js(#193) |
  | 프로필·채팅 사진 | 고르기·줄이기 지원, 파일 읽기 미지원 | blob으로 읽어 올린다(#193) |
  | 날짜·시간 고르기 | datetimepicker가 웹에서 열리지 않음 | 웹 입력(#193) |
  | 확인 창 `Alert.alert` | react-native-web에서 아무것도 하지 않음 | 앱 안 확인 대화상자, `window.confirm` 안 씀(T3, #193) |
  | 기기 설정 열기 | `Linking.openSettings` 웹 미지원 | 웹에서 버튼을 숨기고 안내 한 줄(T4, #193) |
  | 푸시 | Expo 푸시 토큰 없음. 아이폰 웹 푸시는 iOS 16.4 이상 + 홈 화면 추가 + 서비스 워커·VAPID 필요 | 파일럿 웹은 푸시 없음. C-06 알림 목록을 쓰고 웹에서는 푸시가 오지 않는다고 안내, 권한 묻기·토큰 등록 안 함(P5 A, #193) |
  | 트레이너 링크 | `vocals://t/…`는 웹에서 열 수 없음. `https://<웹 주소>/t/<link_slug>`는 기존 경로로 열림 | T-05는 `https://<웹 주소>/t/<link_slug>`, S-05는 `vocals://t/…`와 https 둘 다 받음(T7, #193) |
  | 클립보드·메일·공유·문서 열기 | 지원(공유는 `navigator.share`가 있을 때) | 공유 실패 시 복사(#193) |

- **배포** (PM 결정 #195 P7, 팀장 결정 2026-12-28): 호스팅은 Cloudflare Pages 무료. 웹 주소는 PM이 직접 산 도메인(P2 B, 트레이너 링크가 이 주소에 묶인다, TRN-02). 처음 고른 EAS Hosting 무료(P3 A)는 사용자 도메인 연결이 없어 P7로 바꿨다.
  - **올리는 방법**: PM 컴퓨터의 `apps/mobile`에서 웹 export → `dist`를 `wrangler pages deploy dist`로 직접 업로드(Direct Upload). 호스팅에서 빌드하지 않는다. 직접 업로드 프로젝트는 나중에 Git 연결로 바꿀 수 없다(바꾸려면 새 프로젝트를 만들고 도메인을 옮긴다).
  - **고른 이유**(공식 문서, 2027-01-01 확인): Pages는 정적 파일 요청이 무료·무제한이고 상업 사용을 막는 조건이 없다. 무료 한도는 빌드 월 500회, 사이트당 파일 2만 개, 파일당 25MiB, 프로젝트당 사용자 도메인 100개(HTTPS 자동). Netlify 무료는 월 300 크레딧(대역폭 1GB = 20크레딧, 운영 배포 1회 = 15크레딧)을 넘으면 다음 주기까지 사이트가 멈춘다. 한국 접속 속도는 공식 문서로 확인하지 못해 첫 배포 뒤 아이폰으로 확인한다.
  - **SPA 경로**: 웹 출력은 `single`(T8, `app.json`). Pages는 맨 위 `404.html`이 없으면 없는 경로에 `index.html`을 돌려주므로 `/auth/callback`·`/t/<link_slug>`를 직접 열어도 앱이 뜬다. `dist`에 `404.html`이 생기지 않게 한다.
  - **캐시**: `apps/mobile/public/_headers`(export 때 `dist`로 복사)에서 해시가 붙은 `/_expo/static/*`은 오래 캐시(`immutable`), `index.html`은 Pages 기본값(`max-age=0, must-revalidate`).
  - 웹 export CI 단계는 CI 변경이라 #192 merge 뒤 PM 승인으로 따로 제안한다. PM 작업 순서(도메인 → 호스팅 연결 → DNS → HTTPS → Redirect URL → CORS 허용 출처 → 함수 다시 올리기 → `EXPO_PUBLIC_WEB_URL`)는 #195와 `apps/mobile/README.md`(#195가 쓴다).
- **Supabase Auth Redirect URLs**: 도메인이 정해지면 3.12 표에 `https://<웹 주소>/auth/callback`(테스트·운영), `http://localhost:8081/auth/callback`(테스트만)을 더한다. 카카오 디벨로퍼스 Redirect URI는 Supabase 콜백 그대로다.
- **웹 환경 변수**: 3.12의 공개 값만 export할 때 넣는다: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_SUPPORT_EMAIL`, `EXPO_PUBLIC_TERMS_URL`, `EXPO_PUBLIC_PRIVACY_URL`, `EXPO_PUBLIC_WEB_URL`(`https://<도메인>`, T-05 링크, #193 T7). 값은 export할 때 번들에 들어가므로 PM의 로컬 `apps/mobile/.env`(테스트 프로젝트 값)에서 들어가고 Cloudflare 대시보드에는 넣지 않는다. `EXPO_PUBLIC_DEV_EMAIL_LOGIN`은 넣지 않는다. 운영 프로젝트에 연결한 웹은 승인 항목이다(#164 T3).

## 4. 검토한 대안: Express 직접 구축

Express + PostgreSQL(AWS RDS) + Cloudflare R2 + Mux로 백엔드를 직접 만드는 안과 비교했고, 1단계는 Supabase로 가기로 했다.

| | Supabase (선택) | Express 직접 구축 |
|---|---|---|
| 인프라 비용 (파일럿) | 월 약 25달러 | 월 약 40달러 |
| 인프라 비용 (1년 뒤 가정) | 월 약 30~75달러 | 월 약 150~200달러 (서버 2대, 로드밸런서, 다중 AZ DB, NAT, Redis) |
| 개발·운영 시간 | 로그인·권한·실시간·업로드·예약 작업 제공 | 전부 직접 구현·운영 |
| 보안 | 위험이 RLS 설정에 모여 있음 | 통제권이 크지만 실수할 지점이 많음 |
| 확장성 | 1단계 규모에 충분, Realtime 동시 접속은 플랜 한도 | 수평 확장 자유, 대신 직접 구성 |

- 직접 구축할 때 S3에 둔 영상을 Cloudflare CDN으로 내보내는 것은 Cloudflare 약관상 제한된다(Stream, Images, R2에 올린 것만 허용).
- 아이폰은 기본적으로 HEVC(.mov)로 촬영해 일부 안드로이드에서 재생되지 않으므로, 영상 변환은 어느 안이든 Mux 같은 서비스에 맡긴다.

## 5. 초기 고정 비용 (대략)

| 항목 | 비용 |
|---|---|
| Supabase Pro | 월 25달러부터 |
| Mux | 쓰는 만큼 (처음에는 몇 달러 수준) |
| Airbridge | 월 사용자 1만 명까지 무료 |
| Apple Developer Program | 연 99달러 |
| Google Play 개발자 등록 | 25달러 (한 번) |
| 포트원·PG·본인인증 | 결제·인증 건별 수수료 (상담 후 확정) |

## 6. 함께 정한 운영 규칙

- **개인 트레이너**: 사업자등록이 없는 개인 트레이너도 받는다. 정산할 때 3.3%를 원천징수하고 신고한다(포트원 파트너 정산이 처리를 돕는다). 트레이너의 사업자 유형(개인 / 개인사업자 / 법인)과 사업자등록번호를 저장한다.
- **연습 영상 보관 기간**: 수강권이 끝나고 1년이 지나면 그 수강권의 연습 영상을 지운다. 지우기 한 달 전에 학생에게 알린다. 예시 영상(영상 보관함)과 프로필 영상은 지우지 않는다.
- **레포 구조**: 3.10의 모노레포.

## 7. 결정 필요

지금은 없다.

## 참고 자료

- Expo New Architecture 안내: https://docs.expo.dev/guides/new-architecture
- Expo 개발용 빌드 설정: https://docs.expo.dev/tutorial/eas/configure-development-build/
- Expo 모노레포·EAS: https://docs.expo.dev/guides/monorepos/ , https://docs.expo.dev/build-reference/build-with-monorepos/
- eas.json 항목: https://docs.expo.dev/eas/json/
- FCM V1 자격 증명과 google-services.json: https://docs.expo.dev/push-notifications/fcm-credentials/
- Supabase 소셜 로그인(카카오 포함): https://supabase.com/docs/guides/auth/social-login
- Mux 가격: https://www.mux.com/docs/pricing
- Cloudflare Stream 가격: https://developers.cloudflare.com/stream/pricing
- 포트원 React Native SDK: https://github.com/portone-io/react-native-sdk
- 포트원 본인인증 안내: https://blog.portone.io/authorization-payment-2
- 포트원 파트너 정산(교육 플랫폼, 전자금융거래법 제28조): https://blog.portone.io/ps_industry-series_education/
- PG 지급대행과 간편결제 정산 문제: https://blog.portone.io/ps_public-hearing/
- Firebase Dynamic Links 종료: https://www.appsflyer.com/?p=364599
- Airbridge DeepLink Plan: https://airbridge.io/deeplink-plan
- Sendbird 가격: https://www.featurebase.app/blog/sendbird-pricing
- Cloudflare 약관 변경(CDN 영상 제한): https://blog.cloudflare.com/updated-tos/
- Supabase 가격: https://supabase.com/pricing
- Cloudflare R2 가격: https://developers.cloudflare.com/r2/pricing
