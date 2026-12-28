# supabase

- `migrations/` — DB 스키마 (`docs/erd.md` 기준). 실제 Supabase에 그대로 적용할 수 있는 SQL이다.
- `seed.sql` — 로컬 개발·테스트용 더미 데이터. 원격(테스트·운영) DB에는 넣지 않는다.
- `test-project/` — 테스트 프로젝트(`vocals-test`) 전용 더미 데이터와 지우는 SQL(이슈 #63), 예약 푸시 켜기·끄기 SQL(이슈 #149), 보관 기간 뒤 삭제 배치 켜기·끄기·삭제일 앞당기기 SQL(이슈 #172). PM이 직접 적용한다(아래 "테스트 프로젝트 더미 데이터", "예약 푸시 (#149)", "보관 기간 뒤 삭제 배치 (#172)"). 로컬 `pnpm db:reset`·CI는 쓰지 않는다.
- `ops/` — 파일럿 운영 SQL(트레이너 승인·파일럿 지정·신고 처리·심사원 계정 정리, 이슈 #80). 운영 프로젝트 ref가 정해진 뒤 PM이 직접 적용한다. 절차는 `ops/README.md`. 로컬 `pnpm db:reset`·CI는 쓰지 않는다.
- `config.toml` — Supabase CLI 설정. 테스트 프로젝트에 마이그레이션을 올릴 때만 쓴다(아래 "테스트 프로젝트에 올리기").
- `tests/` — 권한(RLS)·스키마 테스트와 로컬 DB용 Supabase shim
- `tests/acceptance/` — 이슈별 인수 테스트. QA만 쓴다(아래 "인수 테스트")
- `scripts/` — 로컬 DB 명령, ERD 드리프트 센서
- `functions/` — Edge Functions(서버 함수). `check-attendance`(출결 체크, 이슈 #73), `complete-signup`(가입, 이슈 #79), `join-trainer-link`(트레이너 링크로 학생 합류, 이슈 #81), `set-fixed-schedule`(고정 일정 입력과 파일럿 수강권 발급, 이슈 #82), `manage-session`(회차 시간 변경·회차 취소·보강 만들기, 이슈 #178), `create-video-upload`·`video-playback`·`mux-webhook`(영상 업로드·재생, Mux, 이슈 #76), `open-direct-chat`·`send-message`(1:1 대화 열기·메시지 보내기, 이슈 #84), 푸시 함수(이슈 #85), `scheduled-pushes`(예약 작업이 부르는 출결 미체크 알림·빠진 푸시 보내기, 이슈 #149), `delete-account`(앱 안 탈퇴, 이슈 #169)가 있다. `functions/_shared/`는 여러 함수가 함께 쓰는 코드다(Mux·푸시·애플 토큰 취소). 배포는 PM이 한다(아래 "서버 함수 배포").

## 로컬 DB

Supabase 테스트 프로젝트가 준비되기 전까지는 로컬 DB와 더미 데이터로 개발·테스트한다(CLAUDE.md 예외).
로컬 DB는 [PGlite](https://pglite.dev)(Node 안에서 도는 Postgres)라 Docker나 Postgres 설치가 필요 없다.

```sh
pnpm install

# 빈 로컬 DB(supabase/.pglite/)에 shim → 마이그레이션 전체 → seed를 처음부터 적용한다
pnpm db:reset

# 로컬 DB에 SQL 실행 (결과는 항상 되돌린다)
pnpm db:query "select id, role, nickname from public.users"
pnpm db:query --anon "select * from public.find_trainer_by_link_slug('seed-pilot')"
pnpm db:query --as 00000000-0000-4000-8000-000000000001 "select id, nickname from public.users"
```

seed 사용자 id는 `tests/helpers/seed-ids.ts`에 있다.

| 사용자    | id 끝자리 | 상태                                        |
| --------- | --------- | ------------------------------------------- |
| 학생 1, 2 | `01`,`02` |                                             |
| 트레이너  | `11`      | approved, listed, individual                |
| 트레이너  | `12`      | approved, `listed = false`, sole_proprietor |
| 트레이너  | `13`      | approved, `is_pilot = true`                 |
| 트레이너  | `14`      | pending                                     |
| 트레이너  | `15`      | rejected, corporation                       |
| 트레이너  | `16`      | suspended                                   |
| 운영자    | `99`      | 본인인증 대상이 아니라 개인정보 행 없음     |

- 학생·트레이너는 `user_private_profiles`, `user_account_records` 행이 있다. 트레이너는 모두 `trainer_business_profiles` 행이 있다.
- 묶음 2(이슈 #28) 더미 데이터(id `00000000-0000-4000-8002-…`, 금액·수수료율은 더미 값)
  - 학생 1–비노출 트레이너(`12`): 1:1 active 수강권(환불 요청 `requested`), 그룹 active 수강권(반 배정)
  - 학생 2–비노출 트레이너(`12`): 수강권이 모두 `ended`(환불됨, 요청 `processed`·환불 1건), `marketplace` 유입
  - 학생 1–파일럿 트레이너(`13`): `pilot_free` 수강 관계, 결제 없는 0원 수강권
  - 학생 2–정지 트레이너(`16`): active 1:1 수강권
  - 비활성 상품 1개, 빈 반 1개, `fee_policies`의 `marketplace` 더미 행(마이그레이션에는 `trainer_link` 0.08만)
  - 승인 트레이너(`11`)에게는 학생을 두지 않는다. 기존 테스트가 "학생이 없는 다른 트레이너"로 쓴다.
- 묶음 3(이슈 #32) 더미 데이터(id `00000000-0000-4000-8003-…`, 시각은 Asia/Seoul, `weekday` 0 = 일요일)
  - 학생 1–`12` 1:1: 수정되어 닫힌 고정 일정(월)과 새 고정 일정(화·목), 출석(차감)·트레이너 취소 회차·학생 사전 취소·다가오는 회차
  - 학생 2–`12` 끝난 수강권: 지난 회차(사전 취소). 환불로 `remaining_sessions = 0`이라 차감 행을 두지 않는다
  - 학생 2–정지 트레이너(`16`): 결석·보강 회차(차감 2회), 사전 취소, 다가오는 회차
  - 파일럿 트레이너(`13`) 그룹 반 "더미 파일럿 토요반": 학생 1(파일럿 무료 0원)·학생 2(마켓플레이스 결제) 2명이 참여한 회차, 학생 2 일회권 회차
  - 차감 행의 `session_amount`는 `packages/shared`의 `sessionAmount`로 계산한 값이다. 수강권마다 차감 행 수 = `total_sessions − remaining_sessions`
- 지역(`regions`)은 아직 더미 5개다. 전국 시·군·구 목록(행정안전부 법정동코드)은 원본 파일을 받은 뒤 넣는다.

### 로컬 Postgres에 적용하기 (선택)

Postgres가 설치돼 있으면 같은 파일을 psql로 적용할 수 있다. 빈 DB에 아래 순서로 넣는다.

```sh
createdb vocals_local
psql -v ON_ERROR_STOP=1 -d vocals_local -f supabase/tests/supabase-shim.sql \
  $(ls supabase/migrations/*.sql | sort | sed 's/^/-f /') -f supabase/seed.sql
```

## 테스트 프로젝트에 올리기

마이그레이션을 Supabase 테스트 프로젝트 `vocals-test`(ref `lzymeasuarakudsbsvpt`)에 올리는 방법. PM이 자기 컴퓨터에서 Supabase CLI로 한다(PM 결정 2026-11-23, 이슈 #59). 에이전트와 CI는 원격 DB에 올리지 않는다.

- 올리는 것은 `migrations/`뿐이다. `seed.sql`(더미 데이터)은 올리지 않는다. 테스트 프로젝트에 쓰는 더미는 따로 있다(아래 "테스트 프로젝트 더미 데이터", PM이 적용).
- 운영 프로젝트는 아직 없다. 생기면 이 절차를 다시 정한다.

### 준비물

- 이 레포의 최신 main 체크아웃
- Supabase CLI **3.x**(3.2.0으로 확인). 2.x와 3.x는 `db push`가 기본으로 고르는 대상이 다르므로 아래 명령은 3.x 기준이다.
  - 설치하지 않고 쓰기(Node 22 이상): 아래 명령의 `supabase`를 `npx supabase@3.2.0`으로 바꿔 실행한다.
  - macOS에 설치: `brew install supabase/tap/supabase`. 그 밖의 설치는 [Supabase CLI 문서](https://supabase.com/docs/guides/local-development/cli/getting-started)
- Supabase 계정(테스트 프로젝트가 있는 조직)과 테스트 프로젝트의 DB 비밀번호. 비밀번호는 PM만 안다. CLI가 물을 때 터미널에만 입력하고, 명령 인자(`--password`)·파일·이슈·채팅 어디에도 적지 않는다.

### 순서

레포 루트에서 실행한다. `supabase/config.toml`이 있는 폴더를 CLI가 찾는다.

```sh
git checkout main && git pull
supabase --version                                     # 3.x인지 확인

supabase login                                         # 브라우저로 로그인. 토큰은 CLI가 내 컴퓨터에 저장한다
supabase link --project-ref lzymeasuarakudsbsvpt       # 테스트 프로젝트에 연결. DB 비밀번호를 물으면 입력한다
supabase migration list --remote                       # 연결 확인. Remote 칸이 비어 있어야 한다(처음 올릴 때)

supabase db push --remote --dry-run                    # 올릴 마이그레이션 목록만 본다. 아직 바뀌는 것은 없다
supabase db push --remote                              # 실제 적용. 목록을 다시 보여 주고 물으면 y
supabase migration list --remote                       # Local과 Remote 칸이 모두 채워졌는지 확인
```

- `link`는 연결 정보를 `supabase/.temp/`에 저장한다(커밋하지 않는다, `.gitignore`). `migration list --remote`·`db push --remote`가 출력 첫머리에 보여 주는 대상 ref가 `lzymeasuarakudsbsvpt`가 아니면 멈춘다.
- `link`가 "로컬 설정과 원격 설정이 다르다"는 안내를 보여도 `config.toml`을 고치거나 원격에 올리지 않는다. Postgres 메이저 버전이 17이 아니라는 안내가 나오면 팀장에게 알린다.
- `--dry-run`에 아래 파일이 이 순서로 나와야 한다. 다르면 적용하지 말고 팀장에게 알린다. 다음에 올릴 때는 아직 올리지 않은 새 파일만 나온다.

```
20261119170000_accounts_trainers.sql
20261121120000_active_user_edit_policies.sql
20261121150000_products_payments_tickets.sql
20261121180000_schedules_attendance.sql
20261121210000_homework_videos_feedback.sql
20261122090000_client_insert_authorization.sql
20261122120000_chat_reviews_reports_notifications.sql
20261122150000_user_restrictions.sql
20261123120000_explicit_role_grants.sql
```

### 실패하면

- 다시 시도하거나 다른 플래그를 붙이지 않는다. 마이그레이션 파일도 고치지 않는다.
- 실패한 명령과 오류 메시지 전체, `supabase migration list --remote` 결과를 팀장에게 보낸다(비밀번호는 빼고).
- 마이그레이션은 파일마다 따로 적용된다. 실패한 파일 앞의 파일은 적용되어 원격 이력에 남고, 실패한 파일은 남지 않는다. 고친 뒤 `db push --remote`를 다시 하면 남은 파일만 올라간다. 고치는 것은 새 마이그레이션 PR로 한다.

### 하지 말 것

- `supabase db reset --remote`(2.x는 `--linked`): 원격 DB를 지우고 처음부터 다시 만든다.
- 운영 프로젝트(생기면)나 다른 프로젝트에 `link`. 올리기 전에 연결된 ref를 확인한다.
- 원격에 seed 넣기: `db push --include-seed`, `supabase seed`, 대시보드 SQL 편집기에 `seed.sql` 붙여넣기. `config.toml`의 `[db.seed] enabled = false`는 이를 막지 못한다(CLI 3.x의 `--include-seed`는 이 값을 무시한다). 이 플래그·명령을 쓰지 않는 것만이 막는 방법이다.
- `supabase config push`: `config.toml`의 최소 설정으로 원격의 Auth 등 설정을 덮어쓴다.
- 팀장과 정하지 않은 `supabase migration repair`, `db pull`, `db push --include-all`: 원격의 마이그레이션 이력이나 로컬 파일을 바꾼다.
- 대시보드(테이블 편집기·SQL 편집기)에서 스키마를 직접 바꾸기. 스키마는 `migrations/`의 새 파일로만 바꾼다.

### `link_slug` 읽기 좁히기 (#148)

마이그레이션 `20261221090000_trainer_link_slug_private.sql`은 `trainer_profiles`의 클라이언트 읽기 권한에서 `link_slug`를 빼고, 앱이 부르는 DB 함수 `find_trainer_by_link_slug`·`my_trainer_link_slug`를 만든다(팀장 결정 2026-12-21, `docs/erd.md` 2장). 새 비밀값·서버 함수 배포는 없다.

1. **DB를 먼저** 올린다: 위 "순서"의 `db push --remote`(`--dry-run` 목록에 이 파일이 있는지 본다). SQL 편집기로 적용해도 된다(대시보드 → SQL 편집기 → New query에 파일 내용을 전부 붙여 넣고 Run). 이 파일은 다시 실행해도 결과가 같아서, SQL 편집기로 적용한 뒤 나중에 `db push`가 이 파일을 다시 올려도 오류가 나지 않는다.
2. 그다음 앱을 새 버전(#148)으로 바꾼다. 순서를 바꾸면 새 앱은 함수가 없어 링크 진입(C-01·S-05)과 T-05가 실패하고, DB만 바뀐 동안 옛 앱은 `link_slug`를 읽지 못해 같은 화면이 실패한다. 두 단계를 이어서 한다.
3. 확인(SQL 편집기, postgres 권한): `select * from public.find_trainer_by_link_slug('<승인된 트레이너의 link_slug>');`가 그 트레이너 한 줄을 돌려주는지 본다. 운영 SQL(`ops/`)·테스트 프로젝트 SQL은 서버 권한이라 그대로 `link_slug`를 읽는다.

## 서버 함수 배포

Edge Function을 테스트 프로젝트 `vocals-test`(ref `lzymeasuarakudsbsvpt`)에 배포하는 방법. 마이그레이션처럼 PM이 자기 컴퓨터에서 Supabase CLI로 한다(이슈 #73, 2026-11-23 절차와 같은 방식). 에이전트와 CI는 배포하지 않는다.

### 함수 목록

| 함수                    | 폴더                               | 하는 일                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check-attendance`      | `functions/check-attendance/`      | 트레이너가 지난 회차의 미체크 출결을 기록한다. 차감·회차 금액·1회 남음 알림 행·횟수 소진(`used_up`)과 연습 영상 `purge_after`를 한 트랜잭션으로 쓴다(ATT-01~03, STL-02, PAY-05, PAY-07). 트랜잭션이 끝난 뒤 보내지 않은 알림을 푸시로 보낸다(#85, 실패해도 결과는 그대로).                                                                                                                                                                                                                                                                                                                                            |
| `complete-signup`       | `functions/complete-signup/`       | 로그인했고 `users` 행이 없는 사람을 가입시킨다. `users`·`user_account_records`(`identity_key` 비움), 트레이너면 `trainer_profiles`(`pending`)·`trainer_business_profiles`(정산 칸 비움)를 한 트랜잭션으로 쓴다. 역할은 `student`·`trainer`만 받는다(AUTH-02, AUTH-03·AUTH-04 파일럿 예외, AUTH-06, 이슈 #79).                                                                                                                                                                                                                                                                                                         |
| `join-trainer-link`     | `functions/join-trainer-link/`     | 활성 학생이 `link_slug`만 보내면 `approved`·`is_pilot` 트레이너와의 수강 관계(`enrollments`, `trainer_link`·`pilot_free = true`)를 만든다. 이미 있으면 바꾸지 않고 `already_enrolled`. 볼 수 없는 트레이너는 모두 `link_unavailable`, `approved`이지만 파일럿이 아니면(`is_pilot = false`) `not_pilot`. 수강권은 만들지 않는다(PLT-02, PLT-03, PAY-04, TRN-02, AUTH-02, 이슈 #81). 새 마이그레이션 없음.                                                                                                                                                                                                              |
| `set-fixed-schedule`    | `functions/set-fixed-schedule/`    | 트레이너가 1:1 고정 일정을 넣는다. 파일럿 첫 수강권 발급(상품·결제 없음, 0원, `active`)과 첫 일정, 결제한 `waiting_schedule` 1:1 정기권의 첫 일정, `active` 1:1 정기권의 일정 수정(아직 하지 않은 회차만 지우고 다시 만듦)을 모드마다 한 트랜잭션으로 쓰고 학생 알림 행(`schedule_set`·`schedule_changed`)을 만들고, 트랜잭션이 끝난 뒤 푸시로 보낸다(#85, 실패해도 결과는 그대로)(PLT-03, PLT-04, PLT-05, SCH-01, SCH-04, PAY-05, 이슈 #82).                                                                                                                                                                         |
| `manage-session`        | `functions/manage-session/`        | 트레이너가 자기 회차의 시간을 바꾸거나(`ends_at`은 원래 길이만큼), 회차를 취소하거나(사전 취소: 미체크 참여 행 `pre_canceled`·`canceled_by = trainer`, 차감 없음, 숙제가 붙은 회차는 `has_homework`), 끝나지 않은 수강권에 보강 회차(`makeup`)와 참여 행을 하나 만든다(보강 가능 횟수 = 남은 횟수 − 예정 미체크 참여 행). 시간 변경·취소 대상은 시작 전·`scheduled`·차감 없는 회차. 동작마다 한 트랜잭션으로 쓰고 학생 알림 행(`schedule_changed`)을 만들고, 트랜잭션이 끝난 뒤 푸시로 보낸다(#85, 실패해도 결과는 그대로)(SCH-03, SCH-06, SCH-08, ATT-02, NOTI-02, 이슈 #178).                                       |
| `create-video-upload`   | `functions/create-video-upload/`   | 예시 영상(탈퇴하지 않은 `approved`·`suspended` 트레이너)이나 연습 영상(그 숙제의 대상인 `active` 학생)의 `videos` 행(`uploading`, 연습 영상은 그 숙제 회차 참여 행의 수강권)을 만들고 Mux direct upload 주소를 돌려준다. Mux 업로드는 재생 정책 `signed`만, `passthrough` = `videos.id`, 화질 `basic`, `max_resolution_tier` `1080p`(Mux 허용 최저값, 이슈 #129), 요청 최상위 `cors_origin` `"*"`. 비밀값이 없으면 `not_configured`(HW-04, HW-06, HW-12, HW-14, NFR-03, NFR-04, 이슈 #76).                                                                                                                            |
| `video-playback`        | `functions/video-playback/`        | 볼 수 있는 `ready` 영상(올린 사람, 예시 영상은 붙은 숙제의 대상 학생, 연습 영상은 제출된 숙제의 트레이너. 운영자 제외, `purge_after` 전)의 재생 주소와 1시간짜리 RS256 서명 토큰을 돌려준다. DB를 바꾸지 않고 Mux API를 부르지 않는다(HW-12, HW-14, NFR-04, 이슈 #76).                                                                                                                                                                                                                                                                                                                                                |
| `mux-webhook`           | `functions/mux-webhook/`           | Mux 웹훅을 받아 `mux-signature`를 확인하고 `uploading` 행만 바꾼다. 자산 준비·길이 1~300초면 `ready`(+`duration_sec`·`storage_key`), 길이가 벗어나면 `failed`+Mux 자산 삭제, 오류·취소·시간 초과는 `failed`. **JWT 검사를 끄고 배포한다**(`config.toml`의 `[functions.mux-webhook] verify_jwt = false`)(HW-08, HW-09, NFR-04, 이슈 #76).                                                                                                                                                                                                                                                                              |
| `open-direct-chat`      | `functions/open-direct-chat/`      | 상대 사용자 id(`user_id`)로 1:1 대화를 연다. 두 사람의 대화가 있으면 그 방을 돌려주고, 없으면 여는 사람(활성 학생·트레이너, 이용 제한 중이 아님)·상대(활성)·차단(어느 쪽도 아님)·사이(`packages/shared` `canOpenDirectChat`)를 보고 방과 두 참여 행을 한 트랜잭션으로 만든다. 열 수 없으면 모두 `not_allowed`, 제한 중이면 `restricted`. 알림 행을 만들지 않는다(DM-01~03, DM-05, ADM-04, 이슈 #84).                                                                                                                                                                                                                  |
| `send-message`          | `functions/send-message/`          | 방의 현재 참여자(탈퇴하지 않음)가 보낸 글을 앞뒤 공백을 지운 1~1000자 텍스트 메시지로 저장한다(`packages/shared` `normalizeMessageBody`). 금칙어(`containsForbiddenWord`, 파일럿은 빈 목록)·이용 제한을 거른다. 사진은 받지 않고 알림 행을 만들지 않는다. 저장한 뒤 보낸 사람을 뺀 현재 참여자 중 알림을 끄지 않았고(`muted`) 보낸 사람을 차단하지 않은 활성 사용자의 기기로 채팅 푸시를 보낸다(#85, 실패해도 결과는 그대로)(CHAT-05, CHAT-07, CHAT-08, DM-04, DM-06, ADM-04, 이슈 #84).                                                                                                                              |
| `register-push-token`   | `functions/register-push-token/`   | 로그인한 활성 사용자의 Expo 푸시 토큰(`ExponentPushToken[…]`·`ExpoPushToken[…]`, 200자 이하)과 플랫폼(`ios`·`android`)을 `push_tokens`에 등록한다. 같은 토큰 줄이 다른 계정에 있으면 부른 사람의 줄로 옮긴다(NOTI-01, 이슈 #85). 비밀값 없음.                                                                                                                                                                                                                                                                                                                                                                         |
| `unregister-push-token` | `functions/unregister-push-token/` | 로그아웃 직전 앱이 부른다. 그 토큰 줄이 부른 사람의 것일 때만 지운다(NOTI-01, 이슈 #85). 비밀값 없음.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `send-pending-pushes`   | `functions/send-pending-pushes/`   | 숙제 등록·피드백 쓰기에 성공한 앱이 부른다(인자 없음). 만든 지 10분 안이고 `notification_pushes` 표시가 없는 알림을 표시하며 받는 사람(활성)의 모든 기기로 보낸다. 내용은 종류별 고정 문구와 `data` `{ notification_id, type, payload }`뿐이고 돌려주는 값은 `{ ok: true }`뿐이다. `EXPO_ACCESS_TOKEN`이 없으면 `not_configured`(HTTP 503)(NOTI-01, NOTI-02, 이슈 #85).                                                                                                                                                                                                                                               |
| `scheduled-pushes`      | `functions/scheduled-pushes/`      | 테스트 프로젝트의 pg_cron이 5분마다 pg_net으로 부른다(앱이 부르지 않는다). 종료 1시간~25시간 사이이고 출결을 체크하지 않은 회차마다 그 트레이너에게 `attendance_unchecked` 알림 행을 하나 만들고(같은 회차는 고유 인덱스로 한 줄), 이어서 만든 지 10분 안이고 `notification_pushes` 표시가 없는 알림을 모두 보낸다. **JWT 검사를 끄고 배포한다**(`config.toml`의 `[functions.scheduled-pushes] verify_jwt = false`). 대신 `Authorization: Bearer <CRON_SECRET>`을 확인한다: 틀리면 401 `unauthorized`, `CRON_SECRET`이 없으면 503 `not_configured`(ATT-04, NOTI-01, NOTI-02, 이슈 #149).                              |
| `delete-account`        | `functions/delete-account/`        | 로그인한 활성 학생·트레이너 본인을 탈퇴시킨다. `users.status = withdrawn`, `user_account_records.withdrawn_at`·`purge_after`(6개월 뒤, `packages/shared` `withdrawalPurgeAfter`), 올린 영상 `purge_after`, 끝나지 않은 1:1 수강권 `ended`·`withdrawn`과 시작 전 회차 취소, 끝난 수강권 연습 영상 `purge_after`(종료 + 1년), `push_tokens` 지우기를 한 트랜잭션으로 쓴다. 커밋 뒤 그 사용자의 모든 기기 세션을 끝내고(Auth 전역 로그아웃), 애플 코드가 오고 비밀값이 있으면 애플 토큰을 취소한다(실패해도 탈퇴는 그대로)(AUTH-07, AUTH-08, HW-14, 이슈 #169).                                                          |
| `purge-expired`         | `functions/purge-expired/`         | 테스트 프로젝트의 pg_cron이 매일 04:00(KST)에 pg_net으로 부른다(앱이 부르지 않는다). 삭제일이 지났고 올린 사람이 탈퇴했거나 삭제 예고 30일이 지난 영상의 Mux 자산을 지우고 `videos.purged_at`을 쓴다. 이어서 삭제일이 지난 탈퇴 계정(운영자, 결제·환불 행이 이어진 계정 제외)마다 사진 폴더 → `public` 행(한 트랜잭션) → Auth soft delete → `user_account_records.purged_at` 순서로 지운다(한 번에 영상·계정 각 20개). **JWT 검사를 끄고 배포한다**(`[functions.purge-expired] verify_jwt = false`). 대신 `Bearer <CRON_SECRET>`을 확인한다: 틀리면 401, 비밀값 셋 중 하나라도 없으면 503(AUTH-08, HW-14, 이슈 #172). |

- 함수마다 `index.ts`는 Deno 진입점(HTTP, JWT 확인, DB 연결), `core.ts`는 판정과 쓰기다. `core.ts`는 Node에서도 불러져 `supabase/tests/acceptance/73-*`·`76-*`·`79-*`·`81-*`·`82-*`·`84-*`·`85-*` 테스트가 로컬 DB(PGlite)로 돌린다. 규칙은 `packages/shared`를 가져다 쓴다(`deno.json`의 import map).
- 함수가 읽는 값은 Supabase가 배포된 함수에 넣어 주는 환경 변수(`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_DB_URL`)와, Mux 함수 셋(#76)이 읽는 Mux 비밀값 5개다. Mux 비밀값은 PM이 대시보드 Secrets 화면에 넣는다(아래 "Mux 연결 (#76)"). 레포·`.env`에는 넣지 않는다. 키 이름만 루트 `.env.example`에 있다.
  - `create-video-upload`: `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`
  - `video-playback`: `MUX_SIGNING_KEY_ID`, `MUX_SIGNING_PRIVATE_KEY`
  - `mux-webhook`: `MUX_WEBHOOK_SECRET`, `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`(길이가 벗어난 자산 삭제)
  - `purge-expired`(#172): `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`(자산 삭제)과 `CRON_SECRET`. Storage·Auth 관리 API에는 Supabase가 넣어 주는 `SUPABASE_SERVICE_ROLE_KEY`를 쓴다(이 함수만, 앱에는 없다).
  - 비밀값이 없으면 그 함수는 `not_configured`(HTTP 503)를 돌려주고 행을 만들거나 바꾸지 않는다. 대역(mock)으로 대신하지 않는다.
- 사용자가 부르는 열두 함수는 웹 앱 CORS 허용 출처 목록 `CORS_ALLOWED_ORIGINS`를 읽는다(#192, 아래 "웹 앱 CORS (#192)"). 없으면 브라우저에서만 막히고 앱은 그대로다.
- 푸시(#85)는 Expo 접근 토큰 `EXPO_ACCESS_TOKEN` 하나를 쓴다(`docs/tech-stack.md` 3.6). `send-pending-pushes`, `check-attendance`, `set-fixed-schedule`, `manage-session`(#178), `send-message`가 읽는다. PM이 대시보드 Secrets 화면에 넣는다(아래 "Expo 푸시 연결 (#85)").
  - 없으면 `send-pending-pushes`는 `not_configured`(HTTP 503)를 돌려주고 아무것도 바꾸지 않는다. 다른 함수는 원래 작업만 하고 푸시를 건너뛴다(결과는 전과 같다).
  - 푸시가 실패해도(Expo 오류·네트워크) 원래 작업은 성공이다. Expo가 `DeviceNotRegistered`로 거절한 기기 토큰 줄은 지운다.
- 함수 로그에는 오류 종류(이름·SQLSTATE)만 남긴다. 요청 본문, 실명·생년월일·전화번호, 닉네임·사업자등록번호·사진 주소 같은 개인정보와 기기 토큰·알림 내용은 남기지 않는다.
- 프로필 사진 버킷(`profile-images`)과 Storage 정책은 함수가 아니라 마이그레이션(`20261211090000_pilot_signup.sql`)이 만든다. `complete-signup`을 배포하기 전에 이 마이그레이션을 먼저 올린다(위 "테스트 프로젝트에 올리기").
- `set-fixed-schedule`은 상품 없는 파일럿 수강권을 만든다. 배포하기 전에 마이그레이션 `20261211150000_pilot_ticket_without_product.sql`(`tickets.product_id` not null 풀기와 검사)을 먼저 올린다.
- Mux 함수 셋(#76)을 배포하기 전에 마이그레이션 `20261212090000_video_upload_checks.sql`(숙제에는 `ready` 예시 영상만 붙이기, `submissions.question` 검사)을 먼저 올린다. 이미 있는 행은 검사하지 않는다.
- `open-direct-chat`·`send-message`(#84)를 배포하기 전에 마이그레이션 `20261214090000_chat_group_rooms_and_realtime.sql`(참여 행 검사를 수강 관계로, `tickets` 트리거로 단체 채팅방 만들기·들어가기·`ticket_ended`, 기존 수강권 학생 한 번 채우기, `messages` Realtime 발행)을 먼저 올린다. 이 파일은 올릴 때 끝나지 않은 수강권이 있는 트레이너의 단체 채팅방과 참여 행을 만든다. 새 비밀값은 없다.
- 푸시 함수(#85: `register-push-token`, `unregister-push-token`, `send-pending-pushes`와 다시 배포하는 `check-attendance`, `set-fixed-schedule`, `send-message`)를 배포하기 전에 마이그레이션 `20261215090000_push_notifications.sql`(`notification_pushes` 표, 숙제 대상 insert 뒤 `homework_created` 알림 트리거)을 먼저 올린다. 이 파일은 이미 있는 숙제 대상에는 알림을 만들지 않는다.
- `manage-session`(#178)과 함께 마이그레이션 `20261222150000_session_time_change_server_only.sql`(트레이너가 회차 시간을 직접 바꾸던 정책 `lesson_sessions_update_trainer`를 지우고 `starts_at`·`ends_at` 컬럼 update 권한을 회수)을 올린다. 마이그레이션을 먼저 올리고 함수를 배포한다. 함수는 이 마이그레이션 없이도 돌지만, 올리지 않으면 클라이언트가 알림·유효기간 검사 없이 시간을 직접 바꿀 수 있는 길이 남는다. 새 비밀값은 없다(`EXPO_ACCESS_TOKEN`이 있으면 푸시를 보낸다).

### 준비물

- 위 "테스트 프로젝트에 올리기"의 준비물과 같다(최신 main, Supabase CLI 3.x, 테스트 프로젝트가 있는 조직의 계정). DB 비밀번호는 필요 없다.
- 이 함수가 쓰는 테이블의 마이그레이션이 먼저 올라가 있어야 한다(`supabase migration list --remote`에서 Local과 Remote 칸이 모두 채워짐).

### 순서

레포 루트에서 실행한다.

```sh
git checkout main && git pull                          # merge 전 확인이면 main 대신 PR 브랜치(예: feat/73-attendance)
supabase --version                                     # 3.x인지 확인
supabase login                                         # 이미 로그인했으면 건너뛴다

supabase functions list --project-ref lzymeasuarakudsbsvpt                     # 대상 ref 확인. 처음이면 목록이 비어 있다
supabase functions deploy check-attendance --project-ref lzymeasuarakudsbsvpt  # 출결 체크 배포
supabase functions deploy complete-signup --project-ref lzymeasuarakudsbsvpt   # 가입 배포(이슈 #79)
supabase functions deploy join-trainer-link --project-ref lzymeasuarakudsbsvpt # 링크 합류 배포(이슈 #81)
supabase functions deploy set-fixed-schedule --project-ref lzymeasuarakudsbsvpt # 고정 일정·파일럿 발급 배포(이슈 #82)
supabase functions deploy manage-session --project-ref lzymeasuarakudsbsvpt     # 회차 시간 변경·취소·보강(이슈 #178)
supabase functions deploy create-video-upload --project-ref lzymeasuarakudsbsvpt # 영상 업로드 만들기(이슈 #76)
supabase functions deploy video-playback --project-ref lzymeasuarakudsbsvpt     # 영상 재생 토큰(이슈 #76)
supabase functions deploy mux-webhook --project-ref lzymeasuarakudsbsvpt        # Mux 웹훅(이슈 #76). JWT 검사는 config.toml이 끈다
supabase functions deploy open-direct-chat --project-ref lzymeasuarakudsbsvpt   # 1:1 대화 열기(이슈 #84)
supabase functions deploy send-message --project-ref lzymeasuarakudsbsvpt       # 메시지 보내기(이슈 #84, #85 채팅 푸시)
supabase functions deploy register-push-token --project-ref lzymeasuarakudsbsvpt   # 기기 토큰 등록(이슈 #85)
supabase functions deploy unregister-push-token --project-ref lzymeasuarakudsbsvpt # 기기 토큰 해제(이슈 #85)
supabase functions deploy send-pending-pushes --project-ref lzymeasuarakudsbsvpt   # 알림 푸시 보내기(이슈 #85)
supabase functions deploy scheduled-pushes --project-ref lzymeasuarakudsbsvpt      # 예약 푸시(이슈 #149). JWT 검사는 config.toml이 끈다
supabase functions deploy delete-account --project-ref lzymeasuarakudsbsvpt        # 앱 안 탈퇴(이슈 #169)
supabase functions deploy purge-expired --project-ref lzymeasuarakudsbsvpt         # 보관 기간 뒤 삭제 배치(이슈 #172). JWT 검사는 config.toml이 끈다
supabase functions list --project-ref lzymeasuarakudsbsvpt                     # 열여섯 함수가 ACTIVE인지 확인
```

- `--project-ref`는 매번 `lzymeasuarakudsbsvpt`로 직접 적는다. 출력 첫머리나 대시보드 주소(`/project/lzymeasuarakudsbsvpt/functions`)의 ref가 다르면 멈춘다.
- CLI 3.x가 `--project-ref`는 폐기 예정이니 `--remote=<ref>`를 쓰라고 경고해도 위 명령을 그대로 쓴다(경고일 뿐 배포는 된다).
- Docker가 없으면 CLI가 파일을 올리고 서버에서 번들한다. 서버 번들러는 확장자를 추측하지 않으므로 `packages/shared`와 함수 폴더의 상대 import는 `.ts`까지 적는다(#73).
- 배포하면 함수 주소는 `https://lzymeasuarakudsbsvpt.supabase.co/functions/v1/<함수 이름>`이다. 앱은 `supabase.functions.invoke("check-attendance", …)`·`supabase.functions.invoke("complete-signup", …)`·`supabase.functions.invoke("join-trainer-link", …)`·`supabase.functions.invoke("set-fixed-schedule", …)`·`supabase.functions.invoke("manage-session", …)`·`supabase.functions.invoke("create-video-upload", …)`·`supabase.functions.invoke("video-playback", …)`·`supabase.functions.invoke("open-direct-chat", …)`·`supabase.functions.invoke("send-message", …)`·`supabase.functions.invoke("register-push-token", …)`·`supabase.functions.invoke("unregister-push-token", …)`·`supabase.functions.invoke("send-pending-pushes")`로 부른다. `mux-webhook`은 앱이 부르지 않고 Mux가 부른다.
- `mux-webhook`·`scheduled-pushes`·`purge-expired`는 레포 루트에서 배포해야 `supabase/config.toml`의 `verify_jwt = false`가 적용된다. 배포 뒤 대시보드 → Edge Functions → 그 함수 → Details에서 "Enforce JWT verification"이 꺼져 있는지 본다. 켜져 있으면 플래그를 붙여 다시 배포하지 말고 팀장에게 알린다. 다른 열두 함수는 켜져 있어야 한다.
- 다시 배포하면 같은 이름의 함수가 새 코드로 바뀐다(DB는 바뀌지 않는다).

### Mux 연결 (#76)

테스트 프로젝트에는 Mux **Development** 환경을 쓴다(docs/tech-stack.md 3.3). 비밀값은 Mux 대시보드에서 만들어 Supabase 대시보드에만 붙여 넣는다. 명령 인자·파일·이슈·채팅에 적지 않는다. 이 순서대로 한다.

1. 마이그레이션 `20261212090000_video_upload_checks.sql`을 올린다(위 "테스트 프로젝트에 올리기").
2. 위 "순서"대로 `create-video-upload`, `video-playback`, `mux-webhook`을 배포하고 `mux-webhook`의 JWT 검사가 꺼졌는지 본다. 웹훅 주소가 있어야 Mux에 웹훅을 만들 수 있으므로 비밀값보다 먼저 배포한다.
3. Mux 대시보드(Development 환경) → Settings → Access Tokens에서 Mux Video 읽기·쓰기 권한 토큰을 만든다. Token ID → `MUX_TOKEN_ID`, Secret Key → `MUX_TOKEN_SECRET`.
4. Mux 대시보드 → Settings → Signing Keys에서 Video용 서명 키를 만든다. Key ID → `MUX_SIGNING_KEY_ID`, Base64로 된 private key → `MUX_SIGNING_PRIVATE_KEY`(Mux가 준 글자 그대로, 풀지 않는다).
5. Mux 대시보드 → Settings → Webhooks에서 Development 환경에 웹훅을 만든다. 주소는 `https://lzymeasuarakudsbsvpt.supabase.co/functions/v1/mux-webhook`. 만든 웹훅의 Signing Secret → `MUX_WEBHOOK_SECRET`.
6. Supabase 대시보드 → 테스트 프로젝트(`/project/lzymeasuarakudsbsvpt`) → Edge Functions → Secrets에 위 5개 이름과 값을 넣는다. 함수가 요청마다 읽으므로 다시 배포하지 않아도 된다.
7. 확인: 앱에서 영상을 올린 뒤(#76 2부 화면) Mux 대시보드 → Webhooks의 전송 기록이 200인지, `videos` 행이 `ready`가 됐는지 본다. 401이면 `MUX_WEBHOOK_SECRET`이 다르거나 서명 시각이 5분 넘게 어긋난 것, 503이면 비밀값이 빠진 것이다. 값은 팀장에게 보내지 말고 상태 코드만 알린다.

### Expo 푸시 연결 (#85)

원격 푸시는 PM 준비(EAS 프로젝트·접근 토큰, APNs·FCM 자격 증명, 개발용 빌드, `docs/tech-stack.md` 3.6)가 끝난 뒤에만 실제 기기에서 확인할 수 있다. 그 전에는 비밀값을 넣지 않아도 된다(함수는 푸시를 건너뛰고 원래 작업만 한다).

1. 마이그레이션 `20261215090000_push_notifications.sql`을 올린다(위 "테스트 프로젝트에 올리기").
2. 위 "순서"대로 `register-push-token`, `unregister-push-token`, `send-pending-pushes`를 배포하고 `check-attendance`, `set-fixed-schedule`, `send-message`를 다시 배포한다.
3. Expo 대시보드(expo.dev) → 계정 설정 → Access Tokens에서 접근 토큰을 만든다. 프로젝트 설정에서 "향상된 푸시 보안"(Enhanced Security for Push Notifications)을 켠다.
4. Supabase 대시보드 → 테스트 프로젝트(`/project/lzymeasuarakudsbsvpt`) → Edge Functions → Secrets에 이름 `EXPO_ACCESS_TOKEN`, 값은 그 접근 토큰을 넣는다. 함수가 요청마다 읽으므로 다시 배포하지 않아도 된다.
5. 확인: 개발용 빌드 앱에서 로그인한 뒤 `push_tokens`에 그 사용자 줄이 생겼는지, 숙제를 내거나 출결을 기록한 뒤 `notification_pushes`에 줄이 생기고 기기에 알림이 왔는지 본다. `send-pending-pushes`가 503이면 비밀값이 빠진 것이다. 값은 팀장에게 보내지 말고 상태 코드만 알린다.

### 앱 안 탈퇴 (#169)

탈퇴 처리는 서버 함수 `delete-account` 하나가 한다(`docs/erd.md` 2장 "탈퇴 처리", `docs/tech-stack.md` 3.12). 이 순서대로 한다.

1. 마이그레이션 `20261222090000_account_withdrawal.sql`을 올린다(위 "테스트 프로젝트에 올리기"). 수강권 종료 이유 `withdrawn`을 더하고, 탈퇴한 트레이너를 트레이너 찾기·프로필(S-20·S-01)에서 숨긴다. 함수가 `withdrawn`을 쓰므로 함수보다 먼저 올린다.
2. 위 "순서"대로 `delete-account`를 배포한다. JWT 검사는 켜진 채로 둔다.
3. 그다음 앱을 새 버전(#169)으로 바꾼다. 앱의 [탈퇴하기]가 이 함수를 부른다.
4. 애플 토큰 취소 비밀값은 Apple 개발자 계정이 생긴 뒤에 넣는다(그 전에는 넣지 않아도 탈퇴는 된다). Apple Developer → Certificates, Identifiers & Profiles → Keys에서 Sign in with Apple을 켠 키를 만들고(.p8 내려받기), Edge Functions → Secrets에 `APPLE_TEAM_ID`(팀 ID), `APPLE_KEY_ID`(키 ID), `APPLE_PRIVATE_KEY`(.p8 파일 내용 전체)를 넣는다. 셋 중 하나라도 없으면 취소를 건너뛴다. Expo Go(`host.exp.Exponent`)로 받은 코드는 `com.bbak.vocals`로 교환되지 않아 취소가 실패하고 로그에 이유만 남는다(탈퇴는 된다).
5. 확인(SQL 편집기): 테스트 계정으로 탈퇴한 뒤 그 사용자의 `public.users.status`가 `withdrawn`이고 `public.user_account_records`의 `withdrawn_at`·`purge_after`가 채워졌는지 본다. 같은 계정으로 다시 로그인하면 "탈퇴한 계정이에요" 화면이 나온다. 탈퇴한 계정은 되살리지 않는다(데모 계정은 `ops/` 정리 SQL로 다시 준비한다).

### 예약 푸시 (#149)

출결 미체크 알림(ATT-04)과, 앱이 `send-pending-pushes`를 부르지 못해 빠진 푸시를 보내는 예약 작업이다(`docs/tech-stack.md` 3.6, `docs/decisions.md` 2026-12-21). pg_cron이 5분마다 pg_net으로 `scheduled-pushes`를 부르고, 판단은 함수가 한다. pg_cron·pg_net·Vault·작업은 마이그레이션에 없다. 테스트 프로젝트에서만 아래 SQL로 켠다(운영 DB는 승인 항목으로 따로 묻는다).

- 켜는 파일 `supabase/test-project/scheduled-pushes-on.sql`, 끄는 파일 `supabase/test-project/scheduled-pushes-off.sql`
- 함수 비밀값: `CRON_SECRET`(예약 작업이 보내는 값과 같은 값), `EXPO_ACCESS_TOKEN`(#85에서 넣은 것 그대로). `CRON_SECRET`이 없으면 함수는 503 `not_configured`이고 아무것도 만들지 않는다. `EXPO_ACCESS_TOKEN`이 없으면 알림 행만 만들고 보내지 않는다.
- 비밀값은 파일·명령 인자·이슈·채팅에 적지 않는다(`supabase secrets set`도 쓰지 않는다). 대시보드 Secrets 화면과 SQL Editor에만 붙여 넣고, SQL Editor에 쓴 두 줄은 실행 뒤 지운다(쿼리를 저장하지 않는다).

순서(테스트 프로젝트만):

1. 대시보드 → 테스트 프로젝트 → Database → Extensions에서 `pg_cron`, `pg_net`을 켠다.
2. 마이그레이션 `20261221120000_attendance_unchecked_notification.sql`(같은 회차의 `attendance_unchecked` 한 줄 고유 인덱스)을 올린다(위 "테스트 프로젝트에 올리기").
3. 위 "순서"대로 `scheduled-pushes`를 배포하고 "Enforce JWT verification"이 꺼졌는지 본다.
4. 비밀값을 만든다: 자기 컴퓨터 터미널에서 `openssl rand -hex 32`를 실행해 나온 64자를 복사한다. 대시보드 → Edge Functions → Secrets에 이름 `CRON_SECRET`, 값은 그 글자를 넣는다. 함수가 요청마다 읽으므로 다시 배포하지 않아도 된다.
5. 대시보드 → SQL Editor에서 새 쿼리를 열고, 맨 앞에 아래 두 줄을 쓴 뒤(꺾쇠 자리를 채운다) 그 아래에 `scheduled-pushes-on.sql` 내용을 **전부** 붙여 넣고 한 번에 Run 한다. 두 줄과 파일이 한 번의 Run(한 트랜잭션)에 있어야 `set local` 값이 읽힌다. 일부만 골라 실행하면 입력이 없다며 멈춘다(아무것도 바뀌지 않는다).

   ```sql
   set local vocals.scheduled_pushes_url = 'https://<프로젝트 ref>.supabase.co/functions/v1/scheduled-pushes'; -- 함수 주소
   set local vocals.cron_secret = '<4에서 만든 값>'; -- CRON_SECRET과 같은 값
   ```

   - `<프로젝트 ref>`는 위 "서버 함수 배포"의 테스트 프로젝트 ref다.
   - 결과가 `vocals-scheduled-pushes`, `*/5 * * * *` 한 줄이면 됐다. 다시 실행해도 작업과 Vault 비밀은 하나씩이다(값만 바뀐다). `CRON_SECRET`을 바꿨으면 5를 새 값으로 다시 실행한다.
   - "Extensions" 안내와 함께 멈추면 1을 하지 않은 것이다. 입력 두 줄 안내와 함께 멈추면 두 줄이 빠졌거나 비었다.

6. 확인(5분쯤 뒤):

   ```sql
   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
   select status_code from net._http_response order by created desc limit 5;
   ```

   `cron.job_run_details`의 `status`가 `succeeded`이고 `net._http_response`의 `status_code`가 200이면 된다. 401이면 `CRON_SECRET`과 5의 값이 다른 것, 503이면 `CRON_SECRET`이 빠진 것, 404면 함수 주소가 틀렸거나 배포되지 않은 것이다. 값은 팀장에게 보내지 말고 상태 코드만 알린다.

7. 끄기: SQL Editor에서 `scheduled-pushes-off.sql` 내용을 전부 붙여 넣고 Run 한다. 작업과 Vault 비밀 두 개를 지운다. 이미 없어도 오류 없이 끝난다. 확장·함수·`CRON_SECRET`·만든 알림 행은 그대로다.

- 실기기 푸시 확인은 개발용 빌드 뒤에 한다(위 "Expo 푸시 연결 (#85)"). 그 전에도 6의 상태 코드와 `notifications`의 `attendance_unchecked` 줄로 동작을 볼 수 있다.

### 보관 기간 뒤 삭제 배치 (#172)

탈퇴하고 삭제일(`purge_after`)이 지난 계정과 영상을 실제로 지우는 예약 작업이다(`docs/erd.md` 2장 "보관 기간 뒤 삭제 배치"·5장 "보관 기한", `docs/tech-stack.md` 3.2). pg_cron이 매일 04:00(KST, cron은 UTC `0 19 * * *`) pg_net으로 `purge-expired`를 부르고, 판단은 함수가 한다. **지운 것은 되돌릴 수 없다.** pg_cron·pg_net·Vault·작업은 마이그레이션에 없다. 테스트 프로젝트에서만 아래 SQL로 켠다(운영 DB는 운영 프로젝트를 만들 때 PM 승인 뒤에 같은 순서로, 삭제일 앞당기기는 빼고 한다).

- 켜는 파일 `supabase/test-project/purge-expired-on.sql`, 끄는 파일 `supabase/test-project/purge-expired-off.sql`, 확인용 삭제일 앞당기기 `supabase/test-project/purge-expired-backdate.sql`
- 함수 비밀값: `CRON_SECRET`(#149에서 넣은 것과 같은 값), `MUX_TOKEN_ID`·`MUX_TOKEN_SECRET`(#76에서 넣은 것 그대로, Mux Video 읽기·쓰기 권한). 새로 넣을 비밀값은 없다. 셋 중 하나라도 없으면 함수는 503 `not_configured`이고 아무것도 지우지 않는다. Storage·Auth 관리 API는 Supabase가 함수에 넣어 주는 서비스 롤 키로 부른다.
- 비밀값은 파일·명령 인자·이슈·채팅에 적지 않는다. SQL Editor에 쓴 입력 줄은 실행 뒤 지운다(쿼리를 저장하지 않는다).
- 결제·환불 행이 이어진 탈퇴 계정은 건너뛴다(그 사람의 영상도 탈퇴 규칙으로는 지우지 않는다). 운영자 계정은 대상이 아니다.

순서(테스트 프로젝트만):

1. `pg_cron`·`pg_net`이 켜져 있는지 본다(#149 "예약 푸시" 1에서 켬).
2. 마이그레이션 `20261222120000_purge_done_columns.sql`(`user_account_records.purged_at`, `videos.purged_at`)을 올린다(위 "테스트 프로젝트에 올리기"). 함수가 이 컬럼을 쓰므로 함수보다 먼저 올린다. 앞의 `20261222090000_account_withdrawal.sql`(#169)이 먼저 올라가 있어야 한다.
3. 위 "순서"대로 `purge-expired`를 배포하고 대시보드 → Edge Functions → `purge-expired` → Details에서 "Enforce JWT verification"이 꺼졌는지 본다.
4. 대시보드 → Edge Functions → Secrets에 `CRON_SECRET`·`MUX_TOKEN_ID`·`MUX_TOKEN_SECRET`이 있는지 이름만 본다(값은 그대로 둔다).
5. 대시보드 → SQL Editor에서 새 쿼리를 열고, 맨 앞에 아래 두 줄을 쓴 뒤(꺾쇠 자리를 채운다) 그 아래에 `purge-expired-on.sql` 내용을 **전부** 붙여 넣고 한 번에 Run 한다. 두 줄과 파일이 한 번의 Run에 있어야 `set local` 값이 읽힌다.

   ```sql
   set local vocals.purge_expired_url = 'https://<프로젝트 ref>.supabase.co/functions/v1/purge-expired'; -- 함수 주소
   set local vocals.cron_secret = '<CRON_SECRET 값>'; -- 함수 비밀값 CRON_SECRET과 같은 값(#149 5와 같은 값)
   ```

   - 결과가 `vocals-purge-expired`, `0 19 * * *` 한 줄이면 됐다. 다시 실행해도 작업과 Vault 비밀은 하나씩이다(값만 바뀐다). 예약 푸시(#149)의 작업·Vault 비밀은 건드리지 않는다.
   - "Extensions" 안내와 함께 멈추면 1을 하지 않은 것이다. 입력 두 줄 안내와 함께 멈추면 두 줄이 빠졌거나 비었다.

6. 확인(선택, 되돌릴 수 없는 삭제): 지워도 되는 테스트 계정 하나로 앱에서 탈퇴한 뒤, SQL Editor에서 맨 앞에 아래 한 줄을 쓰고 그 아래에 `purge-expired-backdate.sql` 내용을 전부 붙여 Run 한다. 그 계정과 그 사람이 올린 영상의 삭제일만 지금보다 이르게 바뀌고, 실제 삭제는 다음 04:00 실행이 한다. 탈퇴하지 않은 계정·운영자·기록 행이 없는 계정이면 아무것도 바꾸지 않고 멈춘다.

   ```sql
   set local vocals.purge_backdate_user_id = '<지워도 되는 탈퇴 계정의 사용자 id>'; -- 탈퇴한 테스트 계정 하나
   ```

   다음 실행 뒤:

   ```sql
   select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
   select status_code, content from net._http_response order by created desc limit 5;
   select purged_at from public.user_account_records where user_id = '<그 사용자 id>';
   ```

   `net._http_response`의 `status_code`가 200이고 `content`의 `accounts.purged`가 1 이상, 그 계정의 `purged_at`이 채워졌으면 된다. 응답에는 건수만 있다(`failures`는 단계별 실패 수). 401이면 `CRON_SECRET`과 5의 값이 다른 것, 503이면 비밀값이 빠진 것, 404면 함수 주소가 틀렸거나 배포되지 않은 것이다. `purged_at`이 비어 있고 실패 수가 있으면 다음 실행에서 처음부터 다시 한다. 값은 팀장에게 보내지 말고 상태 코드와 건수만 알린다.

7. 끄기: SQL Editor에서 `purge-expired-off.sql` 내용을 전부 붙여 넣고 Run 한다. 이 배치의 작업과 Vault 비밀 두 개만 지운다. 이미 없어도 오류 없이 끝난다. 확장·함수·비밀값·예약 푸시·이미 지운 데이터는 그대로다.

- `purge-expired-backdate.sql`은 운영 DB에 쓰지 않는다. `supabase/ops/`에도 두지 않는다.

### 웹 앱 CORS (#192)

웹 앱(브라우저)이 서버 함수를 부르려면 함수가 사전 요청(OPTIONS)에 답하고 허용한 웹 주소에만 CORS 헤더를 붙여야 한다(`docs/tech-stack.md` 3.13, 팀장 결정 T2). 앱(iOS·Android)은 브라우저가 아니라 이 설정과 관계없이 그대로 동작한다.

- 비밀값 이름: `CORS_ALLOWED_ORIGINS`. 값은 쉼표로 나눈 웹 주소(출처) 목록이다. 출처는 `https://`부터 호스트(포트가 있으면 포트)까지이고 끝에 `/`·경로를 붙이지 않는다.
  - 테스트 프로젝트 예: `https://<웹 주소>,http://localhost:8081`(뒤의 것은 로컬 웹 개발 서버 `expo start --web`). 운영 프로젝트(생기면)에는 배포한 웹 주소만 넣는다.
  - 요청의 출처가 목록의 한 항목과 글자 그대로 같을 때만 연다. `https://www.<주소>`와 `https://<주소>`는 다른 출처라 둘 다 쓰면 둘 다 적는다. `*`는 적어도 쓰지 않는다(누구에게나 열지 않는다).
  - 비밀값이 없거나 비면 어떤 웹 주소에도 열지 않는다(웹 앱의 가입·영상·채팅 등 서버 함수 호출이 모두 실패한다).
- 읽는 함수(사용자가 부르는 열두 개): `complete-signup`, `create-video-upload`, `video-playback`, `join-trainer-link`, `open-direct-chat`, `send-message`, `manage-session`, `set-fixed-schedule`, `check-attendance`, `delete-account`, `register-push-token`, `unregister-push-token`. 공통 코드는 `functions/_shared/cors.ts`다. 서버끼리 부르는 `mux-webhook`·`scheduled-pushes`·`purge-expired`·`send-pending-pushes`에는 CORS를 붙이지 않는다.

1. 위 "순서"대로 열두 함수를 다시 배포한다. JWT 검사는 켜진 채로 둔다.
2. Supabase 대시보드 → 테스트 프로젝트(`/project/lzymeasuarakudsbsvpt`) → Edge Functions → Secrets에 이름 `CORS_ALLOWED_ORIGINS`, 값은 위 목록을 넣는다. 함수가 요청마다 읽으므로 다시 배포하지 않아도 된다. 웹 주소가 바뀌면 이 값만 고친다.
3. Authentication → URL Configuration → Redirect URLs에 `https://<웹 주소>/auth/callback`과 `http://localhost:8081/auth/callback`을 더한다(웹 카카오 로그인이 돌아올 주소, `docs/tech-stack.md` 3.13). 기존 `vocals://auth/callback`·Expo Go 주소는 그대로 둔다. 카카오 디벨로퍼스의 Redirect URI는 바꾸지 않는다.
4. 확인: 웹 앱에서 로그인한 뒤 가입(C-05)을 마치거나, 브라우저 개발자 도구 → Network에서 함수 호출의 OPTIONS가 204이고 응답 헤더에 `Access-Control-Allow-Origin: <웹 주소>`가 있는지 본다. CORS 오류가 나면 비밀값의 출처가 주소창의 출처와 글자 그대로 같은지(끝 `/`, `www`, 포트) 본다.

### 실패하면

- 다시 시도하거나 다른 플래그를 붙이지 않는다. 함수 코드·`deno.json`·`config.toml`을 고치지 않는다.
- 실패한 명령과 오류 메시지 전체를 팀장에게 보낸다(토큰·비밀번호는 빼고). 특히 `packages/shared`를 가져오지 못한다는 오류, 앱에서 부를 때 게이트웨이가 401(`Invalid JWT`)을 돌려주는 경우는 그대로 알린다.

### 하지 말 것

- 운영 프로젝트(생기면)나 다른 프로젝트에 배포하기. `--project-ref`를 빼고 배포하지 않는다.
- `--no-verify-jwt` 붙이기, 대시보드에서 "Enforce JWT verification" 끄기: 로그인하지 않은 요청도 함수까지 들어온다. 예외는 `mux-webhook`·`scheduled-pushes`·`purge-expired` 셋이고, 플래그가 아니라 `config.toml`로만 끈다.
- `supabase secrets set`으로 비밀 값 넣기(명령 기록에 값이 남는다. Mux·Expo 비밀값은 위 "Mux 연결 (#76)"·"Expo 푸시 연결 (#85)"처럼 대시보드 Secrets 화면에 넣는다), 대시보드 함수 편집기에서 코드를 직접 고치기. 코드는 레포 PR로만 바꾼다.
- Mux 웹훅 주소를 다른 프로젝트 함수로 바꾸기, Mux Production 환경 키를 테스트 프로젝트에 넣기.
- `supabase functions delete`, `supabase config push`

## 테스트 프로젝트 더미 데이터

실기기(Expo Go)에서 첫 흐름 화면(트레이너 찾기 → 프로필, 학생 홈, 숙제 목록·상세)을 테스트 프로젝트에 붙여 보기 위한 더미 데이터다(팀장 결정 2026-11-30, 이슈 #63). PM이 직접 적용한다. 에이전트와 CI는 원격 DB에 적용하지 않는다.

- 학생 모드(#63): 넣는 파일 `supabase/test-project/dummy-data.sql`, 지우는 파일 `supabase/test-project/dummy-data-cleanup.sql`
- 트레이너 모드(#71): 넣는 파일 `supabase/test-project/trainer-mode.sql`, 지우는 파일 `supabase/test-project/trainer-mode-cleanup.sql` (아래 "트레이너 모드")
- pending 트레이너 모드(#79): 넣는 파일 `supabase/test-project/trainer-pending-mode.sql`, 지우는 파일 `supabase/test-project/trainer-pending-mode-cleanup.sql` (아래 "가입 심사 모드")
- rejected 트레이너 모드(#79): 넣는 파일 `supabase/test-project/trainer-rejected-mode.sql`, 지우는 파일 `supabase/test-project/trainer-rejected-mode-cleanup.sql` (아래 "가입 심사 모드")
- 가입 중(#79): 어느 모드도 넣지 않은 상태다(auth 사용자·카카오 로그인만 있고 `users` 행이 없음). 앱은 로그인 뒤 C-04(역할 선택)로 간다. 넣었던 모드의 cleanup 파일을 적용하면 이 상태로 돌아간다.
- 앱에서 가입한 뒤 되돌리기(#107): 모드 파일 없이 앱에서 학생·트레이너로 가입했으면 `supabase/test-project/app-signup-cleanup.sql`로 가입 중으로 돌아간다 (아래 "앱에서 가입한 뒤 되돌리기")
- 앱에서 가입한 트레이너 승인(#122): 앱에서 트레이너로 가입하고 T-03에서 이름·지역을 채운 PM을 `supabase/test-project/app-signup-trainer-approve.sql`로 승인한다 (아래 "앱에서 가입한 트레이너 승인하기")
- PM 트레이너 파일럿 지정(#124): 승인된 PM 트레이너(앱 가입 승인 PM 또는 트레이너 모드 PM)의 `is_pilot`만 켜는 파일 `supabase/test-project/trainer-pilot-on.sql`. 해제 전용 파일은 없고 그 PM의 cleanup 파일로 되돌린다 (아래 "두 사람 테스트")
- PM 카카오 계정은 **한 번에 한 역할**이다(AUTH-02, 팀장 결정 2026-12-08). 모드는 cleanup 파일로 오간다.
- "원격에 seed는 넣지 않는다"(2026-11-23)는 `seed.sql`에 대해 그대로다. **원격에 넣는 더미는 이 모드 파일들뿐이다.** `seed.sql`은 넣지 않는다.

### 넣는 것

- 가짜 트레이너 8명: 목록 트레이너 6명(지역 4곳, 가장 싼 1회당 가격이 가격대 구간마다 있고 경계값 30,000·50,000·70,000 포함, 후기 수 0~5개), `listed = false` 1명, `pending` 1명. 1:1·그룹, 정기권·일회권, 나누어떨어지지 않는 정기권, 판매 중지 상품
- 가짜 후기 학생 6명과 후기 16개(가린 후기 1개, 답글 1개). 후기마다 그 학생의 수강권·출석 회차가 있다
- PM의 카카오 계정을 학생으로 연결: `users` 행(닉네임 "노래하는 고래"), 가짜 트레이너 2명(한소리·윤가람)과 수강 관계·`active` 수강권(한소리는 1회 남음), 지난 회차 5개·다가오는 회차 2개, 숙제 5개(마감 임박·미제출·마감 지남·미제출·제출됨), 제출 2번과 텍스트·시점 피드백, 읽지 않은 `feedback_added` 알림
- 회차 시각·숙제 마감·제출 시각은 **적용한 시각 기준**이다. 며칠 지나 마감 임박이 사라지면 다시 적용한다(행이 늘지 않고 시각만 다시 맞춘다).
- 가짜 사용자는 `auth.users`에 `id`, `email`(`dummy63-user-…@example.test`) 두 컬럼만 넣는다(identity가 없어 로그인할 수 없다). 개인정보 행(`user_private_profiles` 등)은 만들지 않는다. 처음 적용할 때 `auth.users`에서 오류가 나면 오류 메시지 전체를 팀장에게 보낸다.
- PM의 실명·전화번호·카카오 프로필 값은 읽거나 복사하지 않는다. PM의 auth 사용자 id는 파일에 적혀 있지 않다. 파일이 `auth.identities`에서 카카오로 로그인한 사용자를 찾아, **정확히 1명일 때만** 그 사람으로 넣는다. 0명·2명 이상이면 아무것도 넣지 않고 "지금 n명" 오류로 멈춘다.
- 파일 전체가 한 번에 실행되어 중간에 실패하면 아무것도 남지 않는다. 결제(`payments`)·수수료율·회차 금액은 넣지 않는다(결제·정산 금액 계산이 아니다).
- 더미 행의 id는 모두 `00000000-0000-4063-a`로 시작한다.

### 적용 전에 확인할 것

1. 대상이 테스트 프로젝트 `vocals-test`(ref `lzymeasuarakudsbsvpt`)인지 확인한다. 대시보드 주소(`/project/lzymeasuarakudsbsvpt/…`)나 연결 문자열의 ref를 본다. 운영 프로젝트(생기면)에는 절대 적용하지 않는다.
2. 마이그레이션이 모두 올라가 있어야 한다(위 "테스트 프로젝트에 올리기"). `supabase migration list --remote`에서 Local과 Remote 칸이 모두 채워졌는지 본다. 빠진 것이 있으면 먼저 `db push`한다.
3. PM이 앱(Expo Go)에서 카카오로 한 번 로그인해 둔다(C-04 역할 선택 화면까지, 가입은 끝내지 않는다). 그래야 `auth.identities`에 카카오 사용자가 생긴다.

### 넣기 — SQL 편집기

1. 대시보드 → 테스트 프로젝트 → SQL 편집기(SQL Editor) → New query
2. `supabase/test-project/dummy-data.sql` 내용을 **전부** 붙여 넣고 Run. "Success. No rows returned"면 끝이다.
3. 앱을 다시 켜면(또는 로그아웃 뒤 다시 로그인) 학생 홈(S-04)이 보인다.

### 넣기 — CLI(psql)

연결 문자열은 대시보드 → Connect → Session pooler의 URI다. 비밀번호 부분은 빼고 쓰고, psql이 물을 때 터미널에만 입력한다(명령·파일·채팅에 적지 않는다). 레포 루트에서 실행한다.

```sh
psql "postgresql://postgres.lzymeasuarakudsbsvpt@<Session pooler 호스트>:5432/postgres" \
  -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/dummy-data.sql
```

### 카카오 사용자가 2명 이상일 때

"카카오 로그인 사용자가 정확히 1명이어야 한다(지금 2명)" 오류가 나면, 더미를 붙일 사람의 auth 사용자 id를 대시보드 → Authentication → Users에서 찾아 **파일 맨 앞에** 아래 한 줄을 붙여 함께 실행한다(id는 파일에 저장하지 않는다).

```sql
set local vocals.dummy_pm_user_id = '<더미를 붙일 사람의 auth 사용자 id>';
```

- SQL 편집기: 새 쿼리 첫 줄에 이 줄을 쓰고, 그 아래에 파일 내용을 붙여 넣어 한 번에 Run.
- psql: `( echo "set local vocals.dummy_pm_user_id = '<id>';"; cat supabase/test-project/dummy-data.sql ) | psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction`
- `set local`은 같은 실행 안에서만 쓰이고 끝나면 사라진다. 따로 실행하면 쓰이지 않는다.

### 지우기

더미 행과 PM의 `users` 행만 지운다. 트리거가 만든 더미 숙제·피드백 알림, PM이 받은 알림과 그 푸시 표시(`notification_pushes`), 앱에서 등록한 더미 사용자·PM의 기기 토큰(`push_tokens`, #85)도 지운다. PM의 auth 사용자·카카오 로그인은 남는다. 지우면 PM 계정은 로그인 뒤 가입 중(C-04 역할 선택)으로 돌아간다. 지역 행은 남긴다.

```sh
# SQL 편집기: supabase/test-project/dummy-data-cleanup.sql 내용을 전부 붙여 넣고 Run
# psql:
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/dummy-data-cleanup.sql
```

### 트레이너 모드 (#71)

실기기에서 트레이너 화면(T-06 등)을 볼 때 PM 카카오 계정을 트레이너로 만든다(팀장 결정 2026-12-08). 적용 전 확인·SQL 편집기·psql·카카오 사용자 2명일 때(`set local` 한 줄)는 학생 모드와 같고, 파일 이름만 `trainer-mode.sql`로 바꾼다.

- 넣는 것
  - PM을 트레이너로 만든다: `users` role `trainer`, 고정 더미 이름 "테스트 트레이너"의 `approved`·`listed = false` 프로필.
  - 가짜 학생 7명(로그인 불가): 1:1 `active` 1명, 그룹 반 3명(1명은 다음 그룹 회차를 사전 취소), `waiting_schedule` 1명, 남은 횟수 2회·1회인 1:1 수강권 학생 각 1명(#73).
  - 남은 횟수 2회·1회 수강권에는 시작이 지난 미체크 회차가 있다. T-13(출결 체크)으로 기록하면 1회 남음 알림 행(`ticket_one_left`)과 횟수 소진(`ended`·`used_up`)을 볼 수 있다(서버 함수 `check-attendance`가 배포되어 있어야 한다, 위 "서버 함수 배포").
  - 차감된 참여 행의 회차 금액(`session_amount`)은 `sessionAmount`로 계산한 값이다(#73). #71 때 적용한 테스트 프로젝트에 다시 적용하면 비어 있던 금액만 채운다.
  - 가짜 학생에게 명백한 가짜 본인인증 값(이름 `테스트학생n`, 전화 `010-0000-000n`)을 넣는다(팀장 결정 8).
  - 회차: 지난 체크됨·지난 미체크·오늘 끝난 미체크·오늘 남은·다가오는·취소.
  - 1:1 `active` 학생(테스트학생1)의 고정 일정 요일·시각 1줄(`fixed_schedule_slots`, #107). T-08 버튼이 [일정 수정]이고 T-09가 지금 일정을 채워 연다. 요일은 다가오는 회차(적용일+2일, 오후 7:00)의 요일이고, 그날이 수요일이면 목요일이다(Maestro 일정 수정 흐름이 수요일로 바꾼다).
  - 숙제: 새 숙제 제출(피드백 없음, 더미 연습 영상)과 미제출.
- 시각은 적용한 때 기준이다. 오늘 끝난 회차는 이번 정시 2시간 전, 오늘 남은 회차는 2시간 뒤다. 밤 22시 이후나 새벽 3시 전에 적용하면 둘 중 하나가 다른 날이 된다. 다시 적용하면(행은 늘지 않는다) 시각을 다시 맞춘다.
- PM의 개인정보 행·사업자 정보 행은 만들지 않는다. 더미 행 id는 모두 `00000000-0000-4071-b`로 시작한다.
- PM이 학생 모드(#63)일 때 적용하면 아무것도 넣지 않고 "먼저 dummy-data-cleanup.sql" 오류로 멈춘다. pending·rejected 트레이너 모드(#79)일 때도 멈춘다. 반대로 트레이너 모드일 때 `dummy-data.sql`을 적용해도 멈춘다.

```sh
# 트레이너 모드 넣기(psql). SQL 편집기는 파일 내용을 전부 붙여 넣고 Run
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/trainer-mode.sql
# 트레이너 모드 지우기: PM은 가입 중(C-04)으로 돌아가고 auth 사용자·카카오 로그인은 남는다
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/trainer-mode-cleanup.sql
```

- 숙제 대상 연결 뒤 트리거가 가짜 학생에게 `homework_created` 알림을 만든다(#85). cleanup은 가짜 학생·PM의 알림과 그 푸시 표시, 앱에서 등록한 PM의 기기 토큰도 지운다.
- cleanup은 트레이너 모드에서 앱으로 만든 행도 지운다(#107): 출결 기록(T-13), 코멘트(T-18), 숙제·대상·예시 영상 연결(T-15), 일정 수정(T-09)이 만든 새 고정 일정·회차·참여 행, 알림, 채팅, 기기 토큰. 그래서 Maestro `trainer-writes/` 흐름을 돌린 뒤에도 cleanup → `trainer-mode.sql`로 처음 상태로 돌아간다. 더미·PM과 상관없는 사용자의 행은 남긴다. 그래도 cleanup이 오류로 멈추면 오류 메시지 전체를 팀장에게 보낸다(사용자 id는 빼고).

### 가입 심사 모드 (#79)

실기기에서 트레이너 가입 직후 화면(T-02 승인 대기, T-02 거절 상태, T-03 프로필 편집)을 볼 때 PM 카카오 계정을 가입 신청한 트레이너로 만든다(이슈 #79 D3). 적용 전 확인·SQL 편집기·psql·카카오 사용자 2명일 때(`set local` 한 줄)는 학생 모드와 같고, 파일 이름만 바꾼다. 앱에서 직접 가입(C-04 → C-05 → T-01)해도 같은 모양이 된다. 그때는 `complete-signup` 함수와 이슈 #79 마이그레이션이 올라가 있어야 한다.

- 넣는 것: 가입 서버 함수(`complete-signup`)가 트레이너 가입 때 만드는 것과 같은 모양이다. `users`(role `trainer`, 고정 닉네임 "테스트트레이너"), `user_account_records`(`identity_key` 비움), `trainer_profiles`(`is_pilot = false`, `listed = true`, `approved_at` 비움, 이름·지역 등 프로필 내용 비움), `trainer_business_profiles`(`individual`, 정산 칸 비움).
  - `trainer-pending-mode.sql`: 승인 상태 `pending`(고정 더미 링크 `dummy79-pending`). 앱은 T-02 "운영자 확인 중"을 보여 준다.
  - `trainer-rejected-mode.sql`: 승인 상태 `rejected`(고정 더미 링크 `dummy79-rejected`). 앱은 T-02 거절 상태(안내·문의처·로그아웃)를 보여 준다.
- PM의 개인정보 행, 가짜 학생·상품·수강은 넣지 않는다. 다시 적용해도 행이 늘지 않는다.
- 지우는 파일은 고정 더미 링크로 PM 행만 찾아 지운다(T-03에서 고친 장르, 앱에서 등록한 기기 토큰(#85) 포함). 앱으로 가입한 다른 pending·rejected 트레이너는 남는다. PM의 auth 사용자·카카오 로그인은 남아 가입 중(C-04)으로 돌아간다.
- PM이 다른 모드일 때 넣는 파일을 적용하면 아무것도 넣지 않고 멈춘다. 먼저 그 모드의 cleanup 파일을 적용한다.

```sh
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/trainer-pending-mode.sql
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/trainer-pending-mode-cleanup.sql
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/trainer-rejected-mode.sql
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/trainer-rejected-mode-cleanup.sql
```

### 앱에서 가입한 뒤 되돌리기 (#107)

모드 파일을 넣지 않고 앱에서 직접 가입했을 때(C-04 → C-05 학생 가입, C-04 → T-01 트레이너 가입 신청, Maestro `signup-student/`·`signup-trainer/`) PM 계정을 가입 중(C-04)으로 되돌린다. 모드 파일의 cleanup은 고정 더미 링크·더미 수강 관계로 PM을 찾으므로 앱으로 가입한 PM은 지우지 못한다.

- 파일: `supabase/test-project/app-signup-cleanup.sql`. 적용 전 확인·SQL 편집기·psql·카카오 사용자 2명일 때(`set local` 한 줄)는 학생 모드와 같고, 파일 이름만 바꾼다.
- 지우는 것: PM의 `users` 행과 가입 서버 함수(`complete-signup`)가 만든 `user_account_records`·`trainer_profiles`·`trainer_business_profiles`, 가입 뒤 앱에서 만든 PM의 행 전부(장르, 알림·푸시 표시·기기 토큰, 채팅, 링크로 합류한 수강 관계·수강권·고정 일정·그 1:1 회차·출결·숙제 대상·제출·영상 등). 다른 트레이너의 단체 회차·단체 채팅방은 남기고 PM의 참여 행·메시지만 지운다.
- 지우지 않는 것: PM의 auth 사용자·카카오 로그인, 다른 사용자의 `users` 행.
- 모드 파일이 들어간 상태(학생·트레이너·pending·rejected 모드)면 아무것도 지우지 않고 그 모드의 cleanup 파일 이름을 알려 주며 멈춘다. 이미 가입 중이면 아무것도 하지 않는다. 운영자 계정이면 멈춘다.

```sh
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/app-signup-cleanup.sql
```

### 앱에서 가입한 트레이너 승인하기 (#122)

실기기에서 학생 없는 트레이너 홈(T-06)과 링크 공유(T-05)를 볼 때, 앱에서 트레이너로 가입 신청한 PM 계정(T-02 "운영자 확인 중")을 승인한다. 운영 승인 파일(`supabase/ops/trainer-approve.sql`)은 테스트 프로젝트에 적용하지 않는다. 승인 규칙은 그 파일과 같다.

1. 앱(Expo Go)에서 카카오로 로그인하고 트레이너로 가입 신청한다(C-04 → T-01). T-02 "운영자 확인 중"이 보인다. 모드 파일은 넣지 않는다(가입 중에서 시작한다).
2. T-03(프로필 편집)에서 이름(활동명)과 지역을 채워 저장한다. 비어 있으면 승인하지 않는다.
3. `supabase/test-project/app-signup-trainer-approve.sql`을 적용한다. 적용 전 확인·SQL 편집기·psql·카카오 사용자 2명일 때(`set local` 한 줄)는 학생 모드와 같고, 파일 이름만 바꾼다.
4. 앱을 다시 켜면(또는 로그아웃 뒤 다시 로그인) 학생 없는 트레이너 홈(T-06)이 보인다.

```sh
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/app-signup-trainer-approve.sql
```

- 바꾸는 것: PM의 승인 상태 `pending` → `approved`뿐이다. `approved_at`은 DB 트리거가 넣는다. 링크·프로필 내용·`listed`·사업자 정보·`users` 행은 그대로다. 수강 관계·수강권·상품은 만들지 않는다.
- 파일럿 지정(`is_pilot`)은 켜지 않는다. 학생이 링크로 합류하는 흐름은 이 파일로 볼 수 없다.
- 이미 `approved`면 아무것도 바꾸지 않고 끝난다. 다시 적용해도 된다.
- 멈춤(아무것도 바뀌지 않음): 카카오 사용자 0명·2명 이상(`set local` 줄 없을 때), 가입 중(`users` 행 없음), 학생·운영자, 탈퇴, `rejected`·`suspended`, 이름·지역이 비어 있음. 모드 파일이 들어간 상태(학생·트레이너·pending·rejected 모드)면 그 모드의 cleanup 파일 이름을 알려 준다. 모드 파일의 고정 더미 트레이너는 승인하지 않는다.
- 되돌리기: 따로 파일이 없다. `app-signup-cleanup.sql`이 가입 중(C-04)으로 되돌린다. 다시 pending을 보려면 그 뒤 앱에서 다시 가입한다.

### 두 사람 테스트 (#124)

카카오 계정 하나로 트레이너(PM 카카오 계정)와 학생(대시보드로 만든 더미 이메일 계정) 두 사람이 링크 합류·숙제·채팅을 주고받는 순서다(팀장 결정 2026-12-14, #124). 앱의 이메일 로그인은 개발 모드(Expo Go) 전용이다(C-02, `apps/mobile/README.md` 6단계).

1. (처음 한 번) 대시보드 → 테스트 프로젝트 `vocals-test` → Authentication → Sign In / Providers → Email을 켠다. "Confirm email"은 켠 채로 둔다. 운영 프로젝트(생기면)에는 켜지 않는다.
2. (처음 한 번) Authentication → Users → Add user → Create new user: 실제 사람이 아닌 예약 도메인 주소(`…@example.com`처럼)와 비밀번호를 넣고 **Auto Confirm User**를 체크한다. 비밀번호는 대시보드와 앱 입력 칸에만 입력한다(파일·채팅·명령·이슈에 적지 않는다). 이 계정은 `auth.identities`의 공급자가 이메일이라 모드 파일과 이 절의 파일이 세는 "카카오 사용자 정확히 1명"에 들어가지 않는다.
3. `apps/mobile/.env`에 `EXPO_PUBLIC_DEV_EMAIL_LOGIN=true` 한 줄을 넣고 `pnpm --filter @vocals/mobile start:tunnel --clear`로 켠다. 이메일·비밀번호는 `.env`에 넣지 않는다.
4. 트레이너(PM 카카오 계정): 가입 중에서 앱으로 트레이너 가입(C-04 → C-05 → T-01) → T-03에서 이름·지역 → `app-signup-trainer-approve.sql` → `trainer-pilot-on.sql`. 또는 `trainer-mode.sql` → `trainer-pilot-on.sql`. 앱을 다시 켜고 T-05에서 링크를 복사한다.
5. 학생: 로그아웃(또는 다른 기기) → C-02 "테스트 전용 로그인(개발 모드)"에 더미 계정 이메일·비밀번호 → C-04 "학생" → C-05 닉네임 [완료] → S-05에 링크 붙여 넣기 → S-01 [시작하기] → S-03. 링크를 먼저 열었으면 S-01 [시작하기] → C-02 → C-05 → S-03이다.
6. 트레이너로 다시 로그인 → 학생 목록·T-08 → T-09 수강권 발급 → 숙제·채팅을 두 계정을 오가며 확인한다.

```sh
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/test-project/trainer-pilot-on.sql
```

- `trainer-pilot-on.sql`이 바꾸는 것: PM의 `trainer_profiles.is_pilot` false → true뿐이다. 승인 상태·`approved_at`·링크·`listed`·프로필 내용·사업자 정보·`users` 행, 다른 트레이너, 수강 관계·수강권·상품은 그대로다. 결과로 PM의 `link_slug`, `approval_status`, `is_pilot` 한 줄이 나온다. 운영 파일럿 지정 파일(`supabase/ops/pilot-on.sql`)은 테스트 프로젝트에 적용하지 않는다. 규칙(탈퇴 아님·`approved`만)은 그 파일과 같다.
- 이미 파일럿이면 아무것도 바꾸지 않고 끝난다. 다시 적용해도 된다.
- 적용 전(승인됐지만 `is_pilot = false`)에는 학생이 링크로 합류하면 "파일럿이 아님"(`not_pilot`)으로 거절되고 수강 관계가 생기지 않는다.
- 멈춤(아무것도 바뀌지 않음): 카카오 사용자 0명·2명 이상(`set local` 줄 없을 때), `set local` id의 auth 사용자 없음, 가입 중(`users` 행 없음), 학생·운영자, 탈퇴, 승인 전 `pending`(`app-signup-trainer-approve.sql`을 먼저), `rejected`·`suspended`. 모드 파일이 들어간 상태(학생·pending·rejected 모드)면 그 모드의 cleanup 파일 이름을 알려 준다. 트레이너 모드(`trainer-mode.sql`) PM은 지정할 수 있다.
- 카카오 사용자가 2명 이상이면 학생 모드와 같이 파일 맨 앞에 `set local` 한 줄(PM의 auth 사용자 id)을 붙여 함께 실행한다.

되돌리기(해제 전용 파일은 없다):

- 트레이너: 앱 가입 PM은 `app-signup-cleanup.sql`, 트레이너 모드 PM은 `trainer-mode-cleanup.sql`. PM 트레이너 프로필째 지우고(학생과의 수강 관계도 지운다) 학생 `users` 행은 남긴다. cleanup 없이 `trainer-mode.sql`을 다시 적용하면 `is_pilot`은 true로 남는다(이미 있는 행은 그대로 두기 때문).
- 학생(더미 이메일 계정): 대시보드 → Authentication → Users에서 더미 계정의 auth 사용자 id를 찾아 `app-signup-cleanup.sql` 맨 앞에 아래 한 줄을 붙여 함께 실행한다. 더미 학생이 가입 중(C-04)으로 돌아가고 카카오 PM은 그대로다.

```sql
set local vocals.dummy_pm_user_id = '<더미 학생의 auth 사용자 id>';
```

- 더미 계정을 대시보드에서 지우려면 먼저 학생 되돌리기를 한다. 테스트가 끝나면 Email 공급자를 꺼도 된다.

### 모드 바꾸는 순서

지금 모드의 cleanup 파일을 먼저 적용하고(가입 중으로 돌아간다) 바꿀 모드의 넣는 파일을 적용한다.

| 지금 모드                              | 먼저 적용하는 cleanup               | 그다음 바꿀 모드의 넣는 파일                                                                  |
| -------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------- |
| 학생(#63)                              | `dummy-data-cleanup.sql`            | `trainer-mode.sql`, `trainer-pending-mode.sql`, `trainer-rejected-mode.sql` 중 하나           |
| 트레이너(#71)                          | `trainer-mode-cleanup.sql`          | `dummy-data.sql`, `trainer-pending-mode.sql`, `trainer-rejected-mode.sql` 중 하나             |
| pending 트레이너(#79)                  | `trainer-pending-mode-cleanup.sql`  | `dummy-data.sql`, `trainer-mode.sql`, `trainer-rejected-mode.sql` 중 하나                     |
| rejected 트레이너(#79)                 | `trainer-rejected-mode-cleanup.sql` | `dummy-data.sql`, `trainer-mode.sql`, `trainer-pending-mode.sql` 중 하나                      |
| 앱에서 가입함(#107)                    | `app-signup-cleanup.sql`            | 아무 모드나 하나                                                                              |
| 앱에서 가입해 승인함(#122)             | `app-signup-cleanup.sql`            | 아무 모드나 하나                                                                              |
| 앱에서 가입해 승인·파일럿 지정함(#124) | `app-signup-cleanup.sql`            | 아무 모드나 하나. 트레이너 모드에 `trainer-pilot-on.sql`을 더했으면 트레이너(#71) 줄을 따른다 |
| 가입 중                                | 없음                                | 아무 모드나 바로 적용한다. 앱에서 직접 가입해 볼 때는 아무것도 적용하지 않는다(C-04부터 한다) |

### 하지 말 것

- 운영 프로젝트(생기면)나 테스트 프로젝트가 아닌 곳에 적용하기
- `seed.sql`을 원격에 넣기(`db push --include-seed`, `supabase seed`, SQL 편집기에 붙여넣기)
- 더미 파일을 마이그레이션(`migrations/`)으로 옮기거나 `db push`로 올리기
- 실패했을 때 파일을 고쳐 다시 실행하기. 오류 메시지 전체를 팀장에게 보낸다(비밀번호·사용자 id는 빼고).

## 권한 테스트

```sh
pnpm --filter @vocals/supabase test   # DB 테스트만
pnpm test                             # 전체 (CI와 같다)
```

- 테스트 파일마다 메모리 안에 새 DB를 띄우고 shim → 마이그레이션 → seed를 적용한다.
- `withActor(db, actor, fn)` / `queryAs(db, actor, sql)`로 "anon", "seed의 특정 사용자로 로그인", "서버(service_role)"로 실행한다. 실행은 트랜잭션 안에서 하고 끝나면 항상 되돌린다.
- `pnpm test`에 들어 있으므로 PR마다 CI(`.github/workflows/ci.yml`의 Test 단계)에서 그대로 돈다.
- 항상 확인하는 것
  - public 스키마에 RLS가 꺼진 테이블이 있으면 실패한다.
  - DB enum 값이 `packages/shared/src/domain.ts`와 다르면 실패한다. 새 enum을 만들면 `tests/schema.test.ts`의 `DOMAIN_ENUMS`에 추가한다.
  - 테이블·컬럼 이름이 `docs/erd.md`와 다르면 실패한다. 새 테이블을 만들면 `tests/schema.test.ts`의 `ERD_COLUMNS`에 추가한다.
  - `pnpm check:erd-drift`(`pnpm check`에 포함)는 `docs/erd.md`를 직접 읽어 마이그레이션 스키마의 테이블·컬럼·enum 값과 비교한다. 자세한 내용은 `scripts/README.md`.

## 인수 테스트

- 경로: `supabase/tests/acceptance/<이슈번호>-<이름>.test.ts` (예: `21-tickets.test.ts`). `pnpm test`에 함께 돈다.
- 이슈의 완료 조건을 QA가 개발 전에 테스트로 쓴다. 테스트 이름에 요구사항 ID를 넣는다.
- QA만 쓰고, QA의 커밋에는 메시지 끝에 빈 줄을 두고 트레일러 `Acceptance: qa`를 단다.
  트레일러(Acceptance, Co-Authored-By, Claude-Session)는 마지막 문단에 빈 줄 없이 한 덩어리로 쓴다(git은 마지막 문단만 트레일러로 읽는다).
  예: `test: 21 수강권 인수 테스트` / 빈 줄 / `Acceptance: qa` / `Co-Authored-By: …` / `Claude-Session: …`
  `pnpm check:acceptance-guard`(CI 포함)가 이 트레일러 없이 바뀐 인수 테스트를 막는다.
- 판정에 영향을 주는 헬퍼(`tests/helpers/db.ts`, `tests/helpers/rls-matrix.ts`, `tests/rls-matrix.test.ts`)도 같은 규칙으로 보호한다. `seed.sql`, `seed-ids.ts`, shim은 개발이 고친다.
- 개발·디자인은 인수 테스트를 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`로 보고한다.
- 앱 화면·동작 인수 테스트(렌더 테스트)는 `apps/mobile/tests/acceptance/<이슈번호>-<이름>.test.tsx`에 둔다(`apps/mobile/README.md` "테스트"). 이 폴더 전체를 같은 규칙으로 보호한다.
- E2E(실제 앱 + 로컬 Supabase + seed) 인수 테스트는 루트의 `tests/acceptance/`에 둔다. 지금은 없다. 이 경로도 같은 규칙으로 보호한다.

## RLS 권한 매트릭스

`tests/helpers/rls-matrix.ts`의 `describeRlsMatrix`에 `역할 × 테이블 × 동작 → 허용/차단` 표를 주면 칸마다 테스트를 만든다.
전체 예는 `tests/rls-matrix.test.ts`.

```ts
import { anon, asUser } from "../helpers/db.ts";
import { describeRlsMatrix } from "../helpers/rls-matrix.ts";
import { SEED } from "../helpers/seed-ids.ts";

const owner = [SEED.trainerApproved];
describeRlsMatrix({
  title: "#11 trainer_genres 권한 — TRN-08", // 이슈 번호와 요구사항 ID
  actors: { anon, 학생: asUser(SEED.student1), "트레이너(본인)": asUser(SEED.trainerApproved) },
  cases: {
    // 테이블 → 동작 → 시도할 SQL. 대상 행은 seed의 행으로 고정한다.
    // 같은 테이블의 다른 행은 "trainer_genres:pending"처럼 키를 나눈다.
    trainer_genres: {
      select: { sql: `select 1 from public.trainer_genres where trainer_id = $1`, params: owner },
      insert: {
        sql: `insert into public.trainer_genres (trainer_id, genre_id) values ($1, 3)`,
        params: owner,
      },
      update: {
        sql: `update public.trainer_genres set genre_id = 5 where trainer_id = $1`,
        params: owner,
      },
      delete: { sql: `delete from public.trainer_genres where trainer_id = $1`, params: owner },
    },
  },
  rows: [
    // 역할            테이블            select   insert   update   delete
    ["anon", "trainer_genres", "allow", "deny", "deny", "deny"],
    ["학생", "trainer_genres", "allow", "deny", "deny", "deny"],
    ["트레이너(본인)", "trainer_genres", "allow", "allow", "deny", "allow"],
  ],
});
```

- 판정: select는 1행 이상 보이면 허용, insert·update·delete는 1행 이상 바뀌면 허용. 0행이거나 권한 오류(42501: 권한 없음, RLS 위반)면 차단.
- 권한이 아닌 오류(중복 키, FK, check)는 차단으로 치지 않고 테스트를 실패시킨다. 그래서 "차단" 칸이 엉뚱한 이유로 통과하지 않는다. 트리거가 다른 오류 코드로 막는 경우만 `deniedBy: /메시지/`로 차단으로 본다.
- 행 하나 = 칸 하나로 쓴다. 여러 행을 한 번에 조회하면 하나만 보여도 허용으로 판정된다. 다른 행은 `테이블:설명` 키로 나눈다.
- `"-"`는 이 매트릭스에서 보지 않는 칸이다. 시도는 항상 되돌린다.
- 테스트 이름은 `<역할> × <테이블> × <동작> → 허용|차단`이다.

## 새 테이블을 만들 때

1. `migrations/`에 새 파일(`<YYYYMMDDHHMMSS>_<이름>.sql`)을 만든다. 기존 파일은 고치지 않는다.
2. 테이블마다 RLS를 켜고, `anon`·`authenticated`의 권한을 `revoke all`로 회수한 뒤 필요한 컬럼만 `grant`한다. `20261123120000_explicit_role_grants.sql`부터 새 테이블에는 `service_role`에만 기본 권한이 가지만, 프로젝트 설정과 상관없이 같게 하려고 회수는 계속 쓴다. 클라이언트가 `nextval`을 써야 하는 시퀀스가 생기면 그 시퀀스 권한도 명시한다.
3. 정책·트리거에서 쓰는 함수는 `private` 스키마에 둔다(API로 노출되지 않는다).
4. `tests/`에 허용되는 경우와 막히는 경우를 각각 1개 이상 테스트한다.
5. 서버 함수만 쓰고 읽는 테이블(클라이언트 정책 없음, 예: `notification_pushes`)은 `tests/qa-boundaries.test.ts`의 `SERVER_ONLY_TABLES`에 넣는다. 그 표는 RLS가 켜져 있고 정책·클라이언트 권한이 없는지 따로 확인한다.

## Supabase shim이 실제 Supabase와 다른 점

로컬에는 Supabase가 제공하는 것이 없어서 `tests/supabase-shim.sql`로 흉내 낸다. 마이그레이션에는 넣지 않는다.

- `auth.users`는 `id`, `email`, `created_at`만 있다. 실제 테이블은 컬럼이 더 많고 Supabase Auth가 행을 만든다.
- `auth.identities`는 `id`, `user_id`, `provider`, `provider_id`, `identity_data`, `created_at`만 있다(실제와 같은 이름, 이슈 #63). 실제에는 `last_sign_in_at`, `updated_at`, `email`(생성 컬럼)이 더 있다.
- `auth.uid()`, `auth.role()`, `auth.jwt()`는 `request.jwt.claims` 설정값만 읽는다. 실제로는 PostgREST가 JWT 서명을 검증한 뒤 넣는다.
- 역할은 `anon`, `authenticated`, `service_role`(RLS 무시)만 있다. `authenticator`, `supabase_admin` 등은 없다.
- 기본 권한은 Supabase의 옛 방식대로 public 스키마의 새 테이블·시퀀스·함수에 세 역할 모두 권한을 준다. Supabase는 2026-10-30부터 모든 프로젝트에서 새 테이블·시퀀스에 이 기본 권한을 주지 않는다([changelog #45329](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)). `tests/role-grants.test.ts`가 두 방식에서 마이그레이션 적용 결과 권한이 같은지 확인한다.
- 실제 Supabase에서 마이그레이션은 superuser가 아닌 `postgres` 역할로 적용된다. 로컬(PGlite)은 superuser로 적용한다. 이슈 #59에서 Supabase와 비슷하게 역할을 나눈 Postgres 16에 `postgres`(superuser 아님)로 마이그레이션 전체를 적용해 확인했다(자동 테스트는 아니다).
- PGlite는 Postgres 18이다. Supabase 프로젝트의 Postgres 버전(15·17)과 다를 수 있다. 같은 SQL을 Postgres 16에서도 적용해 확인했다.
- PostgREST(REST API)는 거치지 않고 SQL을 직접 실행한다. 그래서 `select=*` 같은 API 동작 차이는 테스트하지 않는다.
- Storage(이슈 #79)는 `storage.buckets`·`storage.objects`의 일부 컬럼과 `storage.foldername`·`filename`·`extension`만 둔다(이름·결과는 실제와 같다). 실제에는 컬럼·함수·트리거가 더 있고 Storage API 서버가 따로 돈다.
  - 파일 내용이 없다. 업로드는 `storage.objects` 행 insert로, 삭제는 행 delete로 흉내 낸다. 실제 Storage API도 요청한 사람의 역할·JWT로 이 표에 쓰므로 RLS 판정은 같다.
  - 버킷의 허용 형식(`allowed_mime_types`)과 크기 제한(`file_size_limit`)은 실제로는 Storage API가 업로드 때 거부한다. 로컬 DB는 값만 갖고 막지 않으므로 테스트는 버킷 설정값을 본다.
  - 공개 버킷(`profile-images`)의 공개 주소 읽기(`/storage/v1/object/public/…`)는 Storage API가 RLS 없이 준다. 로컬에는 없다.
  - 버킷 행(`profile-images`)과 `storage.objects` 정책은 마이그레이션(`20261211090000_pilot_signup.sql`)이 만든다. 실제 Supabase에서도 마이그레이션의 `insert into storage.buckets`·`create policy … on storage.objects`로 만든다.
