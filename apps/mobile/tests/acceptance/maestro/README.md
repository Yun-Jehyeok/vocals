# Maestro 실기기 자동 테스트 (#107)

PM 실기기 체크리스트(48항목) 중 사람 판단·두 번째 폰·개발용 빌드·카메라·네트워크 조작이 필요 없는 항목을 Android 폰 한 대 + Expo Go에서 자동으로 돌리는 시나리오다. QA 담당이다(인수 테스트 폴더라 바꾸는 커밋에는 `Acceptance: qa` 트레일러가 필요하다).

- 시나리오는 화면 문구로 버튼·글자를 찾는다. 문구가 앱 소스에 있는지는 `../107-maestro-flows.test.ts`가 `pnpm check`에서 확인한다. 앱 문구를 바꾸면 그 테스트가 실패하고, 시나리오도 함께 고쳐야 한다.
- CI에서는 돌리지 않는다(CI 변경은 PM 승인 항목). PM 폰에서 손으로 실행한다.
- 이 환경에는 Android 기기가 없어 시나리오는 PM 폰에서 처음 돌려 본다. 처음 돌릴 때 실패하면 실패한 단계와 스크린샷을 팀장에게 보낸다.

## 폴더

계정 상태(모드 파일)마다 폴더 하나다. 폴더를 통째로 돌리면 그 폴더 바로 아래의 `.yaml`이 모두 돈다(`common/`은 하위 흐름이라 단독으로 돌리지 않는다).

| 폴더                | 넣을 모드 파일(`supabase/test-project/`) | 데이터                                                                          |
| ------------------- | ---------------------------------------- | ------------------------------------------------------------------------------- |
| `signup/`           | 없음(가입 중, C-04)                      | 읽기만. 다시 돌려도 같다                                                        |
| `signup-student/`   | 없음(가입 중, C-04)                      | 바꾼다: PM이 학생으로 가입된다. `app-signup-cleanup.sql`로 되돌린다             |
| `signup-trainer/`   | 없음(가입 중, C-04)                      | 바꾼다: PM이 승인 대기 트레이너로 가입된다. `app-signup-cleanup.sql`로 되돌린다 |
| `student/`          | `dummy-data.sql`                         | 거의 읽기만. `03-notifications.yaml`이 알림을 읽음으로 바꾼다                   |
| `trainer/`          | `trainer-mode.sql`                       | 읽기만. 다시 돌려도 같다                                                        |
| `trainer-writes/`   | `trainer-mode.sql`                       | 바꾼다: 출결 저장, 코멘트, 숙제 등록, 일정 수정. 순서는 `config.yaml`           |
| `trainer-pending/`  | `trainer-pending-mode.sql`               | 바꾼다: 트레이너 이름 저장(다시 돌려도 같은 값)                                 |
| `trainer-rejected/` | `trainer-rejected-mode.sql`              | 읽기만                                                                          |
| `common/`           | —                                        | 하위 흐름: `open-app.yaml`(앱 열기), `dismiss-alert.yaml`(대화상자 확인 누르기) |

각 시나리오 맨 위 주석에 체크리스트 번호, 필요한 모드 파일, 전제, 데이터를 바꾸는지와 되돌리는 방법, 확인 못 하는 것을 적었다.

### 데이터를 바꾸는 시나리오를 다시 돌릴 때

같은 결과를 보려면 데이터를 처음 상태로 돌린다: 지금 모드의 cleanup 파일을 적용한 뒤 모드 파일을 다시 넣는다(`supabase/README.md` "모드 바꾸는 순서"). 카카오 로그인은 남아 있어 다시 할 필요가 없다.

- `student/03-notifications.yaml`: `dummy-data.sql`만 다시 넣으면 된다(알림이 읽지 않음으로 돌아간다).
  - 읽음 확인은 피드백 알림 한 줄(`연습 영상에 피드백이 달렸어요, …`)만 본다. trainer-writes/04를 돌려 생긴 다른 읽지 않은 알림이 있어도 통과한다(#118).
- `signup-student/`, `signup-trainer/`: `app-signup-cleanup.sql`을 적용하면 가입 중(C-04)으로 돌아간다(`supabase/README.md` "앱에서 가입한 뒤 되돌리기"). 모드 파일이 들어 있으면 그 cleanup 파일 이름을 알려 주며 멈추니 그 파일을 먼저 적용한다.
- `trainer-writes/`(01~05 모두): `trainer-mode-cleanup.sql` → `trainer-mode.sql`. cleanup이 앱에서 기록한 출결·코멘트·숙제, 일정 수정이 만든 고정 일정·회차까지 지운다.

## 준비 (Windows, PowerShell)

### 1. Maestro 설치

공식 문서: https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli

1. Java 17 이상이 있어야 한다. PowerShell에서 `java -version`으로 확인하고, `JAVA_HOME`이 Java 17 이상 설치 폴더를 가리키게 한다.
2. https://github.com/mobile-dev-inc/maestro/releases/latest/download/maestro.zip 을 내려받아 `C:\maestro`에 푼다(`C:\maestro\bin`이 생긴다).
3. PATH에 더한다.
   ```powershell
   setx PATH "%PATH%;C:\maestro\bin"
   ```
4. PowerShell을 닫고 다시 연 뒤 확인한다.
   ```powershell
   maestro --help
   ```

공식 문서는 WSL보다 Windows에 바로 설치하는 것을 권한다(WSL은 adb 포트 설정이 더 필요하다).

### 2. Android 폰 연결

1. 폰: 설정 → 휴대전화 정보 → 소프트웨어 정보 → 빌드 번호를 7번 눌러 개발자 옵션을 켠다. 설정 → 개발자 옵션 → USB 디버깅을 켠다.
2. PC에 Android SDK Platform-Tools(adb)가 있어야 한다. 없으면 Android 공식 사이트의 "SDK Platform-Tools for Windows"를 받아 풀고 그 폴더를 PATH에 더한다.
3. USB로 연결하고 폰에 뜨는 "USB 디버깅 허용"을 누른다. PowerShell에서 확인한다.
   ```powershell
   adb devices
   ```
   `<기기 번호>    device` 한 줄이 보이면 된다(`unauthorized`면 폰의 허용 창을 누른다). 여러 대면 `maestro --device <기기 번호> test …`로 고른다.
4. 폰에 Expo Go가 설치되어 있어야 한다. Expo Go를 처음 열 때 나오는 안내 창은 한 번 손으로 닫아 둔다.

### 3. 앱 켜기

레포 루트에서 앱을 tunnel로 켠다(`apps/mobile/README.md`).

```powershell
pnpm --filter @vocals/mobile start:tunnel --go
```

터미널에 나오는 `exp://…` 주소를 복사해 둔다(이하 `<APP_URL>`). 실행하는 동안 이 터미널은 켜 둔다.

- 끝의 `--go`를 빼지 않는다. 앱에 `expo-dev-client`가 있어서(#155) `--go` 없이 켜면 개발용 빌드용 주소(`vocals://…`)가 나와 Expo Go에서 열리지 않는다.

### 4. 모드 파일 넣기

돌릴 폴더에 맞는 모드 파일을 테스트 프로젝트에 넣는다(위 "폴더" 표, 방법은 `supabase/README.md` "테스트 프로젝트 더미 데이터"). 다른 모드가 들어 있으면 그 cleanup 파일을 먼저 적용한다.

### 5. 카카오 로그인 한 번

폰의 Expo Go에서 `<APP_URL>`을 열고 카카오 로그인을 한 번 손으로 마친다. 시나리오는 로그인된 상태에서 시작한다(카카오 로그인은 자동화하지 않는다). 시나리오는 Expo Go를 멈췄다 다시 열 뿐 로그인을 지우지 않는다.

## 실행

레포 루트에서(경로의 `\`·`/`는 둘 다 된다):

```powershell
maestro test -e APP_URL=<APP_URL> --test-output-dir maestro-results apps/mobile/tests/acceptance/maestro/student
```

- 폴더 대신 파일 하나만: `maestro test -e APP_URL=<APP_URL> apps/mobile/tests/acceptance/maestro/student/01-homework.yaml`
- 보고서를 HTML로도 남기려면 `--format HTML`을 더한다.
- `maestro-results`는 저장소 밖(예: `C:\maestro-results`)에 두어도 된다. 저장소 안에 두었으면 커밋하지 않는다.

권장 순서(모드 파일을 바꾸는 횟수가 가장 적다):

1. 아무 모드도 넣지 않고 카카오 로그인 → `signup/` → (필요하면) `signup-student/` 또는 `signup-trainer/`
2. `dummy-data.sql` → `student/`
3. `trainer-mode.sql` → `trainer/` → `trainer-writes/`
4. `trainer-pending-mode.sql` → `trainer-pending/`
5. `trainer-rejected-mode.sql` → `trainer-rejected/`

## 결과와 스크린샷

- 터미널에 흐름마다 단계별 성공·실패가 나온다. 실패하면 어느 단계에서 멈췄는지 나온다.
- `--test-output-dir`로 준 폴더에 스크린샷·로그가 남는다. 시나리오의 `takeScreenshot`은 그 아래 `<폴더 이름>/<체크리스트 번호>-<화면 ID>-….png`로 저장된다(예: `trainer/22-T-08-bottom.png`). 이 옵션을 빼면 Maestro 기본 위치(`%USERPROFILE%\.maestro\tests\`)에 남는다.
- 긴 화면은 끝까지 스크롤한 뒤 `…-bottom.png`를 남긴다. 마지막 내용이 하단 바에 가렸는지(#105)는 이 스크린샷을 사람이 본다.
- 체크리스트 엑셀의 "결과"에는 자동 항목도 스크린샷을 보고 적는다.

## 자동/수동 항목 표

방식: 자동 = 시나리오가 기대 결과를 확인한다. 일부 자동 = 앞부분만 시나리오가 확인하고 나머지는 사람이 본다. 수동 = 사람이 한다.

| 번호 | 영역        | 할 일                                 | 방식      | 시나리오 또는 수동 이유                                                                  |
| ---- | ----------- | ------------------------------------- | --------- | ---------------------------------------------------------------------------------------- |
| 1    | 공통        | 카카오 로그인 뒤 앱으로 돌아오기      | 수동      | 카카오 로그인 자체(카카오 화면·브라우저 복귀)는 자동화하지 않는다                        |
| 2    | 공통        | 로그인 직후 첫 화면 분기(C-04)        | 자동      | `signup/01-first-screen.yaml`                                                            |
| 3    | 공통        | 로그아웃 뒤 다시 로그인               | 수동      | 로그아웃하면 카카오 로그인을 다시 해야 해서 뒤 시나리오의 전제가 깨진다                  |
| 4    | 가입        | C-04 [학생] → C-05                    | 자동      | `signup/02-student-profile.yaml`                                                         |
| 5    | 가입        | 닉네임 비우기·너무 길게               | 자동      | `signup/02-student-profile.yaml`                                                         |
| 6    | 가입        | 갤러리에서 프로필 사진                | 수동      | 갤러리 선택                                                                              |
| 7    | 가입        | 학생 가입 뒤 S-05 첫 홈               | 자동      | `signup-student/01-student-signup.yaml`(데이터를 바꾼다)                                 |
| 8    | 가입        | 트레이너 가입 신청 → T-02             | 자동      | `signup/03-trainer-path.yaml`(신청 전까지), `signup-trainer/01-trainer-apply.yaml`(신청) |
| 9    | 가입        | T-02 → T-03 프로필 편집·저장          | 자동      | `trainer-pending/01-pending-profile-edit.yaml`                                           |
| 10   | 가입        | 거절 화면, 메일 버튼                  | 일부 자동 | `trainer-rejected/01-rejected.yaml`. 메일 앱이 열리는지는 앱 밖이라 수동                 |
| 11   | 학생 합류   | T-05 링크 복사·공유                   | 일부 자동 | `trainer/03-link-share.yaml`(복사). OS 공유 창은 수동                                    |
| 12   | 학생 합류   | S-05에 링크 붙여 넣기 → S-01          | 수동      | 두 번째 카카오 계정과 파일럿 트레이너가 필요하다(모드 파일에 없다)                       |
| 13   | 학생 합류   | 합류하기 → S-03                       | 수동      | 12와 같다                                                                                |
| 14   | 학생 합류   | 같은 링크 다시 붙여 넣기              | 수동      | 파일럿 트레이너에 합류한 학생이 필요하다(12·13 뒤)                                       |
| 15   | 학생 합류   | 합류 뒤 트레이너 홈 T-06              | 수동      | 폰 두 대(학생 합류와 트레이너 홈)                                                        |
| 16   | 일정·수강권 | T-09 파일럿 수강권 발급               | 수동      | 수강권 없는 파일럿 학생이 모드 파일에 없다(12·13 뒤 생긴다)                              |
| 17   | 일정·수강권 | T-09 일정 수정                        | 자동      | `trainer-writes/05-schedule-change.yaml`(데이터를 바꾼다)                                |
| 18   | 일정·수강권 | 일정 입력 뒤 학생 알림(C-06)          | 수동      | 계정 하나가 한 역할이라 트레이너 입력과 학생 알림을 한 폰에서 이어 볼 수 없다            |
| 19   | 출결        | T-06 미체크 회차 → T-12 → [출결 체크] | 자동      | `trainer/01-home-attendance-entry.yaml`                                                  |
| 20   | 출결        | T-13 출결 저장                        | 자동      | `trainer-writes/01-attendance-one-left.yaml`                                             |
| 21   | 출결        | 1회 남음·소진                         | 일부 자동 | `trainer-writes/02-attendance-used-up.yaml`. 1회 남음 알림은 가짜 학생에게 가서 수동(DB) |
| 22   | 출결        | T-08 끝까지 스크롤(#105)              | 자동      | `trainer/02-student-detail.yaml`. 가림 여부는 스크린샷을 사람이 본다                     |
| 23   | 출결        | T-08 [보강 만들기]·[환불 처리]        | 자동      | `trainer/02-student-detail.yaml`                                                         |
| 24   | 숙제        | T-15 숙제 등록 → T-17 미제출          | 자동      | `trainer-writes/04-homework-register.yaml`(데이터를 바꾼다)                              |
| 25   | 숙제        | T-15 예시 영상 촬영·선택              | 수동      | 카메라·갤러리, Mux                                                                       |
| 26   | 숙제        | S-13 숙제 목록 → S-14 상세            | 자동      | `student/01-homework.yaml`                                                               |
| 27   | 영상        | S-15 연습 영상 제출                   | 수동      | 카메라·갤러리, Mux                                                                       |
| 28   | 영상        | 업로드 이어 올리기                    | 수동      | 비행기 모드                                                                              |
| 29   | 영상        | 5분 제한                              | 수동      | 갤러리에서 5분 넘는 영상 고르기                                                          |
| 30   | 영상        | S-16 재생                             | 수동      | 실제 제출 영상(27 뒤)이 필요하고 전체 화면 여부는 눈으로 본다                            |
| 31   | 영상        | T-16 영상 보관함 재생·뒤로가기        | 수동      | 실제 예시 영상(25 뒤)이 필요하다                                                         |
| 32   | 피드백      | T-17 → T-18 열기                      | 자동      | `trainer/04-submission-open.yaml`                                                        |
| 33   | 피드백      | T-18 시점 코멘트                      | 수동      | 재생 중 멈춤이 필요하고(더미 영상은 재생되지 않는다) 키보드 가림은 눈으로 본다           |
| 34   | 피드백      | T-18 텍스트 코멘트                    | 자동      | `trainer-writes/03-text-comment.yaml`                                                    |
| 35   | 피드백      | S-16 피드백 시점 누르기               | 일부 자동 | `student/03-notifications.yaml`(피드백 목록·시점 버튼). 시점 이동은 재생이 필요해 수동   |
| 36   | 채팅        | S-17 채팅 목록                        | 자동      | `student/02-chat.yaml`                                                                   |
| 37   | 채팅        | 실시간 메시지                         | 수동      | 폰 두 대                                                                                 |
| 38   | 채팅        | 1:1 대화                              | 수동      | 폰 두 대                                                                                 |
| 39   | 채팅        | 공백만·1000자 넘게 보내기             | 자동      | `student/02-chat.yaml`                                                                   |
| 40   | 채팅        | T-22 메시지 가리기·내보내기           | 수동      | 폰 두 대                                                                                 |
| 41   | 채팅        | 알림 끄기·신고                        | 일부 자동 | `student/02-chat.yaml`(알림 끄기·켜기). 신고는 상대 메시지가 필요해 수동                 |
| 42   | 알림        | C-06 알림 목록 → 읽음·이동            | 자동      | `student/03-notifications.yaml`(데이터를 바꾼다)                                         |
| 43   | 알림        | 푸시 권한                             | 수동      | 개발용 빌드                                                                              |
| 44   | 알림        | 기기 토큰 등록                        | 수동      | 개발용 빌드                                                                              |
| 45   | 알림        | 숙제·출결 푸시                        | 수동      | 개발용 빌드, 폰 두 대                                                                    |
| 46   | 알림        | 채팅 푸시                             | 수동      | 개발용 빌드, 폰 두 대                                                                    |
| 47   | 알림        | 로그아웃 토큰 해제                    | 수동      | 개발용 빌드, 폰 두 대                                                                    |
| 48   | iOS         | iPhone에서 한 번씩                    | 수동      | iOS(이 시나리오는 Android 기준이다)                                                      |

## 시나리오를 고칠 때

- 고친 뒤 Maestro 문법 검사(기기 없이 된다): `maestro check-syntax apps/mobile/tests/acceptance/maestro/student/01-homework.yaml` (파일 여러 개를 줄 수 있다, Maestro 2.13.0에서 확인).
- Maestro 명령은 공식 문서(https://docs.maestro.dev/reference/commands-available)에 있는 것만 쓴다. 테스트가 모르는 명령 이름을 막는다.
- 글자 찾기는 정규식이다. `?`·`(`·`)`·`[`·`]`·`+`·`*`는 `\`로 이스케이프한다(YAML은 작은따옴표 `'…\?'`). 테스트가 이스케이프하지 않은 것을 막는다.
- 요소에 `accessibilityLabel`이 있으면 Maestro는 그 이름으로 찾는다(안의 글자는 따로 잡히지 않는다). 예: 요일 칩은 "수"가 아니라 "수요일", 숙제 행은 "제목, 메타, 상태"라 `"제목, .*"`로 찾는다(#113).
- 입력칸은 읽기 이름이 라벨 글자와 같아 `text` + `index: 1`로 두 번째(입력칸)를 누른다.
- `tapOn`은 스크롤하지 않고, `below`·`above`도 기준 글자와 대상이 둘 다 화면에 있을 때만 맞는다. 누를 행이 기준 글자에서 멀면 먼저 `scrollUntilVisible`로 그 행을 화면에 올린다. 같은 글자의 행이 여러 개면(예: T-11 "더미 저녁반 · 3명"은 다가오는 2개·지난 1개) 목록 끝까지 `scroll`한 뒤 `direction: UP`으로 찾아 끝에서 가까운 행을 누른다(`trainer/04-submission-open.yaml`, #109). 하단 고정 바가 있는 화면은 `centerElement: true`를 더해 대상을 가운데로 올린다(바에 가리지 않게, T-09 요일 칩, #113).
- 시나리오가 직접 입력한 값을 다시 찾을 때는 머리 `env`의 변수(`${NICKNAME}` 등)로 쓴다. 문구 검사는 `${…}`를 건너뛴다.
- 모드 파일의 더미 값(이름·숙제 제목 등)은 앱 소스가 아니라 `supabase/test-project/*.sql`에 있으면 통과한다.
- `launchApp`·`clearState`·`clearKeychain`은 쓰지 않는다(Expo Go는 openLink로 열고, 로그인을 지우면 안 된다).
