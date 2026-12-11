# 파일럿 운영 SQL (`supabase/ops/`)

운영자 웹·운영자 화면(A-01·A-02·A-03·A-05) 없이 파일럿을 운영하는 정해진 SQL 파일이다(이슈 #80). PM이 **운영 Supabase 프로젝트**의 SQL 편집기나 psql로 실행한다. 에이전트와 CI는 원격(테스트·운영) DB에 적용하지 않는다. 로컬 `pnpm db:reset`·CI도 이 파일들을 부르지 않는다(판정은 `supabase/tests/acceptance/80-*.test.ts`가 로컬 DB에서 한다).

- 트레이너 승인·파일럿 지정·해제: PM 명시 승인(2026-12-09, #77).
- PM 승인(2026-12-10, #80 PM 질문 1 → A): 운영자 계정 만들기, 신고 처리(가리기·이용 제한·풀기·처리 완료), 심사원 계정 정리도 운영 ref가 정해진 뒤 PM이 운영 DB에 적용한다.

## 대상 프로젝트 ref 확인

적용하기 전에 대시보드 주소(`/project/<ref>/…`)나 연결 문자열의 ref가 아래 **운영 프로젝트 ref**와 같은지 확인한다.

| 프로젝트                      | ref                     | 이 파일들                      |
| ----------------------------- | ----------------------- | ------------------------------ |
| 운영 프로젝트 ref             | (비어 있음, PM 준비 중) | 여기에 적용한다                |
| 테스트 프로젝트 `vocals-test` | `lzymeasuarakudsbsvpt`  | 적용하지 않는다(헷갈리지 않기) |

- 운영 프로젝트 ref 칸이 비어 있으면 운영에 적용하지 않는다. 지금은 비어 있다.
- 운영 ref는 PM이 운영 프로젝트를 만든 뒤 docs PR로 이 표에 적는다(팀장 결정 9, 2026-12-10).
- 운영 프로젝트에 마이그레이션이 모두 올라가 있어야 한다(절차는 운영 프로젝트가 생기면 `supabase/README.md`에 다시 정한다).

## 파일

쓰기 파일은 전체가 DO 블록 하나라서 중간에 실패하면 아무 행도 남지 않는다. 함수·테이블을 남기지 않는다. 같은 입력으로 두 번 실행하면 두 번째는 아무것도 바꾸지 않고 오류로 멈춘다.

| 파일                   | 하는 일                                                                                    | 입력                                                                                                      | 결과 표                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `trainers-pending.sql` | (조회) 승인 대기 트레이너를 신청 순으로                                                    | 없음                                                                                                      | link_slug, 닉네임, display_name, 사업자 유형, 사업자등록번호 있는지, 신청 시각 |
| `trainer-approve.sql`  | 트레이너 1명 승인(`pending → approved`)                                                    | `vocals.link_slug`                                                                                        | link_slug, approval_status, approved_at, is_pilot                              |
| `pilot-on.sql`         | 파일럿 지정(`is_pilot = true`), 승인된 트레이너만                                          | `vocals.link_slug`                                                                                        | link_slug, approval_status, is_pilot                                           |
| `pilot-off.sql`        | 파일럿 해제(`is_pilot = false`). 이미 발급된 수강권은 그대로 쓴다(PLT-05)                  | `vocals.link_slug`                                                                                        | link_slug, approval_status, is_pilot                                           |
| `admin-account.sql`    | 로그인할 수 없는 운영자 계정 1개(신고 처리자 기록용). 탈퇴하지 않은 운영자가 있으면 멈춘다 | 없음                                                                                                      | id, role, nickname                                                             |
| `reports-open.sql`     | (조회) 열린 신고를 오래된 순으로. 신고된 대상 한 건만, 신고자는 id만                       | 없음                                                                                                      | report_id, 대상 내용, 대상 작성자 id·닉네임, 제한 중인지, 대상이 없어졌는지    |
| `report-resolve.sql`   | 신고 1건 처리: 조치 하나 + `resolved`                                                      | `vocals.report_id`, `vocals.action`(`none`·`hide`·`restrict`), `vocals.reason`(`restrict`일 때 제한 사유) | report_id, status, action, changed_id                                          |
| `restriction-lift.sql` | 이용 제한 풀기                                                                             | `vocals.user_id`                                                                                          | user_id, created_at, lifted_at                                                 |
| `reviewer-cleanup.sql` | 심사원 계정 정리: 그 사람의 앱 데이터(public 행)만 지우고 auth 사용자는 남긴다             | `vocals.user_id`(대시보드 Authentication → Users의 id)                                                    | user_id, storage_path                                                          |

- `report-resolve.sql`의 조치: `none`(조치 없이 처리, 대상이 없어졌어도 된다), `hide`(메시지면 운영자가 가림, 후기면 `hidden = true`), `restrict`(대상 작성자·신고된 사용자에게 이용 제한). 같은 대상의 신고가 여러 건이면 한 건씩 처리한다(두 번째부터 `none`).
- 신고 처리·제한 풀기의 처리자는 탈퇴하지 않은 운영자다. 정확히 1명일 때만 진행하고, 0명·2명 이상이면 "지금 n명" 오류로 멈춘다. 0명이면 `admin-account.sql`을 먼저 한 번 실행한다.
- `trainer-approve.sql`은 활동명(display_name)·지역(region_id)이 비어 있으면 승인하지 않는다. `link_slug`는 만들거나 바꾸지 않는다(가입 때 DB가 만든다).
- `reviewer-cleanup.sql`은 본인인증하지 않은 학생, 승인 대기·거절된 트레이너만 정리한다. 다른 사용자와 이어진 행(수강 관계·수강권·결제·채팅·메시지·후기·신고·차단·이용 제한 등)이 있으면 "<표 이름> <개수>"를 보여 주고 아무것도 지우지 않는다. 결과에 프로필 사진의 Storage 경로가 나오면 대시보드 → Storage에서 그 파일을 지운다(SQL로 지우지 않는다).

## 순서

조회 → 쓰기 → 결과 확인 순서로 한다.

1. 조회 파일을 실행해 대상을 확인한다: 승인·파일럿은 `trainers-pending.sql`, 신고는 `reports-open.sql`. 심사원 계정은 대시보드 Authentication → Users에서 id를 확인한다.
2. 쓰기 파일 앞에 입력 줄(`set local vocals.<이름> = '…';`)을 붙여 **한 번에** 실행한다(아래 "실행 방법").
3. 마지막 결과 표에서 바뀐 행이 맞는지 확인한다. 필요하면 조회 파일을 다시 실행해 본다.

예: 트레이너 승인 → 파일럿 지정

1. `trainers-pending.sql` 실행 → 승인할 사람의 `link_slug` 확인
2. `set local vocals.link_slug = '<link_slug>';` + `trainer-approve.sql`
3. `set local vocals.link_slug = '<link_slug>';` + `pilot-on.sql`

예: 신고 처리

1. (처음 한 번) `admin-account.sql` — 운영자가 이미 있으면 멈춘다. 그때는 건너뛴다
2. `reports-open.sql` 실행 → 처리할 `report_id`와 조치 정하기
3. `set local vocals.report_id = '<report_id>';` `set local vocals.action = 'hide';` + `report-resolve.sql`

## 실행 방법

입력 줄은 파일 **맨 앞에** 붙여 파일과 함께 한 번에 실행한다. `set local`은 같은 실행 안에서만 쓰이고 끝나면 사라진다. 따로 실행하면 입력이 없는 것으로 보고 멈춘다.

```sql
set local vocals.report_id = '<reports-open.sql 결과의 report_id>';
set local vocals.action = 'restrict';
set local vocals.reason = '<제한 사유>';
-- 이 아래에 report-resolve.sql 내용을 전부 붙여 넣는다
```

### SQL 편집기

1. 대시보드 → 운영 프로젝트(ref 확인) → SQL 편집기(SQL Editor) → New query
2. 첫 줄부터 입력 줄을 쓰고, 그 아래에 파일 내용을 **전부** 붙여 넣어 한 번에 Run
3. 결과 표를 확인한다. 쿼리는 저장하지 않는다

### psql

연결 문자열은 대시보드 → Connect → Session pooler의 URI다. 비밀번호 부분은 빼고 쓰고, psql이 물을 때 터미널에만 입력한다(명령·파일·채팅에 적지 않는다). 레포 루트에서 실행한다.

```sh
# 조회(입력 없음)
psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction -f supabase/ops/reports-open.sql

# 쓰기(입력 줄 + 파일을 한 번에)
( echo "set local vocals.link_slug = '<link_slug>';"; cat supabase/ops/trainer-approve.sql ) \
  | psql "<연결 문자열>" -v ON_ERROR_STOP=1 --single-transaction
```

## 되돌리기

| 한 것                                      | 되돌리는 파일                             |
| ------------------------------------------ | ----------------------------------------- |
| 파일럿 지정 `pilot-on.sql`                 | 파일럿 해제 `pilot-off.sql` (반대도 같다) |
| 이용 제한 `report-resolve.sql`(`restrict`) | 이용 제한 풀기 `restriction-lift.sql`     |
| 승인 `trainer-approve.sql`                 | 없음                                      |
| 가리기·신고 처리 `report-resolve.sql`      | 없음                                      |
| 계정 정리 `reviewer-cleanup.sql`           | 없음                                      |
| 운영자 계정 `admin-account.sql`            | 없음                                      |

승인·가리기·신고 처리·계정 정리는 되돌리는 파일이 없다. 조회 결과를 확인한 뒤에만 실행한다. 잘못 실행했으면 다시 실행하거나 고치려 하지 말고 팀장에게 알린다.

## 개인정보

- 입력(`link_slug`·신고 id·user id·제한 사유)에 실명·전화번호·이메일을 쓰지 않는다. SQL 편집기 기록에 남는다.
- 결과 화면을 캡처해 이슈·채팅에 올리지 않는다. 결과 표에는 개인정보(실명·생년월일·전화번호·이메일·연계정보·사업자등록번호·정산 정보)가 나오지 않지만, 닉네임·메시지·후기 내용이 나온다.

## 실패하면

- 오류로 멈추면 아무 행도 바뀌지 않았다. 다시 시도하거나 파일을 고쳐 실행하지 않는다.
- 오류 메시지 전체(개인정보는 빼고)를 팀장에게 보낸다.

## 하지 말 것

- 운영 프로젝트 ref가 비어 있을 때, 또는 ref가 다른 프로젝트에 적용하기
- 테이블 편집기(Table Editor)로 행을 직접 고치기
- 파일을 고쳐 실행하기, 입력 줄 없이 파일 일부만 실행하기
- 이 파일들을 마이그레이션(`migrations/`)으로 옮기거나 `db push`로 올리기
