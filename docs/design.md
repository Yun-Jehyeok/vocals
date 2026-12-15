# 디자인 규칙과 화면

- 상태: 초안 (이슈 #49, #54, #71, #73, #79, #81, #82, #76, #83, #84, #85)
- 기준: `docs/screens.md`의 화면 목록과 각 화면 요소. 이 문서는 디자인 규칙(토큰·컴포넌트)과 화면 디자인 링크를 모은다. 화면 목록·흐름은 `docs/screens.md`가 기준이다.
- 디자인 파일(Claude 디자인 아티팩트, PM 결정 2026-11-22: Figma 대신 사용)
  - 디자인 시스템 **vocals 디자인 시스템**: https://claude.ai/artifact/5MGMPfBoWvA48XwPhS5XiQ
  - 화면 캔버스 **vocals 핵심 화면 (#49)**: https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8 (#54·#71·#73·#79·#81·#82·#76·#83 화면도 같은 캔버스, 아래쪽 행. T-09 세 행 아래에 #76의 S-15·S-16·T-15 예시 영상·T-16 행, #76의 S-14 추가 상태는 S-14 행 오른쪽. #83의 T-18은 T-16 행 아래, S-16 피드백 없음은 S-16 행 오른쪽. #84의 채팅은 맨 아래 다섯 행: S-17·T-22 목록, S-18 두 행, T-22 방, S-21. #84의 S-03 안내 한 줄은 S-03 아트보드를 고쳤다. #85의 C-06 알림 목록과 푸시 문구는 맨 아래 행, S-04 종 버튼은 S-04 행의 모든 아트보드를 고쳤고 알림 권한 창은 S-04 행 오른쪽 끝)
- 앱(Expo / React Native)에는 아래 값을 그대로 옮긴다. px로 적은 값은 dp(React Native 기본 단위)로 같은 숫자다.

## 1. 원칙

1. **한 손으로.** 화면의 주요 행동은 아래쪽(하단 고정 버튼, 탭바)에 둔다. 앱바에는 뒤로 가기와 제목만. 예외: 채팅방은 하단이 입력이라 앱바 오른쪽에 [채팅방 메뉴] 하나를 둔다(#84). 학생 홈(S-04)은 맨 위 줄 오른쪽에 알림 종 버튼 하나를 둔다(#85).
2. **크게 누른다.** 모든 터치 영역은 48 이상(`touch-min`). 작게 보이는 아이콘·글자 버튼은 `hitSlop`으로 48을 맞춘다.
3. **글자를 키워도 깨지지 않는다.** 고정 `height` 대신 `minHeight`, 글자는 줄바꿈. `allowFontScaling`을 끄지 않는다. 탭바 라벨·상태 배지만 `maxFontSizeMultiplier` 1.5.
4. **색만으로 알리지 않는다.** 상태는 항상 글자 배지로도 쓴다. 글자 대비 4.5:1 이상, 컨트롤 테두리·아이콘 3:1 이상(아래 색 표에 대비 값).
5. **상태 화면을 모두 그린다.** 화면마다 기본·빈 화면·로딩·오류, 볼 권한이 없을 수 있는 화면은 권한 없음까지.

## 2. 토큰

### 2.1 색 (라이트 테마)

다크 테마는 이번 범위가 아니다. 이름은 디자인 시스템의 토큰 이름과 같다(코드에서는 `colors.primary`처럼 쓰면 된다).

| 토큰 | 값 | 쓰임 |
|---|---|---|
| `primary` | `#5B3FD0` | 주요 행동(채운 버튼), 선택된 탭, 링크 글자. 흰 글자 대비 6.9:1, surface 위 글자 6.9:1. |
| `primary-pressed` | `#4A31B0` | primary를 누른 상태. primary-soft 위 글자색(7.6:1). |
| `primary-soft` | `#EFEBFC` | 선택·강조 바탕. '진행 중'·'보강'·'피드백' 배지 바탕. |
| `on-primary` | `#FFFFFF` | primary·danger 채움 위 글자와 아이콘. |
| `ink` | `#18161D` | 기본 글자·아이콘. surface 위 17.9:1. |
| `ink-muted` | `#5C5866` | 보조 글자(날짜, 트레이너 이름, 남은 횟수), 선택 안 된 탭. surface 6.9:1, surface-sunken 6.4:1. |
| `ink-disabled` | `#A19CA8` | 비활성 버튼 글자 전용. 읽어야 하는 글자에는 쓰지 않는다. |
| `surface` | `#FFFFFF` | 카드, 시트, 앱바, 탭바, 하단 고정 버튼 영역 바탕. |
| `surface-sunken` | `#F6F5F8` | 화면 바탕(카드 뒤), 비활성 버튼 바탕. |
| `line` | `#E6E3EA` | 카드 테두리, 목록 구분선. 장식용이라 대비 기준 없음. |
| `line-control` | `#8C8794` | 보조 버튼·입력 테두리, 화살표 아이콘. surface 위 3.5:1(컨트롤 3:1 기준 충족). |
| `success-soft` | `#E3F5EB` | '제출됨'·'출석' 배지 바탕. |
| `success-ink` | `#1B6B43` | success-soft 위 글자(5.7:1). |
| `warning-soft` | `#FFF1DB` | '마감 임박'·'일정 대기'·'출결 미체크' 배지, 재결제 배너 바탕. |
| `warning-ink` | `#8A4B00` | warning-soft 위 글자·아이콘(6.1:1). |
| `danger` | `#C9302C` | 오류·되돌릴 수 없는 행동 채움. 흰 글자 5.3:1. |
| `danger-soft` | `#FDECEA` | '결석'·'마감 지남' 배지, 오류 화면 아이콘 바탕. |
| `danger-ink` | `#A3221F` | danger-soft 위 글자·아이콘(6.5:1). |
| `neutral-soft` | `#EEECF1` | '미제출'·'종료'·'사전 취소' 배지 바탕. 글자는 ink-muted(5.9:1). |
| `video-bg` | `#1E1B24` | 영상 썸네일·플레이어 바탕. |
| `scrim` | `rgba(24,22,29,0.64)` | 썸네일 위 재생 시간 칩 바탕. 위 글자는 on-primary. |
| `skeleton` | `#ECEAF0` | 로딩 중 자리 표시(스켈레톤) 블록. |
| `sheet-scrim` | `rgba(24,22,29,0.48)` | 바텀 시트 뒤 화면을 덮는 바탕. |
| `kakao-bg` | `#FEE500` | 카카오 로그인 버튼 바탕(카카오 디자인 가이드 값). |
| `kakao-ink` | `#191919` | 카카오 버튼 글자. kakao-bg 위 13.8:1. |
| `apple-bg` | `#000000` | Apple 로그인 버튼 바탕(Apple 가이드 검정 스타일). 글자는 on-primary. |
| `google-line` | `#747775` | Google 로그인 버튼 테두리(Google 가이드 값). 바탕은 surface. |
| `google-ink` | `#1F1F1F` | Google 버튼 글자. surface 위 16.5:1. |

### 2.2 글자

- 글꼴: **Noto Sans KR** 400·500·700(Google Fonts). 앱에서는 `@expo-google-fonts/noto-sans-kr`로 불러오는 것을 제안한다(라이브러리 선택은 개발).
- 줄 높이는 px 값 그대로 `lineHeight`에 넣는다.

| 스타일 | fontSize | lineHeight | fontWeight | 쓰임 |
|---|---|---|---|---|
| `display` | 26 | 34 | 700 | 홈 화면 인사말 한 줄. |
| `title-1` | 22 | 30 | 700 | 화면 큰 제목(트레이너 이름, 숙제 제목). |
| `title-2` | 18 | 26 | 700 | 섹션 제목, 앱바 제목. |
| `body` | 16 | 24 | 400 | 본문, 설명, 소개글, 후기. |
| `body-strong` | 16 | 24 | 700 | 버튼 글자, 목록 항목 제목, 가격. |
| `label` | 14 | 20 | 500 | 보조 버튼, 칩, 섹션의 '전체 보기'. |
| `caption` | 13 | 18 | 400 | 메타 정보(날짜, 트레이너, 남은 횟수, 영상 길이). |
| `micro` | 12 | 16 | 500 | 탭바 라벨, 상태 배지. 12px보다 작은 글자는 쓰지 않는다. |

### 2.3 간격

4 단위. 화면 좌우 여백은 항상 `screen-x` 20, 섹션 사이 `space-8` 32, 카드 안 `space-4` 16.

| 토큰 | 값 | 쓰임 |
|---|---|---|
| `space-1` | 4 | 아이콘과 글자 사이, 배지 안 위아래. |
| `space-2` | 8 | 배지 좌우, 칩 사이, 같은 묶음의 줄 사이. |
| `space-3` | 12 | 목록 항목 안 요소 사이, 카드 안 줄 묶음 사이. |
| `space-4` | 16 | 카드 안 여백, 카드와 카드 사이. |
| `screen-x` | 20 | 화면 좌우 여백. 모든 화면 같은 값. |
| `space-6` | 24 | 섹션 제목과 내용 사이 묶음, 하단 고정 영역 위아래. |
| `space-8` | 32 | 섹션과 섹션 사이. |
| `space-10` | 40 | 빈 화면·오류 화면 위쪽 여백. |

### 2.4 크기

| 토큰 | 값 | 쓰임 |
|---|---|---|
| `touch-min` | 48 | 모든 터치 영역의 최소 높이·너비. 작게 보이는 요소는 hitSlop으로 48을 맞춘다. |
| `button-lg` | 52 | 화면의 주요 버튼(하단 고정 CTA) 높이. |
| `button-md` | 48 | 카드 안 버튼, 보조 버튼 높이. |
| `app-bar` | 56 | 상단 앱바 높이(상태 표시줄 safe area 제외). |
| `tab-bar` | 64 | 하단 탭바 높이(홈 인디케이터 safe area 제외). |
| `list-item-min` | 64 | 목록 항목 최소 높이. 글자 확대 시 늘어난다. |
| `avatar-sm` | 40 | 목록·후기의 프로필 사진. |
| `avatar-lg` | 80 | 트레이너 프로필 상단 사진. |
| `icon` | 24 | 기본 아이콘. 선 굵기 2px. |
| `play-button` | 56 | 영상 썸네일 가운데 재생 버튼. |

### 2.5 모서리

| 토큰 | 값 | 쓰임 |
|---|---|---|
| `radius-sm` | 6 | 상태 배지. |
| `radius-md` | 10 | 버튼, 영상 썸네일, 배너. |
| `radius-lg` | 16 | 카드, 바텀 시트 위 모서리. |
| `radius-full` | 999 | 프로필 사진, 칩, 재생 버튼. |

### 2.6 그림자

React Native에서는 iOS `shadowColor/Offset/Opacity/Radius`, Android `elevation`으로 옮긴다. 카드에는 그림자를 쓰지 않고 테두리(`line`)로 구분한다.

| 토큰 | 값(CSS) | 쓰임 |
|---|---|---|
| `shadow-bottom-bar` | `0 -4px 16px rgba(24,22,29,0.06)` | 하단 고정 버튼 영역·탭바 위쪽 그림자. |
| `shadow-play` | `0 2px 8px rgba(24,22,29,0.24)` | 썸네일 위 재생 버튼. |

## 3. 컴포넌트

미리보기와 지침은 디자인 시스템의 Components에 있다. 아래는 요약이다.

| 컴포넌트 | 요약 |
|---|---|
| Button | primary(화면당 하나) · secondary · text · disabled. 높이 52(`button-lg`) / 48(`button-md`), 모서리 10, 글자 body-strong. 누르면 `primary-pressed` |
| Card | 바탕 `surface`, 테두리 1 `line`, 모서리 16, 안 여백 16, 줄 묶음 사이 12. 그림자·왼쪽 색 띠 없음 |
| ListItem | 최소 높이 64, 여백 12/16. [사진 40·아이콘] · 제목(body-strong 2줄)+메타(caption) · [배지 또는 화살표] |
| TabBar | 높이 64 + safe area. 아이콘 24 + 라벨 12. 선택: `primary`+굵게, 나머지 `ink-muted`. 학생: 홈·찾기·레슨·채팅·내 정보 / 트레이너: 홈·학생·일정·채팅·내 정보 |
| AppBar | 높이 56 + safe area. 뒤로 가기(48) + 제목(title-2). 오른쪽 행동 없음(예외: 채팅방 메뉴 #84, 홈 종 버튼 #85) |
| VideoThumbnail | 16:9, 모서리 10, 바탕 `video-bg`, 가운데 재생 버튼 56, 오른쪽 아래 재생 시간 칩(`scrim`). 너비 160 미만은 재생 버튼 없이 시간만. 준비되지 않은 영상(#76): 재생 버튼 대신 흰 16% 원 48 + clock 24 흰색 + “영상 준비 중”(body-strong 흰색) + “트레이너가 올린 영상을 준비하고 있어요.”(caption 흰 86%), disabled(라벨 “예시 영상 2, 영상 준비 중”). 예시 영상 2개 이상은 너비 300·높이 169 카드 가로 스크롤(사이 12, 끝 카드가 살짝 보임), 1개는 350 꽉 채움. 썸네일 그림은 없음(범위 밖) |
| StatusBadge | 높이 24, 좌우 8, 모서리 6, micro 12. 톤 5개(아래 표) |
| StateView | 아이콘 원 64 + 제목(title-2) + 설명(body, `ink-muted`) + 버튼. 빈 화면 inbox, 오류 alert(`danger-soft`), 권한 없음 lock |
| Skeleton | `skeleton` 블록(모서리 6). 실제 내용과 같은 자리·크기. 300ms 안의 로딩에는 안 보여 준다 |
| SegmentedControl (#54) | 같은 급 보기 2~3개 전환. 바탕 `neutral-soft`, 안 여백 4, 선택지 높이 40·모서리 8, 선택은 `surface`+굵게. 레슨 탭 숙제/일정, S-01 1:1/그룹 |
| FilterChip (#54) | 높이 40(hitSlop 4), 모서리 full, label 14. 꺼짐 `surface`+`line-control` 테두리, 켜짐 `primary-soft`+`primary` 테두리+굵게. 시트 여는 칩은 `chevron-down`과 고른 값(“장르 · 발라드”). 줄이 넘치면 가로 스크롤 |
| SortSelect (#54) | `sort` 아이콘 18 + 현재 정렬(label 14), 터치 48. 왼쪽에 결과 수, 필터가 켜지면 '초기화'. 누르면 정렬 시트 |
| BottomSheet (#54) | 뒤 `sheet-scrim`, 시트 `surface`·위 모서리 16·손잡이 40×4, 제목 title-2 + 닫기 48, 최대 높이 80%. 여러 값 시트는 [초기화][적용], 한 값 시트(정렬·메뉴)는 고르면 바로 닫힘. 라디오 줄 56 |
| TrainerListItem (#54) | 사진 56, 이름(body-strong)+후기 수, 지역, 장르 칩(micro, `neutral-soft`), “1회 50,000원부터”(body-strong, `primary-pressed`). 안 여백 16 |
| ReviewCard (#54) | 사진 32 + 닉네임 + [내 후기 배지] + 작성일 + 메뉴(more 48) → 글(body) → 트레이너 답글 상자(`surface-sunken`). 별점 없음 |
| TextField (#54) | 라벨(label 굵게) + 상자 52·모서리 10·글자 16 + 도움말/오류(caption). 테두리 1 `line-control` → 입력 중·값 있음 2 `primary` → 오류 2 `danger`. 여러 줄은 최소 높이 120·위아래 여백 12. 글자 수 제한 칸은 도움말 줄 오른쪽에 “7/12”(caption `ink-muted`, 넘으면 `danger-ink`) (#79). 숫자 칸은 상자 오른쪽 끝에 단위 글자(“회”·“분”, body 16 `ink-muted`), 숫자 키패드, 접근성 라벨은 칸 이름만(“횟수”) (#82) |
| SocialLoginButton (#54) | 높이 52 꽉 채움, 모서리 10. 카카오 `kakao-bg`/`kakao-ink`, Apple `apple-bg`/흰 글자, Google `surface`/`google-ink`+`google-line`. 로고 자리 20×20은 비워 둠(공식 로고를 개발이 넣는다) |
| ChoiceCard (#54) | 큰 라디오 카드. 아이콘 원 48 + 제목 title-2 + 설명 body. 꺼짐 1 `line-control`, 켜짐 2 `primary`+`primary-soft` |
| CheckRow (#71) | 여러 개 고르는 줄. 최소 높이 56, 좌우 16, 줄 전체가 터치 영역. 체크 상자 24·모서리 6: 꺼짐 테두리 2 `line-control`, 켜짐 `primary` 채움 + 흰 check 16. [사진 40] + 이름(body, 켜지면 굵게) + [배지]. 목록 위에 'n명 선택' + text 버튼 '전체 선택'/'전체 해제'. `accessibilityRole="checkbox"` + `accessibilityState.checked` |
| PickerField (#71) | 고르는 칸(날짜·시간). TextField와 같은 라벨·상자 52·모서리 10·도움말. 상자 안 calendar 20(`ink-muted`) + 값 + chevron-down 20(`line-control`). 값 없음은 안내 문구 `ink-muted`. 누르면 기기 기본 날짜·시간 선택기. 오류는 테두리 2 `danger`. 날짜만·시각만 고르는 칸(#82): 날짜 calendar + “11월 23일 (월)”(올해가 아니면 연도 붙임), 시각 clock + “오후 7:00”. 접근성 라벨 “이름, 보이는 값”(값 없으면 “시각, 고르지 않음”). 날짜는 `minimumDate` 오늘(Asia/Seoul), 시각은 5분 간격 |
| AttendanceChoice (#73) | 학생 한 명의 출결 고르기 줄. 안 여백 16, 줄 사이 1 `line`. 위: 사진 40 + 닉네임(body-strong) + 메타(caption “1:1 정기권 8회 · 남은 2회”). 아래: 고르기 버튼 2개(사이 8, 높이 48, 모서리 10, 글자 16). 꺼짐 `surface`+1 `line-control`+`ink` 500. 켜짐 2 테두리+soft 바탕+굵게+check 18: 출석 `success-ink`/`success-soft`, 결석 `danger-ink`/`danger-soft`, 보강 `primary` 테두리/`primary-soft`/`primary-pressed` 글자. 일반 회차 [출석][결석], 보강 회차 [보강][결석]. 기록할 수 없는 줄은 버튼 없이 오른쪽 StatusBadge만. 묶음 `accessibilityRole="radiogroup"`(라벨 “닉네임 출결”), 버튼 `radio`+`accessibilityState.checked`, 버튼 글자는 값 하나(“출석”) |
| InfoRow (#73) | 라벨-값 읽기 전용 줄. 최소 높이 48, 여백 12/16, 줄 사이 1 `line`. 라벨 너비 88·caption `ink-muted`, 값 body `ink`(줄바꿈). 누르는 동작 없음. T-08 본인인증 정보 |
| AvatarPicker (#79) | 프로필 사진 고르기. 원 96 `radius-full`, 사진 없음 `neutral-soft`+user 40 `ink-muted`, 오른쪽 아래 카메라 배지 36(`surface`+1 `line-control`+camera 18), 아래 caption(“사진은 고르지 않아도 돼요.” / “눌러서 사진 바꾸기” / “사진 올리는 중…”). 올리는 중 원 위 `scrim`+흰 스피너 28, busy. 라벨 “프로필 사진 고르기”/“프로필 사진 바꾸기”. C-05·T-03 |
| SwitchRow (#79) | 켜고 끄는 줄. 최소 높이 56, 여백 12/16, `surface`+1 `line`+모서리 16. 제목 body-strong + 설명 caption `ink-muted` + 스위치(트랙 52×32, 손잡이 26 `surface`). 켜짐 `primary`, 꺼짐 `line-control`. RN `Switch`, `accessibilityRole="switch"`. 누르면 값만 바뀌고 [저장]으로 저장. T-03 목록 노출 |
| InlineAlert (#79) | 입력 화면 위쪽 실패 안내. `danger-soft`, 모서리 10, 여백 12/16, alert 20 + body `danger-ink`. `accessibilityRole="alert"`. 자리: 제목 아래·입력 칸 위, 나타나면 맨 위로 스크롤. 입력값은 지우지 않는다. 칸 하나의 오류는 TextField 오류 글자로 |
| LinkBox (#81) | 복사·공유할 링크 한 줄. `surface-sunken`, 모서리 10, 여백 14/16, link 20(`primary`) + 링크 글자 body-strong 16 `ink`. 링크는 줄바꿈(말줄임·축소 없음), 길게 눌러 선택(`selectable`). 누르는 동작 없음(복사는 [링크 복사]). T-05 |
| InfoNote (#81) | 오류가 아닌 도움 안내 상자. `primary-soft`, 모서리 10, 여백 12/16, info 20 + body 16 `primary-pressed`(7.6:1). 화면에 하나, 닫기 없음. 실패는 InlineAlert. T-05 붙여 넣기 안내 |
| Toast (#81) | 짧은 완료 알림. `ink` 바탕 + 흰 글자 body 16 + check 20, 모서리 10, 여백 12/16. 좌우 20 안쪽, 하단 고정 영역(또는 탭바) 위 16. 2초 뒤 사라짐, 150ms 페이드(동작 줄이기면 없음). Android `accessibilityLiveRegion="polite"`, iOS announce. 실패에는 쓰지 않는다. T-05 “링크를 복사했어요”, T-03 “저장했어요” |
| WeekdayPicker (#82) | 한 줄에 요일 하나 고르기. 칩 7개 “일”·“월”·“화”·“수”·“목”·“금”·“토”(정확히 한 글자, 일요일부터)가 줄 너비를 똑같이 나눔(사이 4). 높이 48, 모서리 10, 글자 16. 꺼짐 `surface`+1 `line-control`+`ink` 500, 켜짐 2 `primary`+`primary-soft`+`primary-pressed` 굵게, 오류 줄은 켜진 칩 테두리 `danger`. 다른 칩을 누르면 옮겨 가고 켜진 칩을 다시 눌러도 꺼지지 않는다. 묶음 `radiogroup`(라벨 “요일·시각 1 요일”), 칩 `radio`+`accessibilityState={{ selected, checked }}`, 칩 접근성 라벨 “월요일”. 칩 글자만 `maxFontSizeMultiplier` 1.5 |
| ScheduleSlotRow (#82) | 고정 일정의 요일·시각 한 줄. 카드(`surface`, 1 `line`, 모서리 16, 여백 12/16/16, 사이 12): 머리 “요일·시각 1”(label 굵게) + 오른쪽 trash 20 버튼 48(라벨 “요일·시각 1 삭제”, 줄이 2개 이상일 때만) → WeekdayPicker → PickerField “시각”(clock). 새 줄은 비어 있음(“시각을 골라 주세요”). 오류는 줄 맨 아래 alert 16 + caption `danger-ink`, 그 줄의 켜진 칩·시각 칸 테두리 `danger`. 줄 아래 secondary 48 꽉 채움 [plus + 요일·시각 추가](줄 수 제한 없음) |
| UploadProgress (#76) | 영상 올리기 진행 막대. 높이 8, 모서리 full, 트랙 `neutral-soft`. 올리는 중 채움 `primary`(받아들여진 바이트/전체, 정수 내림), 다시 연결하는 중 `warning-ink`로 멈춤, 영상 준비 중은 퍼센트 없이 너비 36% `line-control` 조각이 1.2초마다 지나감(동작 줄이기면 멈춤). `accessibilityRole="progressbar"` + `accessibilityValue={{ min: 0, max: 100, now }}`(라벨 “영상 올리기 진행률”), 준비 중은 `now` 없이 busy(라벨 “영상 준비 중”). 읽어 주기는 10% 단위 |
| VideoUploadRow (#76) | 고른 영상 하나의 올리기 상태 카드(S-15 1개, T-15 최대 3개). `surface`, 1 `line`(실패 1 `danger`), 모서리 16, 여백 12/16, 사이 12. 위 줄: 썸네일 96×54(시간 칩) + 제목 body-strong + [메타 caption: “영상 보관함에서 고름”·“갤러리”·“새로 촬영”] + 상태 줄(caption + 아이콘 16) + [빼기](T-15만, x 20 `ink-muted`, 터치 48, 라벨 “예시 영상 2 빼기”). 상태: 올리는 중(스피너 + “올리는 중 42%” `primary-pressed` + UploadProgress) · 다시 연결하는 중(refresh + “다시 연결하는 중” `warning-ink` + 멈춘 막대 + “연결되면 42%부터 이어서 올려요.”, S-15는 secondary [다른 영상 고르기]) · 영상 준비 중(clock + “영상 준비 중” `ink-muted` + 지나가는 막대 + “다 올렸어요. 재생할 수 있게 준비하고 있어요.”) · 준비됨(check-circle + “준비됐어요” `success-ink`, 썸네일에 재생 32, 누르면 전체 화면 재생) · 실패(alert + “올리지 못했어요” `danger-ink` + 이유 한 줄 body, S-15는 [다른 영상 고르기], T-15는 [빼기]). 상태 줄은 바뀔 때 읽힘(live region) |
| VideoSourcePicker (#76) | 영상 가져올 곳 타일. 같은 너비 그리드(사이 8), 타일 최소 높이 72·모서리 10·`surface`+1 `line-control`, 아이콘 24 `primary` 위 + label 14/500 아래. S-15 [새로 촬영][갤러리], T-15 [새로 촬영][갤러리][영상 보관함]. disabled(3개 붙임) `surface-sunken`+1 `line`+`ink-disabled`. 아래 caption(5분 안내). 5분 넘는 영상·기기 권한 꺼짐은 타일 위 InlineAlert |
| VideoPlayer (#76) | `video-playback` 주소(HLS) 16:9 재생. 바탕 `video-bg`, S-14 안 모서리 10, S-16 화면 너비 꽉 채움 모서리 0, T-16 검정 전체 화면. 컨트롤은 기기 기본(expo-video `nativeControls`), 아트보드의 아래 막대(시간 “0:12 / 1:30” micro 12 숫자 폭 고정, 위치 막대 4, 손잡이 12·터치 48, maximize 20)와 가운데 일시 정지 56은 자리 표시. 불러오는 중: 흰 스피너 32 + “영상 불러오는 중”. 실패: alert 28 흰색 + “영상을 재생하지 못했어요” + 흰 테두리 [다시 시도] 48(`video-playback`부터 다시) |
| LibraryVideoRow (#76) | T-16 영상 한 줄. 한 카드 안에 줄 쌓기(줄 사이 1 `line`), 여백 16, 사이 12. 위: 썸네일 버튼 128×72(재생 32 + 시간 칩 `m:ss`, 라벨 “11월 22일 (일) 영상 재생, 0:33”) + “11월 22일 (일) 올림” body-strong + “길이 0:33” caption + [‘이 숙제에 붙임’ primary 배지]. 아래: 같은 너비 버튼 둘(높이 48, 사이 8) secondary [숨기기](eye-off) · [고르기](check, `surface`+1 `primary`+`primary-pressed` 글자). 이미 붙인 영상은 [붙였어요] disabled. 버튼 접근성 라벨은 날짜를 붙인다(“11월 22일 (일) 영상 고르기”) |
| TimeMarkerBar (#83) | 시점 코멘트 위치 줄. 재생 컨트롤이 기기 기본(`nativeControls`)이라 VideoPlayer 바로 아래에 같은 폭(390)으로 붙인다. 높이 32, 바탕 `video-bg`, 위 1px 흰 12% 선, 좌우 16 안쪽 트랙 2(흰 24%). 시점 코멘트마다 표시 4×16·모서리 full·`primary-soft`, 가로 위치 = 16 + (너비 − 32) × `at_sec` / 영상 길이. T-18에서 멈춘 동안 새 코멘트 자리: 원 14, 테두리 2 흰색, 속 `video-bg`(시점을 빼면 사라짐). 표시는 누르지 않는다(누르는 곳은 코멘트 줄 시점 버튼). 묶음 라벨 “시점 표시, 시점 코멘트 2개”(없으면 “시점 표시, 시점 코멘트 없음”), 표시마다 라벨 “0:52”, 새 자리 “새 코멘트 시점 0:52”. 길이를 받기 전에는 트랙만 |
| FeedbackCommentRow (#83) | 피드백 코멘트 한 줄(S-16·T-18 “피드백” 카드 안, 줄 사이 1 `line`). 여백 16, 사이 12, 위 정렬. [시점 버튼] + 글(body, 줄바꿈) + 작성 시각(caption `ink-muted`, “11월 20일 (금) 오후 8:15”, 오늘은 “오늘 오후 12:04”). 시점 버튼: 보이는 칩 32·모서리 full·좌우 10·`primary-soft`, play 14 + “0:52”(label 14/500 `primary-pressed`, 숫자 폭 고정), 터치 48, role button, 라벨 “0:52 위치로 이동”. 텍스트 코멘트는 시점 버튼 없이 글부터. 방금 보낸 줄은 바탕 `primary-soft` 1초(칩은 `surface`) 뒤 300ms로 `surface`. 수정·삭제 메뉴 없음. 빈 카드: inbox 원 48(`neutral-soft`) + 제목 body-strong + 설명 caption, 가운데, 여백 24/16 |
| FeedbackComposer (#83) | T-18 하단 고정 코멘트 입력(키보드 위에 붙음). `surface`, `shadow-bottom-bar`, 여백 12/20, 줄 사이 8. 위 줄: 멈춤이면 시점 칩(32, 모서리 full, `primary-soft`, clock 16 + “0:52 시점에 달아요” label 14/500 `primary-pressed` + x 16 버튼 터치 48 라벨 “시점 빼기”), 재생 중·재생 전이면 caption “영상을 멈추면 그 시점에 코멘트를 달아요.”, 멈춘 뒤 시점을 빼면 caption “시점 없이 보내요. 영상을 다시 멈추면 시점이 붙어요.” 입력 줄: 여러 줄 입력(최소 48, 4줄까지 늘고 그 뒤 스크롤, 모서리 10, 여백 12/14, 글자 16, 라벨 “피드백 코멘트”, placeholder “코멘트를 써 주세요”, 테두리 1 `line-control` → 글 있음 2 `primary` → 1,000자 넘음 2 `danger`) + primary [보내기] 48(좌우 18). [보내기] disabled: 공백을 지운 글이 비었거나 1,000자 넘음, 보내는 중. 900자부터 입력 아래 오른쪽 “950 / 1,000”(caption `ink-muted`), 넘으면 왼쪽 “1,000자까지 보낼 수 있어요.”와 숫자 모두 `danger-ink`. 보내는 중: 입력 `surface-sunken` 읽기만, x disabled, 버튼 “보내는 중”(스피너 18, busy). 실패: 입력 위 InlineAlert “코멘트를 보내지 못했어요. 쓴 글은 그대로 있어요. 다시 보내 주세요.” |
| SubmissionPager (#83) | T-18 이전·다음 제출. secondary 버튼 둘(48, 같은 너비, 사이 8, label 14 굵게) [chevron-left 이전 제출] · 가운데 “2 / 3”(caption `ink-muted`, 숫자 폭 고정, 최소 40) · [다음 제출 chevron-right]. 첫 제출 [이전 제출], 마지막 제출 [다음 제출] disabled(Button disabled 모양). nav 라벨 “제출 넘기기” |
| AppBar 채팅방 변형 (#84) | 채팅방(S-18·S-21·T-22 방)만 오른쪽에 more 24 버튼(터치 48, 라벨 “채팅방 메뉴”). 제목 칸 두 줄: 방 이름(title-2, 한 줄 말줄임) + [알림을 껐으면 bell-off 16 `ink-muted`, 라벨 “알림 끔”] / micro 12 `ink-muted` “단체 · 참여자 6명”·“단체 · 내 채팅방 · 참여자 6명”(트레이너)·“1:1” |
| ChatListItem (#84) | S-17·T-22 목록 한 줄, 줄 전체 role button. 최소 높이 72, 여백 12/20, `surface`, 줄 사이 1 `line`. 왼쪽 48: 단체 = 모서리 16 사각 `primary-soft`+users 24, 1:1 = 상대 사진 원 48(탈퇴 `neutral-soft`+user). 위 줄: 배지 ‘단체’(primary)/‘1:1’(neutral) + 이름 body-strong(말줄임) + 시각 caption. 아래 줄: 마지막 메시지 label 14 `ink-muted` 한 줄(단체에서 남의 메시지면 “보낸 사람: ” 앞붙임) + [bell-off 14 + “알림 끔” micro]. 시각: 오늘 “오후 7:12”, 어제 “어제”, 올해 “11월 20일”, 그 전 “2025. 3. 2.”. 메시지 없는 방은 “아직 메시지가 없어요”. 라벨 “단체, 한소리, 한소리: …, 오후 7:12, 알림 끔” |
| ChatBubble (#84) | 메시지 목록 바탕 `surface-sunken`, 좌우 16, 사이 12, 아래가 최신. 남의 메시지: 사진 32(터치 48, 라벨 “닉네임 정보 보기”, 누르면 ProfileSheet) + 닉네임 label 14 굵게 + [‘트레이너’ 배지] → 말풍선 `surface`·1 `line`·모서리 4/16/16/16·여백 10/14·body 16·최대 264 + 시각 micro 12(숫자 폭 고정). 내 메시지: 오른쪽, 이름·사진 없음, `primary`+흰 글자, 모서리 16/4/16/16, 시각은 왼쪽. 탈퇴: 사진 `neutral-soft`+user 16, “탈퇴한 사용자”(label 500 `ink-muted`). 가린 메시지(트레이너만): `surface-sunken`+1 점선 `line-control`, eye-off 14 + “가린 메시지” micro, 글 `ink-muted`. 길게 누르는 동안·메뉴가 열린 동안 `primary-soft`+1 `primary`. 날짜 구분 칩(“12월 11일 (금)”, micro, `neutral-soft`, 모서리 full, 여백 4/12). 묶기 없음 |
| ChatComposer (#84) | FeedbackComposer에서 시점 줄을 뺀 모양. 하단 고정 `surface`+`shadow-bottom-bar`, 여백 12/20. 여러 줄 입력(최소 48, 4줄까지, 모서리 10, 라벨 “메시지”, placeholder “메시지를 써 주세요”, 테두리 1 `line-control` → 글 있음 2 `primary` → 1,000자 넘음 2 `danger`) + primary [보내기] 48. disabled: 공백을 지운 글이 비었거나 1,000자 넘음, 보내는 중. 900자부터 “950 / 1,000”. 사진·첨부 버튼 없음. 실패는 입력 위 InlineAlert, 글은 그대로 |
| RestrictionNotice (#84) | 이용 제한 중 입력 칸 자리. 같은 하단 영역 안 `surface-sunken` 상자(모서리 10, 여백 12/16): lock 20 `ink-muted` + “이용이 제한되어 메시지를 보낼 수 없어요”(body-strong) + caption “메시지는 계속 읽을 수 있어요. 궁금한 점은 이메일로 문의해 주세요.” + 메일 버튼(mail 20 + `EXPO_PUBLIC_SUPPORT_EMAIL`, 높이 48, 1 `line-control`, `mailto:`). `role="status"` |
| ProfileSheet (#84) | BottomSheet, 제목 줄 없이 닫기만. 사진 80 + 닉네임 title-2 + [‘트레이너’ 배지] → [1:1 대화] primary 52(message 20) → secondary 48 같은 너비 [신고](flag) [차단](ban) [+ 트레이너의 자기 단체 방 학생이면 [내보내기](user-minus, `danger-ink`)]. 내 줄·탈퇴한 사용자는 시트를 열지 않는다. 이미 차단한 사람은 [차단] 대신 disabled “차단함”. [1:1 대화]를 누르는 동안 busy “여는 중” |
| ReportSheet (#84) | BottomSheet “메시지 신고”/“사용자 신고”. caption “신고 이유를 골라 주세요. 운영자가 확인한 뒤 처리해요.” → 라디오 줄 56 다섯 개(링 24, 켜짐 `primary`+굵게, role radio) → 기타면 TextField 여러 줄 “신고 내용”(최소 96, placeholder “어떤 점이 문제인지 적어 주세요”, 도움말 “기타를 고르면 내용을 꼭 써 주세요.”, 500자) → 하단 [신고하기]. 보내는 `reason`은 고른 사유 글 그대로, 기타는 “기타: ” + 입력한 글. 완료(“신고를 받았어요”)·이미 신고함(“이미 신고했어요”)은 같은 시트 안 결과 화면(원 64 + 제목 + 설명 + 메일 버튼 + [확인]). 그 밖의 실패는 시트 위 InlineAlert “신고하지 못했어요. 다시 시도해 주세요.” |
| BellButton (#85) | 학생 홈(S-04) 맨 위 높이 56 줄(바탕 없음, 오른쪽 여백 8)의 오른쪽 끝 버튼. 터치 48, bell 24 `ink`. 읽지 않은 알림이 있으면 아이콘 오른쪽 위 점 10 `primary` + 테두리 2 `surface-sunken`(버튼 기준 top 10·left 27), 숫자 없음. 라벨 “알림, 읽지 않은 알림 있음” / “알림”, role button. 인사말은 그 아래(위 여백 0). 홈 로딩·오류·빈 화면에도 같은 자리. 트레이너 홈(T-06)에는 없다 |
| NotificationRow (#85) | C-06 한 줄, 줄 전체 role button. 최소 높이 72, 여백 12/20, `surface`, 줄 사이 1 `line`. 아이콘 원 40 + 아이콘 20(숙제 music, 피드백 message, 수강권 ticket, 일정 calendar, 모르는 종류 bell): 읽지 않음 `primary-soft`+`primary-pressed`, 읽음 `neutral-soft`+`ink-muted`. 가운데 고정 문구 body 16(읽지 않음 700, 읽음 400, 줄바꿈) + 받은 시각 caption `ink-muted`. 오른쪽 [읽지 않음이면 점 8 `primary`] + chevron-right 20 `line-control`. 라벨 “읽지 않음, 연습 영상에 피드백이 달렸어요, 오늘 오후 7:42” / 읽은 줄은 “읽지 않음, ” 없이. 시각: “오늘 오후 7:42”·“어제 오후 9:30”·“12월 8일 (화) 오후 8:51”·올해가 아니면 “2025년 3월 2일 (일) 오후 1:00”(Asia/Seoul). 모르는 종류 문구 “새 알림이 왔어요” |

상태 배지:

| 영역 | 글자 | 값 | 톤 |
|---|---|---|---|
| 수강권 | 일정 대기 | tickets.status = waiting_schedule | warning |
| 수강권 | 진행 중 | tickets.status = active | primary |
| 수강권 | 종료 | tickets.status = ended | neutral |
| 회차 종류 (#71) | 1:1 / 그룹 | lesson_sessions.group_class_id 없음 / 있음 | primary |
| 회차 (#71) | 취소됨 | lesson_sessions.status = canceled | neutral |
| 회차 (#73) | 보강 회차 | lesson_sessions.kind = makeup (T-13 머리) | primary |
| 숙제 | 미제출 | 제출 기록 없음 (HW-11) | neutral |
| 숙제 | 제출됨 | 제출 기록 1개 이상 (HW-11) | success |
| 숙제 마감 | 마감 임박 | 마감 24시간 이내·미제출 (결정 2026-11-22) | warning |
| 숙제 마감 | 마감 지남 | 마감 지남·미제출. 마감 뒤에도 제출할 수 있다 (결정 2026-11-22) | danger |
| 출결 | 미체크 | session_attendees.attendance = none이고 회차가 끝남(`ends_at` 지남, ATT-03). 시작 전·진행 중 회차의 none은 배지 없음 (#71) | warning |
| 출결 | 출석 | attendance = present | success |
| 출결 | 결석 | attendance = absent | danger |
| 출결 | 보강 | attendance = makeup | primary |
| 출결 | 사전 취소 | attendance = pre_canceled | neutral |
| 환불 요청 | 요청됨 | refund_requests.status = requested | warning |
| 피드백 | 피드백 n개 | feedback_comments 수 | primary |
| 영상 보관함 (#76) | 이 숙제에 붙임 | T-16에서 지금 T-15에 붙인 영상 | primary |
| 채팅 방 종류 (#84) | 단체 | chat_rooms.kind = group | primary |
| 채팅 방 종류 (#84) | 1:1 | chat_rooms.kind = direct | neutral |
| 채팅 보낸 사람 (#84) | 트레이너 | 보낸 사람·참여자가 트레이너 (AUTH-08) | primary |
| 채팅 참여자 (#84) | 나 | 참여자 목록의 내 줄 | neutral |

톤: neutral = `neutral-soft`/`ink-muted`, primary = `primary-soft`/`primary-pressed`, success = `success-soft`/`success-ink`, warning = `warning-soft`/`warning-ink`, danger = `danger-soft`/`danger-ink`.

아이콘: 24px, 선 굵기 2, 둥근 끝의 선 아이콘(예: lucide-react-native, 제안). home, search, music(레슨 탭), chat, user, users(학생 탭), calendar(일정), chevron-left/right, clock, pin, video, message, check, refund, alert, lock, inbox, refresh, play(채운 삼각형). #54 추가: chevron-down, sort, more, camera, link, flag, pencil, trash, x, shield. #79 추가: briefcase(개인사업자), building(법인), mail(문의처), x-circle(거절). #81 추가: copy(링크 복사), share(공유하기), settings(설정), info(InfoNote). #82 추가: plus(요일·시각 추가). #76 추가: image(갤러리), film(영상 보관함), eye-off(숨기기), maximize(전체 화면), pause(일시 정지, 채운 막대 둘), check-circle(준비됐어요). #84 추가: bell(알림 켜기), bell-off(알림 끄기·알림 끔), log-out(나가기), ban(차단), user-minus(내보내기). #85 추가: ticket(수강권 1회 남음 알림). bell은 #84에 있다. 영상 올리기 상태는 배지가 아니라 VideoUploadRow 상태 줄(아이콘 + 글자)로 보인다.

## 4. 화면 (모바일 390 폭 아트보드)

캔버스의 행마다 화면 하나, 열마다 상태 하나다. 기본 상태의 아트보드는 스크롤 끝까지 길게 그렸다.

| 화면 | 아트보드(상태) | 근거 |
|---|---|---|
| S-01 트레이너 프로필 | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-Main) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S01-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S01-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S01-error) · [볼 수 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S01-unavailable) · [파일럿 링크(시작하기)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S01-pilot) · [파일럿 링크: 시작하는 중(#81)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S01-joining) · [파일럿 링크: 수강 시작 실패·[다시 시도](#81)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S01-join-error) | TRN-01~09, PAY-02, DM-01, PLT-02, PLT-07, ADM-02 |
| S-04 학생 홈 | [기본(종 버튼·읽지 않은 알림 점, #85)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S04-default) · [빈 화면(일정 대기)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S04-empty) · [빈 화면(수강권 모두 끝남)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S04-ended) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S04-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S04-error) · [일정 대기(수강권 없는 수강 관계, #81)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S04-pilot-waiting) · [파일럿 수강권 발급 뒤·다가오는 레슨 없음(#82)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S04-pilot-issued)  · [알림 권한 창(첫 진입, #85)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S04-permission)| SCH-09, HW-11, PAY-05, PAY-07, NOTI-01, NOTI-02 |, PLT-03
| S-14 숙제 상세 | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S14-default) · [빈 화면(예시 영상·제출 없음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S14-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S14-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S14-error) · [권한 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S14-forbidden)  · [예시 영상 영상 준비 중(#76)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S14-video-preparing) · [예시 영상 그 자리 재생(#76)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S14-video-playing) · [제출 뒤 돌아옴·토스트(#76)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S14-submitted) | HW-02, HW-07, HW-12, NFR-04 |
| T-06 트레이너 홈 | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T06-default) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T06-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T06-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T06-error) | ATT-04, PAY-05, PAY-10 |
| T-11 일정 (#71) | [기본(목록)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T11-default) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T11-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T11-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T11-error) | SCH-09, ATT-03 |
| T-12 레슨 회차 상세 (#71) | [기본(지난 그룹 회차)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T12-default) · [빈 화면(숙제 없음, 출결 미체크)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T12-empty) · [취소된 회차](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T12-canceled) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T12-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T12-error) · [권한 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T12-forbidden) · [진행 중 회차(출결 체크 가능, #73)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T12-ongoing) | SCH-03, SCH-06, SCH-09, ATT-03, ATT-05, HW-01 |
| T-15 숙제 등록 (#71) | [기본(설명 전)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-default) · [입력함](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-filled) · [마감 기본값 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-no-due) · [저장 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-saving) · [학생 연결 실패](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-link-error) · [등록 실패](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-save-error) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-error) · [권한 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-forbidden) | HW-01~05 |
| T-17 숙제 제출 현황 (#71) | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T17-default) · [빈 화면(제출 없음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T17-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T17-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T17-error) · [권한 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T17-forbidden) | HW-07, HW-11, HW-12 |
| T-18 제출 영상 피드백 (#83) | [기본(멈춤 0:52·시점 붙음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-default) · [시점 뺌·질문 없음·첫 제출](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-no-time) · [코멘트 없음(마지막 제출)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-empty) · [보내는 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-sending) · [보낸 뒤(목록에 바로 보임)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-sent) · [보내기 실패](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-send-error) · [1,000자 넘음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-too-long) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-error) · [권한 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T18-forbidden) · 영상 불러오는 중·재생 실패는 S-16과 같은 플레이어 안 상태 | HW-07, HW-10, HW-12, HW-13, NFR-04 |
| S-15 숙제 제출 (#76) | [기본(고르기 전)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-default) · [5분 넘는 영상 고름](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-too-long) · [올리는 중(진행률)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-uploading) · [다시 연결하는 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-reconnecting) · [영상 준비 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-processing) · [준비됨](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-ready) · [제출하는 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-submitting) · [제출 실패](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-submit-error) · [실패·[다른 영상 고르기]](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-failed) · [뒤로 가기 확인](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-leave-confirm) · [권한 없음(카메라·사진 접근)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-permission) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S15-error) | HW-06, HW-08, HW-09, HW-13, NFR-03 |
| S-16 제출 상세 (#76 재생, #83 피드백) | [기본(시점 표시·피드백 3개)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S16-default) · [피드백 없음(#83)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S16-no-feedback) · [영상 불러오는 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S16-loading) · [재생 실패·[다시 시도]](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S16-error) · [권한 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S16-forbidden) | HW-10, HW-12, NFR-04, NOTI-02 |
| T-15 숙제 등록 — 예시 영상 (#76) | [붙이기 전](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-video-default) · [5분 넘는 영상 고름](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-video-too-long) · [올리는 중(1개 준비됨)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-video-uploading) · [3개 붙임·다시 연결하는 중·영상 준비 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-video-full-preparing) · [3개 모두 준비됨](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-video-ready) · [붙인 영상 실패·[빼기]](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-video-failed) · [올리는 중 뒤로 가기 확인](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T15-video-leave-confirm) · 로딩·오류·권한 없음·저장 중·등록 실패는 #71 T-15 상태와 같다 | HW-02, HW-04, HW-05, HW-08, HW-09, NFR-03 |
| T-16 영상 보관함 (#76) | [기본(최근 올린 순)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T16-default) · [줄의 영상 재생](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T16-playing) · [[숨기기] 확인](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T16-hide-confirm) · [숨긴 뒤·토스트](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T16-hidden) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T16-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T16-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T16-error) · 권한 없음은 없다(내 영상만 읽음) | HW-05, NFR-04 |
| T-13 출결 체크 (#73) | [기본(1:1, 고르기 전)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-default) · [그룹(진행 중, 사전 취소 포함)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-group) · [보강 회차](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-makeup) · [저장 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-saving) · [저장 실패(고른 값 유지)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-save-error) · [이미 기록됨(읽기 전용)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-recorded) · [시작 전 회차(기록 불가)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-not-started) · [취소된 회차(기록 불가)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-canceled) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-error) · [권한 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T13-forbidden) | ATT-01, ATT-02, ATT-03, 결정 2026-12-09 (1)(3) |
| T-07 학생 목록 (#73) | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T07-default) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T07-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T07-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T07-error) · [수강권 발급 전 학생(파일럿, #82)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T07-pilot) | PAY-05, PAY-08 |, PLT-03
| T-08 학생 상세 (#73) | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T08-default) · [수강권 모두 끝남(개인정보 칸 없음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T08-ended) · [본인인증 정보 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T08-no-identity) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T08-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T08-error) · [권한 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T08-forbidden) · [수강권 없음·[일정 입력](파일럿, #82)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T08-no-ticket) · [수강권 발급 뒤·토스트(#82)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T08-issued) | AUTH-09, PAY-08, ATT-05, HW-11, 결정 2026-12-08 (8) |, PLT-03
| T-09 수강권 발급 (#82, 파일럿 학생) | [기본(입력 전)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-issue-default) · [입력함(2줄)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-issue-filled) · [칸 오류(횟수·길이·시작일)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-issue-field-error) · [요일·시각 중복](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-issue-duplicate) · [발급 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-issue-saving) · [유효기간 넘음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-issue-exceeds) · [파일럿 아님](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-issue-not-pilot) · [발급 실패·[다시 시도]](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-issue-network) · [로딩(세 모드 같음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-loading) · [오류(세 모드 같음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-error) | SCH-01, PLT-03, PLT-04, PLT-05, STL-06 |
| T-09 일정 입력 (#82, 결제한 일정 대기) | [기본(입력 전)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-first-default) · [입력함](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-first-filled) · [칸 오류(시작일·중복)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-first-field-error) · [저장 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-first-saving) · [유효기간 넘음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-first-exceeds) · [저장 실패·[다시 시도]](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-first-network) | SCH-01, PAY-05 |
| T-09 일정 수정 (#82, 1:1 정기권) | [기본(지금 일정 채움)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-change-default) · [바꿈(토 → 목)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-change-edited) · [칸 오류(적용일·중복)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-change-field-error) · [저장 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-change-saving) · [유효기간 넘음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-change-exceeds) · [저장 실패·[다시 시도]](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T09-change-network) | SCH-03, SCH-04, ATT-02 |
| T-01 가입 신청 (#79) | [기본(고르기 전)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T01-default) · [개인을 고름](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T01-individual) · [개인사업자·번호 입력](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T01-business) · [입력 오류(사업자등록번호)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T01-number-error) · [신청 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T01-saving) · [신청 실패(입력값 유지)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T01-save-error) | AUTH-04(파일럿 예외) |
| T-02 승인 대기 홈 (#79) | [기본(가입 직후, 이름 없음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T02-default) · [프로필을 채움](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T02-filled) · [거절](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T02-rejected) · [로딩(가입 상태 확인 중)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T02-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T02-error) | AUTH-05, 팀장 결정 2026-12-10 (5) |
| T-03 프로필 편집 (#79) | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T03-default) · [가입 직후(비어 있음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T03-empty) · [입력 오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T03-input-error) · [사진 올리는 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T03-uploading) · [사진 올리기 실패](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T03-upload-error) · [저장 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T03-saving) · [저장 실패(입력값 유지)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T03-save-error) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T03-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T03-error) | TRN-01, TRN-08, MKT-07, 팀장 결정 2026-12-10 (6) |
| C-02 로그인 | [기본(iOS)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C02-ios) · [기본(Android)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C02-android) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C02-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C02-error) | AUTH-01 |
| C-03 본인인증 앞뒤 안내 | [인증 전 안내](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C03-before) · [결과 확인 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C03-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C03-error) · [만 19세 미만](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C03-underage) · [이미 가입한 계정(카카오)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C03-already) | AUTH-03 |
| C-04 역할 선택 (#79) | [기본(고르기 전)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C04-default) · [학생을 고름](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C04-selected) · [트레이너를 고름](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C04-trainer) · 앞 단계의 가입 상태 확인 중·오류는 [T-02 로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T02-loading)·[T-02 오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T02-error)와 같다 | AUTH-02 |
| C-05 프로필 설정 (#79) | [기본(학생, 비어 있음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C05-default) · [입력함](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C05-filled) · [트레이너([다음] → T-01)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C05-trainer) · [링크 진입(학생 고정)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C05-link) · [입력 오류(닉네임)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C05-nickname-error) · [사진 올리는 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C05-uploading) · [사진 올리기 실패](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C05-upload-error) · [저장 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C05-loading) · [저장 실패(입력값 유지)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C05-error) | AUTH-02, AUTH-06, CHAT-04 |
| S-05 첫 홈 | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S05-default) · [링크 확인 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S05-loading) · [링크 오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S05-link-error) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S05-error) | MKT-01 |
| S-03 시작 완료 (#81 파일럿) | [파일럿 링크(수강권 요약 없음, #84 단체 채팅방 안내 한 줄)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S03-pilot) | PAY-05, PLT-03, CHAT-03, 팀장 결정 2026-12-11 (5) |
| C-01 링크 진입 (#81) | [트레이너·운영자 계정(학생 계정에서만 안내)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C01-student-only) · 그 밖의 링크 진입은 S-01 [파일럿 링크](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S01-pilot)·[볼 수 없음](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S01-unavailable), S-05 붙여 넣기는 기존 S-05 상태 | TRN-02, NFR-05, AUTH-02 |
| T-23 내 정보 (#81 최소) | [기본(링크 공유만 동작)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T23-default) · [다른 줄을 누름(준비 중이에요)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T23-preparing) | TRN-02, 팀장 결정 2026-12-11 (7) |
| T-05 프로필 링크 공유 (#81) | [기본(approved)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T05-default) · [링크를 복사함(토스트)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T05-copied) · [[공유하기] → 기기 공유 시트](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T05-share) · [정지(suspended)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T05-suspended) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T05-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T05-error) | TRN-02, ADM-02, 팀장 결정 2026-12-11 (1)(2)(7) |
| S-20 트레이너 찾기 | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-default) · [필터 적용](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-filtered) · [지역 고르기](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-sheet-region) · [장르 고르기](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-sheet-genre) · [가격대 고르기](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-sheet-price) · [정렬 고르기](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-sheet-sort) · [빈 화면(조건에 맞는 트레이너 없음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-empty-filter) · [빈 화면(트레이너 없음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S20-error) | MKT-01~05, MKT-07, MKT-08, TRN-08 |
| S-17 채팅 목록 (#84) | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S17-default) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S17-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S17-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S17-error) | CHAT-01, CHAT-08, DM-01 |
| T-22 채팅 목록 (#84) | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-default) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-error) | CHAT-01, CHAT-08, DM-01, DM-02 |
| S-18 채팅방 (#84, 학생) | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-default) · [알림 끔(토스트)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-muted) · [방 메뉴](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-menu) · [참여자 목록](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-participants) · [프로필 시트](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-profile) · [나가기 확인](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-leave-confirm) · [차단 확인](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-block-confirm) · [대화를 열 수 없어요](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-not-allowed) · [메시지 길게 누름](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-message-menu) · [신고 사유](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-report) · [신고 기타 입력(사용자 신고)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-report-other) · [신고 완료·문의처 이메일](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-report-done) · [이미 신고했어요](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-report-already) · [보내기 실패](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-send-error) · [이용 제한](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-restricted) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S18-error) | CHAT-03~08, DM-03, DM-05, DM-07, ADM-04, AUTH-06, AUTH-08 |
| T-22 단체 채팅방 (#84, 트레이너 관리자) | [기본·가린 메시지](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-room) · [메시지 길게 누름(신고·가리기)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-message-menu) · [가리기 확인](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-hide-confirm) · [학생 프로필 시트(내보내기)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-profile) · [내보내기 확인](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-kick-confirm) · [방 메뉴(나가기 없음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-T22-menu) · 신고·보내기 실패·이용 제한·로딩·오류는 S-18과 같음 | CHAT-06, CHAT-07, CHAT-08 |
| S-21 1:1 대화 (#84) | [트레이너와(프로필 버튼·이전 메시지 불러오는 중)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S21-default) · [학생끼리(알림 끔)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S21-student) · [방 메뉴(알림 켜기·나가기 없음)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S21-menu) · 신고·차단·보내기 실패·이용 제한·로딩·오류는 S-18과 같음 | DM-01~07 |
| C-06 알림 목록 (#85) | [기본(읽지 않음 2개)](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C06-default) · [더 불러오는 중](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C06-loading-more) · [더 불러오기 실패](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C06-more-error) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C06-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C06-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C06-error) · [볼 수 없는 알림](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-C06-unavailable) · 권한 없음은 없다(내 알림만 읽음) | NOTI-02 |
| 푸시 문구 (#85) | [종류별 제목·본문](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-PUSH-copy) | NOTI-02, CHAT-08, DM-06 |
| S-22 후기 목록 | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S22-default) · [다른 사람 후기 메뉴](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S22-menu) · [신고](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S22-report) · [내 후기 메뉴](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S22-my-menu) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S22-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S22-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S22-error) | REV-01~06 |
| S-13 숙제 목록 | [기본](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S13-default) · [트레이너로 거름](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S13-filtered) · [빈 화면](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S13-empty) · [로딩](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S13-loading) · [오류](https://claude.ai/artifact/PUswzb8Yft4ytPKsd5DKv8#artboard-S13-error) | HW-11, 화면 1장(트레이너별 거르기, 레슨 탭 숙제/일정) |

화면별 요소(`docs/screens.md` 항목과 대응):

- **S-01**: 사진·이름·지역·장르·후기 수 → 소개·노래 영상(가로 스크롤, 최대 3개) → 소개글 → 경력 → 레슨 장소 → 레슨 상품(1:1 / 그룹 전환, 정기권 회차별 가격·일회권 가격, 레슨 길이, 유효기간 1년) → 후기(최신 2개 + 'n개 모두 보기' → S-22) → 하단 고정 [문의하기 → S-21] [상품 고르기]. 상품 줄을 누르면 S-02. 파일럿 링크로 들어오면 레슨 상품 섹션이 없고 하단이 [문의하기] [시작하기 → S-03]. 볼 수 없는 프로필(정지·잘못된 링크, ADM-02)은 '볼 수 없음' 상태.
  - **[시작하기] 누른 뒤** (#81): 시작하는 중 = [시작하기]가 스피너 + “시작하는 중…”, [문의하기]와 함께 disabled(busy). 성공(created) → S-03, 이미 수강 중(already_enrolled) → S-04로 바꿔 넣기(replace) + 토스트 “이미 수강 중인 트레이너예요”. 실패(연결 오류·서버 오류 모두 같은 모양) → main 맨 위에 InlineAlert “수강을 시작하지 못했어요. 잠시 뒤 다시 시도해 주세요.”(role alert, 스크롤 맨 위) + 하단 [문의하기] [다시 시도](primary, refresh 아이콘). [다시 시도]는 `join-trainer-link`만 다시 부른다(가입은 다시 하지 않음). 로그인 뒤 C-05를 거쳐 돌아와 실패한 경우도 같은 S-01 화면이다.
  - 파일럿 링크의 [문의하기]는 “준비 중이에요” 안내만(S-21 범위 밖).
- **S-04**: 인사말 → 재결제 배너(수강권 1회 남음일 때만) → 다가오는 레슨(→ S-11, 전체 → S-10) → 해야 할 숙제(미제출, 마감 임박 순, → S-14, 전체 → S-13) → 새로 온 피드백(→ S-16). 빈 화면은 두 가지다. 세 섹션(다가오는 레슨·해야 할 숙제·새로 온 피드백)이 모두 비었을 때, 끝나지 않은(`waiting_schedule`·`active`) 수강권이 있으면 ‘일정 대기’, 수강권이 모두 `ended`이면 ‘수강권 모두 끝남’(#63). 섹션 중 하나라도 내용이 있으면 기본 상태로 그리고 빈 섹션만 빈 카드다. 수강 중인 트레이너가 없는(수강 관계 0개) 홈은 S-05.
  - **일정 대기**: 끝나지 않은 수강권이 있거나, 수강권이 하나도 없는 수강 관계(파일럿 링크 합류 직후, #81)가 있을 때. 인사말 아래 “수강을 시작했어요.” → 다가오는 레슨에 수강권 카드(트레이너 이름 · 수강권 이름 + ‘일정 대기’ 배지, “트레이너가 일정을 입력하면 알려 드려요”, 6장 표. 수강권이 없는 수강 관계는 트레이너 이름 + ‘일정 대기’ 배지만, 수강권 이름 없음. 수강 관계마다 카드 하나, #81 아트보드 `S04-pilot-waiting`) → 해야 할 숙제 “지금 해야 할 숙제가 없어요. 레슨이 끝나면 트레이너가 숙제를 올려요.” → 새로 온 피드백 “아직 새 피드백이 없어요.”
  - **수강권 모두 끝남**(#63): 인사말 아래 “지금 듣고 있는 수강권이 없어요.” → 다가오는 레슨에 트레이너마다 카드 하나(그 트레이너의 가장 최근에 끝난 수강권: 트레이너 이름 · 수강권 이름 + ‘종료’ 배지(neutral), check 아이콘 `ink-muted`, “수강권이 끝났어요. 다시 배우고 싶다면 수강권에서 다시 결제할 수 있어요.”, secondary 버튼 [수강권 보기] 48 꽉 채움 → S-07) → 카드 아래 가운데 text 버튼 [다른 트레이너 찾기 ›] → 찾기 탭(S-20) → 해야 할 숙제 “지금 해야 할 숙제가 없어요.”(일정 대기의 둘째 문장은 빼고) → 새로 온 피드백 “아직 새 피드백이 없어요.” 끝나는 이유(소진·만료·환불)는 S-07에서 보여 주므로 홈에는 쓰지 않는다. 화면당 primary 하나 규칙에 따라 채운 버튼은 없다.
  - #63 범위: [수강권 보기](→ S-07)는 S-07이 범위 밖이라 누르면 “준비 중이에요” 안내만 뜬다(이동·데이터 쓰기 없음). [다른 트레이너 찾기]는 찾기 탭으로 바로 간다(S-05의 [트레이너 찾기]와 같음).
- **S-14**: 상태 배지(미제출/제출됨, 마감 임박) → 숙제 제목·트레이너·레슨 회차·마감일 → 예시 영상(있을 때) → 설명 → 내 제출 기록(→ S-16) → 하단 고정 [제출하기 → S-15]. 권한 없음은 HW-12(숙제를 받은 학생·트레이너·운영자만).
  - #76 예시 영상: 1개는 350 꽉 채움, 2~3개는 너비 300 카드 가로 스크롤(섹션 제목 “예시 영상 n개”). `ready` 카드를 누르면 그 자리에서 VideoPlayer로 바뀌어 `video-playback` 주소를 재생한다(전체 화면은 플레이어 컨트롤). `ready`가 아닌 카드는 “영상 준비 중”(disabled, 재생 요청 없음). 보관함에서 숨긴 영상도 그대로 보인다.
  - #76 제출 뒤: S-15에서 제출하면 S-14로 돌아와(뒤로 가기와 같은 전환) 다시 불러오고, 내 제출 기록 맨 위에 새 줄(“n번째 제출”, 제출 시각 · 영상 길이, ‘피드백 없음’)과 상태 배지 ‘제출됨’, Toast “제출했어요” 2초. 제출 기록 줄을 누르면 S-16.
- **C-02**: 글자 로고 “vocals”(로고 파일이 없어 글자로) + 한 줄 소개 → 아래쪽 카카오 · Apple(iOS만) · Google 버튼. 버튼 아래 “시작하면 이용약관과 개인정보 처리방침에 동의하게 돼요.”(두 낱말은 링크, PM 결정 2026-11-22. 문구는 스토어 제출 전 법률 확인 예정). 로딩은 누른 버튼에 스피너, 오류는 버튼 위 빨간 안내.
- **C-03**: 인증 창(포트원)은 그리지 않았다. 인증 전 안내([본인인증하기]), 결과 확인 중, 오류([다시 인증하기]), 만 19세 미만(AUTH-03, [처음으로] → C-02), 이미 가입한 계정(PM 결정 2026-11-22: 가입 수단을 알려 준다. “카카오로 가입한 계정이 있어요” + [카카오로 로그인] + [처음으로]. Apple·Google도 같은 모양에 그 버튼).
- **C-04** (#79): 앱바 “가입”(뒤로 가기 없음) → “어떻게 시작할까요?” → “학생” / “트레이너로 가입 신청” ChoiceCard 둘(라디오) → 아래쪽 가운데 text 버튼 [로그아웃](→ C-02). 고르기 전 [다음] disabled. 학생 → C-05, 트레이너 → C-05 → T-01(팀장 결정 2026-12-10 (1)). C-04는 저장하지 않으므로 저장 중·저장 실패 상태가 없다(가입 함수는 마지막 단계에서 한 번 부른다).
- **C-05** (#79): 앱바 “프로필 설정”(뒤로 가기: C-04, 링크 진입은 부른 화면) → [트레이너만 단계 caption “트레이너 가입 1/2 · 프로필”] → “프로필을 만들어 주세요” + “나중에 내 정보에서 고칠 수 있어요.” → AvatarPicker(“프로필 사진 고르기”/“바꾸기”, 선택 사항, 없으면 기본 이미지) → 닉네임 TextField(라벨 “닉네임”, placeholder “2~12자로 입력해 주세요”, 도움말 “단체 채팅방에서는 닉네임과 프로필 사진만 보여요.”, 오른쪽 “7/12”) → 하단 [완료](학생·링크 진입) / [다음](트레이너, 저장 없이 T-01로).
  - 닉네임은 앞뒤 공백을 지운 뒤 2~12자(중복 허용). 비었으면 마치는 버튼 disabled. 1자·13자 이상이면 칸에서 나가거나 버튼을 누를 때 오류 “닉네임은 2~12자로 입력해 주세요.”(오류 테두리, 버튼은 그대로 누를 수 있고 눌러도 부르지 않는다).
  - 사진 올리는 중: 원 위 스피너, 마치는 버튼 disabled. 실패: 위쪽 InlineAlert “사진을 올리지 못했어요. 다시 고르거나 사진 없이 시작해 주세요.”, 원은 이전 상태, 닉네임 유지.
  - 저장 중(학생·링크 진입): 버튼에 스피너 “저장하는 중…”, disabled. 저장 실패: InlineAlert “가입하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요.”, C-05에 남는다.
  - 링크 진입(#81이 부름): C-04 없이 학생 고정. 설명이 “학생으로 가입해요. 마치면 보던 화면으로 돌아가요.”로 바뀌고, 마치면 returnTo로 간다.
- **T-01** (#79): 앱바 “트레이너 가입 신청”(뒤로 가기: C-05, 닉네임 유지) → caption “트레이너 가입 2/2 · 가입 신청” → “사업자 유형을 골라 주세요” + “신청하면 운영자가 확인한 뒤 승인해요.” → ChoiceCard 셋(라디오, 제목 글자는 정확히 “개인” / “개인사업자” / “법인”, 아이콘 user / briefcase / building) → 사업자(개인사업자·법인)를 고르면 아래에 TextField “사업자등록번호”(placeholder “000-00-00000”, 숫자 키패드, 도움말 “숫자 10자리. 하이픈(-)은 넣어도 되고 빼도 돼요.”) → 하단 [신청하기]. 정산 계좌 칸은 없다(파일럿 예외).
  - [신청하기]는 유형을 고르기 전, 사업자인데 번호가 비었을 때 disabled. 하이픈을 뺀 숫자가 10자리가 아니면 누를 때 오류 “사업자등록번호 숫자 10자리를 입력해 주세요.” 개인으로 바꾸면 번호 칸이 사라지고 번호는 보내지 않는다.
  - 신청 중: “신청하는 중…” 스피너, disabled. 실패: InlineAlert “신청하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요.”, 고른 유형·번호 유지. 성공하면 T-02.
- **T-02** (#79): 탭바·뒤로 가기 없음, 앱바 글자 로고 “vocals”, 바탕 `surface-sunken`. “가입 신청을 받았어요” → 단계 카드 세 줄(✓ 가입 신청 “12월 10일에 신청했어요.” → clock 운영자 확인 + ‘운영자 확인 중’ 배지(warning) “확인이 끝나면 앱을 열 때 결과가 보여요.” → link 프로필 링크 열림(`ink-muted`) “승인되면 프로필 링크가 열려요.”) → “내 프로필” 카드(사진 56 + 이름 + 지역·장르, 이름이 없으면 “아직 이름이 없어요 / 이름·사진·지역·소개를 채워 두세요.”) + caption “승인 전에도 프로필을 고칠 수 있어요. 학생에게는 승인된 뒤에 보여요.” → 아래쪽 text 버튼 [로그아웃] → 하단 고정 [프로필 편집](→ T-03). 상품(T-04) 진입은 없다(#79 범위).
  - 거절(`rejected`): 가운데 원(x-circle, `neutral-soft`) + “가입 신청이 승인되지 않았어요” + “궁금한 점은 아래 이메일로 문의해 주세요.” + 메일 버튼(mail 아이콘 + `EXPO_PUBLIC_SUPPORT_EMAIL` 값 그대로, 누르면 메일 앱) → 하단 secondary [로그아웃]. 프로필 편집·다시 신청 없음. 아트보드의 주소는 예시다.
  - 로딩: 스켈레톤(“불러오는 중”), [프로필 편집] disabled. 오류: StateView “가입 상태를 불러오지 못했어요” + [다시 시도] + [로그아웃]. 로그인 직후 가입 상태를 확인하는 동안(C-04·T-02·T-06이 정해지기 전)도 이 로딩·오류 모양을 쓴다.
- **T-03** (#79): 앱바 “프로필 편집”(뒤로 가기: T-02), 탭바 없음. 위에서부터 AvatarPicker → 이름 TextField(라벨 “이름”, 도움말 “학생에게 보이는 이름이에요.”, “3/20”) → 지역(시·도 FilterChip 줄 바꿈 목록 → 고르면 아래 `surface-sunken` 상자에 그 시·도의 시·군·구 칩. 하나만 고르고, 고른 칩을 다시 누르면 지역을 비운다. 칩 목록은 `regions` 표에서 읽는다) → 장르(10개 칩, 여러 개, 켜지면 check 16) → 경력(여러 줄, “37/1,000”) → 소개글(여러 줄, 라벨 “소개글”, “/1,000”) → 레슨 장소(한 줄, “/200”) → SwitchRow “트레이너 찾기 목록에 보이기”(기본 켜짐, 설명 “끄면 링크로만 학생을 받아요. 목록에는 승인된 뒤부터 보여요.”) → 하단 [저장]. 소개 영상 칸은 없다(#76 뒤).
  - 입력 검사(팀장 결정 2026-12-10 (6)): [저장]은 항상 누를 수 있고, 누를 때 검사한다. 이름 비움 “이름을 입력해 주세요.”, 20자 넘음 “이름은 20자까지 쓸 수 있어요.”, 경력·소개글 “…은(는) 1,000자까지 쓸 수 있어요.”, 레슨 장소 “레슨 장소는 200자까지 쓸 수 있어요.” 오류 칸이 있으면 첫 오류 칸으로 스크롤하고 저장하지 않는다. 지역·장르는 비워 둘 수 있다.
  - 사진 올리는 중: [저장] disabled. 사진 실패: InlineAlert “사진을 올리지 못했어요. 다시 골라 주세요. 지금 사진은 그대로예요.” 저장 중: “저장하는 중…” disabled. 저장 실패: InlineAlert “저장하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요.” 저장에 성공하면 “저장했어요” 토스트를 띄우고 T-03에 남는다(뒤로 가기로 T-02).
  - 로딩(지역·장르·내 프로필 읽는 중): 스켈레톤(“불러오는 중”), [저장] disabled. 오류: StateView “프로필을 불러오지 못했어요” + [다시 시도].
- **S-05**: 학생 탭바(홈). 트레이너 찾기 카드([트레이너 찾기] → S-20) + 링크 붙여 넣기 카드(TextField + [링크 열기] → S-01). 링크 확인 중, 링크 오류, 화면 오류.
- **S-03 파일럿** (#81): 탭바·앱바 없음, 바탕 `surface`. 가운데 위쪽 성공 원 72(`success-soft` + check 36 `success-ink`) → “수강을 시작했어요”(title-1) + “이제 이 트레이너에게 레슨을 받을 수 있어요.”(body `ink-muted`) → 카드(사진 56 + 트레이너 이름 body-strong + caption “보컬 트레이너” + ‘일정 대기’ 배지, 아래 `surface-sunken` 상자에 clock 20 `warning-ink` + “트레이너가 일정을 입력하면 알려 드려요”) → 같은 상자 아래 chat 20 `primary-pressed` + “일정이 정해지면 트레이너의 단체 채팅방에도 들어가요”(body, #84, 상자 안 줄 사이 8, 좌우 12) → 하단 고정 [홈으로](primary) → S-04. 수강권 요약은 없다. 기기 뒤로 가기(Android)도 [홈으로]와 같다(S-01로 돌아가지 않는다).
- **C-01 학생 계정 전용** (#81): 트레이너·운영자 계정이 링크를 열면 그 역할의 첫 화면(트레이너 T-06, 운영자 첫 화면)으로 바꿔 넣고(replace) 그 위에 기기 기본 알림창(`Alert.alert`): 제목 “학생 계정에서만 열 수 있어요”, 본문 “트레이너 프로필 링크는 학생이 수강을 시작할 때 쓰는 링크예요. 지금 계정의 첫 화면으로 돌아왔어요.”, 버튼 [확인] 하나. 로그인 전에 [시작하기]를 눌러 C-02에서 트레이너 계정으로 로그인한 경우도 같다(합류 함수를 부르지 않음).
- **T-23** (#81 최소): 트레이너 탭바(내 정보). 머리: 사진 56 + 이름(title-1) + caption “트레이너”(누르는 동작 없음). 묶음 셋(묶음 제목 label `ink-muted`, 카드 안 ListItem 64, 아이콘 원 40 `surface-sunken` + 이름 body-strong + chevron-right): 레슨 — 프로필 편집 · 레슨 상품 · 링크 공유 / 학생과 정산 — 받은 후기 · 정산 계좌 · 정산 내역 / 앱 — 설정. 줄마다 role button, 이름은 줄 글자 그대로. [링크 공유]만 T-05로 가고, 나머지 줄은 `Alert.alert("준비 중이에요", "이 메뉴는 아직 열리지 않았어요.")`만 띄우고 T-23에 남는다. 링크 글자는 T-23에 보이지 않는다.
- **T-05** (#81): 앱바 “링크 공유”(뒤로 가기: T-23), 탭바 없음. “내 프로필 링크”(title-1) + “학생이 이 링크로 들어오면 내 프로필이 열리고, [시작하기]로 바로 수강을 시작해요.” → LinkBox `vocals://t/<link_slug>` → InfoNote “메신저에서는 링크가 바로 눌리지 않을 수 있어요. 학생에게 앱 홈의 ‘트레이너 링크’ 칸에 붙여 넣으라고 알려 주세요.” → “보내는 글” 섹션(카드: caption “[공유하기]를 누르면 이 글이 담겨요” + 공유 글 세 줄, 링크 줄은 `primary`) → 하단 고정 [링크 복사](secondary, copy) [공유하기](primary, share).
  - 공유 글(`Share.share({ message })`, 줄바꿈 `\n`): “{display_name} 트레이너의 보컬 레슨 프로필이에요.” / “vocals 앱 홈의 ‘트레이너 링크’ 칸에 이 글을 그대로 붙여 넣으면 프로필이 열려요.” / “vocals://t/{link_slug}”. ‘트레이너 링크’는 S-05 칸 라벨과 같은 낱말이다. `url` 필드는 쓰지 않는다(iOS에서 글이 빠지는 앱이 있어 message 한 곳에 넣는다).
  - [링크 복사]: 링크만 클립보드(`expo-clipboard`)에 넣고 Toast “링크를 복사했어요” 2초. 버튼 글자는 바뀌지 않는다. [공유하기]: 기기 공유 시트만 연다(카카오 SDK 없음, 카카오톡은 시트에 나온다). 시트를 닫거나 보낸 뒤에는 아무 안내도 띄우지 않는다.
  - 정지(`suspended`): StateView(lock, `neutral-soft`) “정지 중에는 링크로 프로필이 열리지 않아요” + “정지가 풀리면 이 화면에서 링크를 다시 복사하고 공유할 수 있어요.” 링크·LinkBox·InfoNote·하단 버튼 모두 없음. 로딩: 스켈레톤(“불러오는 중”), 하단 두 버튼 disabled. 오류: StateView “링크를 불러오지 못했어요” + “연결을 확인하고 다시 시도해 주세요.” + [다시 시도].
- **S-20**: 학생 탭바(찾기). 제목 → FilterChip 줄(지역·장르·가격대) → 결과 수 + SortSelect(후기 많은 순 기본) → TrainerListItem 목록(→ S-01). 시트 네 개(지역: 시·도 / 시·군·구 두 칸, 장르: 칩 여러 개, 가격대: 라디오 — 전체 · 3만 원 미만 · 3만~5만 원 · 5만~7만 원 · 7만 원 이상(1회당 가격, PM 결정 2026-11-22), 정렬: 라디오). 빈 화면 두 가지(조건에 맞는 트레이너 없음 + [필터 초기화], 등록된 트레이너 없음).
- **S-22**: 앱바 “후기”, “○○ 트레이너 후기 n개 · 최신순” → ReviewCard 목록. 다른 사람 후기 메뉴 → 신고하기 → 신고 시트(이유 입력, `reports.reason` 필수). 내 후기 메뉴 → 고치기(S-23) · 지우기.
- **S-17·T-22 목록** (#84): 탭 화면(탭바 ‘채팅’ 선택). 제목 “채팅”(title-1, 여백 24/20/12) → ChatListItem 목록(흰 판, 위아래 1 `line`), 마지막 메시지가 새로운 순. 나간 단체 방은 없다. 트레이너의 단체 방 이름도 자기 프로필 이름이고, 내 마지막 메시지는 “보낸 사람: ” 없이 보인다. 빈 화면 StateView(chat, `neutral-soft`): 학생 “아직 채팅방이 없어요” / “수강권이 생기면 그 트레이너의 단체 채팅방에 자동으로 들어가요. 1:1 대화는 단체 채팅방의 참여자 목록에서 열 수 있어요.” + secondary [트레이너 찾기](→ 찾기 탭), 트레이너 “아직 채팅방이 없어요” / “학생에게 첫 수강권이 생기면 내 단체 채팅방이 만들어지고 그 학생이 들어와요.”(버튼 없음). 로딩: 줄 4개 스켈레톤(“불러오는 중”). 오류: StateView “채팅 목록을 불러오지 못했어요” / “인터넷 연결을 확인하고 다시 시도해 주세요.” + [다시 시도]. 당겨서 새로고침. 목록은 탭에 돌아올 때마다 다시 읽는다(참여 행 실시간 반영 없음).
- **S-18·T-22 방·S-21 공통** (#84): AppBar 채팅방 변형 → 메시지 목록(ChatBubble, accessibilityLabel “메시지 목록”, inverted) → ChatComposer(또는 RestrictionNotice). 탭바 없음. 처음 최신 50개, 위 끝에 닿으면 이전 50개를 불러오고 그동안 맨 위에 스피너 18 + “이전 메시지 불러오는 중”(caption, progressbar). 더 없으면 아무것도 보이지 않는다. 로딩: 말풍선 자리 스켈레톤 4개 + 입력 disabled. 오류: 앱바 “채팅방”(메뉴 없음) + StateView “채팅방을 불러오지 못했어요” + [다시 시도].
  - 방 메뉴(BottomSheet “채팅방 메뉴”, 줄 56, 고르면 바로 닫힘): bell-off “알림 끄기” 또는 bell “알림 켜기” · users “참여자 목록” · 학생의 단체 방만 log-out “나가기”(`danger-ink`). 알림을 바꾸면 Toast “알림을 껐어요”/“알림을 켰어요”, 앱바 제목 옆 bell-off가 나타나거나 사라진다.
  - 참여자 목록(BottomSheet “참여자 n명”): 줄 64, 사진 40 + 닉네임 body-strong + 배지(‘트레이너’, 내 줄 ‘나’) + chevron-right. 순서: 트레이너 → 나 → 나머지 닉네임 가나다순 → 탈퇴한 사용자. 내 줄과 탈퇴한 사용자 줄은 버튼이 아니다(chevron 없음). 줄을 누르면 ProfileSheet로 바뀐다(시트 위에 시트를 쌓지 않음, 닫기는 방으로). S-21의 참여자 목록은 두 사람.
  - 메시지 길게 누름(BottomSheet “메시지”): 위에 인용 상자(`surface-sunken`, 모서리 10, 보낸 사람 caption 굵게 + 글 2줄) → flag “신고”(남의 메시지) · eye-off “가리기”(트레이너의 자기 단체 방만). 항목이 없으면(내 메시지 등) 시트를 열지 않는다.
  - 확인 창은 `Alert.alert`(제목·본문·[취소] style cancel·동작 버튼 style destructive). 나가기 “단체 채팅방에서 나갈까요?” / “나가면 이 방의 메시지를 볼 수 없어요. 이 트레이너의 수강권이 새로 생길 때까지 다시 들어오지 않아요.” [취소][나가기] → 성공하면 S-17로 돌아가 Toast “채팅방에서 나왔어요”. 차단 “○○ 님을 차단할까요?” / “차단하면 이 사람의 메시지가 보이지 않고 새 1:1 대화도 열 수 없어요. 차단은 풀 수 없어요.” [취소][차단] → 시트 닫고 그 사람의 메시지를 목록에서 바로 뺀다 + Toast “차단했어요”. 가리기 “이 메시지를 가릴까요?” / “학생에게는 이 메시지가 보이지 않아요. 가린 메시지는 되돌릴 수 없어요.” [취소][가리기] → 그 말풍선이 가린 메시지 모양으로 바뀜. 내보내기 “○○ 님을 내보낼까요?” / “내보내면 이 학생은 단체 채팅방의 메시지를 볼 수 없어요. 수강권이 새로 생겨도 자동으로 다시 들어오지 않아요.” [취소][내보내기] → 시트 닫고 Toast “내보냈어요”, 참여자 수 줄어듦.
  - 1:1 대화 열기 실패 Alert: `not_allowed` “대화를 열 수 없어요” / “지금은 이 사람과 1:1 대화를 열 수 없어요.” [확인]. `restricted` “새 대화를 열 수 없어요” / “이용이 제한된 동안에는 새 1:1 대화를 열 수 없어요.” [확인].
  - 보내기 실패 InlineAlert(입력 위, 글 유지): 네트워크·서버 “메시지를 보내지 못했어요. 쓴 글은 그대로 있어요. 다시 보내 주세요.” / `restricted` “이용이 제한되어 메시지를 보내지 못했어요. 쓴 글은 그대로 있어요.” / `forbidden_word` “보낼 수 없는 낱말이 들어 있어요. 글을 고쳐 다시 보내 주세요.” / `not_member` “이 채팅방에 참여하고 있지 않아 보낼 수 없어요.” / `invalid_body` “1,000자까지 보낼 수 있어요.”
  - 신고: ReportSheet. 문의처 이메일(`EXPO_PUBLIC_SUPPORT_EMAIL`)은 신고 완료·이미 신고함 결과와 RestrictionNotice에만 메일 버튼으로 보인다(디자인 결정). 값이 비어 있으면 메일 버튼과 “아래 이메일로 …” 문장을 뺀다.
- **S-21** (#84): 앱바 제목 = 상대 닉네임(트레이너는 프로필 이름, 탈퇴는 “탈퇴한 사용자”), 아래 “1:1”. 상대가 트레이너면 앱바 아래 줄(`surface`, 여백 8/12/8/20, 아래 1 `line`): 사진 32 + 이름 label 14 굵게 + ‘트레이너’ 배지 + 오른쪽 secondary [프로필 보기](user 18, 높이 40·터치 48, 라벨 “트레이너 프로필 보기”) → S-01. 학생끼리면 이 줄이 없고 화면 어디에도 이름에 “프로필”이 든 버튼이 없다(“프로필”은 S-01로 가는 버튼에만 쓴다). 방 메뉴는 알림 끄기·켜기 · 참여자 목록(나가기 없음).
- **T-22 방** (#84): S-18과 같고, 부제 “단체 · 내 채팅방 · 참여자 6명”, 메뉴에 나가기 없음, 가린 메시지가 보이고(가린 메시지 모양), 길게 누르면 신고·가리기, 학생 프로필 시트에 [내보내기]. 트레이너 자신의 메시지는 오른쪽(내 메시지). 트레이너의 1:1 대화는 S-21과 같다(가리기·내보내기 없음).
- **C-06** (#85): 앱바(뒤로 가기 → S-04) 제목 “알림”, 탭바 없음. 바로 아래 NotificationRow 목록(흰 판, 아래 1 `line`, 라벨 “알림 목록”), 최신순 30개씩, 아래 끝 가까이(한 화면 높이 안)에서 다음 30개. 섹션 머리·날짜 구분 없음, 지우기·모두 읽음 없음.
  - 더 불러오는 중: 목록 끝에 줄 56(위 1 `line`) 스피너 20 + “더 불러오는 중”(caption `ink-muted`), `role="status"`. 실패: 같은 자리 alert 16 + “더 불러오지 못했어요”(caption `danger-ink`) + text 버튼 [다시 시도], 받은 줄은 그대로. 더 없으면 끝 줄 없음.
  - 빈 화면: StateView(bell, `neutral-soft`) “알림이 없어요” / “새 숙제, 피드백, 레슨 일정 소식이 오면 여기에 모여요.”(버튼 없음). 로딩: 줄 6개 스켈레톤(원 40 + 막대 70%·45%). 오류: StateView(alert, `danger-soft`) “알림을 불러오지 못했어요” / “인터넷 연결을 확인하고 다시 시도해 주세요.” + secondary [다시 시도], 당겨서 새로고침도 된다.
  - 볼 수 없는 알림: 이동하지 않고 `Alert.alert("볼 수 없는 알림이에요", "삭제됐거나 지금은 볼 수 없는 내용이에요.", [{ text: "확인" }])`. 그 줄은 이미 읽음으로 바뀌어 있다(굵기·점 없음).
- **S-04 종 버튼** (#85): 모든 S-04 상태 맨 위에 높이 56 줄을 더했다(인사말 위 여백 24 → 0, 화면이 32 길어짐). 기본 아트보드만 읽지 않은 알림 점이 있고 나머지는 점 없음.
- **알림 권한 창** (#85): 앱 자체 안내 화면은 없고 기기 기본 창만 뜬다(`S04-permission`은 위치·때만 보이는 예시, 모양·문구는 OS). 로그인 뒤 역할 홈(S-04·T-06)이 처음 그려진 뒤(로딩이 끝난 뒤, 내용·빈 화면·오류 상관없이) 한 번. 거부해도 안내·다시 묻기 없음.
- **푸시 문구** (#85): 제목 = 종류별 고정 문구(`notificationText`, `docs/screens.md` C-06 그대로), 본문 = 아래 안내 한 줄. 이름·닉네임·방 이름·메시지 글은 넣지 않는다.

| type | 제목 | 본문 |
|---|---|---|
| `homework_created` | 새 숙제가 등록됐어요 | 눌러서 숙제를 확인해 보세요. |
| `feedback_added` | 연습 영상에 피드백이 달렸어요 | 눌러서 피드백을 확인해 보세요. |
| `ticket_one_left` | 수강권이 1회 남았어요 | 눌러서 남은 레슨을 확인해 보세요. |
| `schedule_set` | 레슨 일정이 정해졌어요 | 눌러서 다가오는 레슨을 확인해 보세요. |
| `schedule_changed` | 레슨 일정이 바뀌었어요 | 눌러서 바뀐 일정을 확인해 보세요. |
| `chat_message` | 새 메시지가 왔어요 | 눌러서 채팅방에서 확인해 보세요. |

- **S-13**: 학생 탭바(레슨). 제목 “레슨” → SegmentedControl 숙제 / 일정(숙제 선택) → 트레이너 칩(전체·트레이너 이름) → 미제출(마감 지남 → 마감 임박 → 마감 가까운 순) / 제출됨 두 섹션. 숙제를 누르면 S-14.
- 하단 탭은 학생 홈 · 찾기 · 레슨 · 채팅 · 내 정보로 모든 학생 탭 화면이 같다(#49 S-04와도 같음).
- 탭바는 탭의 첫 화면(학생 S-04·S-05·S-20·S-13, 트레이너 T-06·T-07·T-11)에만 둔다. 그 위로 밀어 연 상세 화면(S-01, S-14, T-12, T-15, T-17 등 앱바에 뒤로 가기가 있는 화면)은 탭바를 숨기고, 아래쪽은 하단 고정 버튼 영역만 둔다. 탭으로 돌아가는 길은 뒤로 가기다(#63).
- **T-06**: 인사말·오늘 날짜 → 오늘의 레슨(→ T-12) → 출결 체크가 필요한 회차([출결 체크] → T-13) → 일정 입력이 필요한 학생([일정 입력] → T-09) → 새 숙제 제출(→ T-18) → 환불 요청(→ T-20). 섹션 제목 옆에 건수. 오늘의 레슨은 항상 보이고, 나머지 섹션은 항목이 없으면 숨기며, 모두 없으면 빈 화면의 '확인할 일이 모두 끝났어요' 카드. 오늘의 레슨 제목 옆 '일정 보기'는 일정 탭(T-11)으로 간다. 트레이너 탭바는 홈 · 학생 · 일정 · 채팅 · 내 정보.
- **T-11** (#71): 트레이너 탭바(일정). 제목 “일정” → SegmentedControl 목록 / 주간 캘린더(목록 선택. 주간 캘린더는 누르면 “준비 중이에요”, 팀장 결정 2026-12-08 #4) → “다가오는 레슨”(가까운 순, 섹션 제목 옆 건수) → “지난 레슨”(최근 순). 두 섹션 모두 날짜 머리(label 굵게 `ink-muted`, 형식 “11월 25일 (수)”, 오늘은 “오늘 · 11월 23일 (월)”) 아래 그날 회차를 카드 목록으로. 회차 줄: 아이콘 원(1:1 user, 그룹 users) + 시간 “오후 2:00 – 2:50”(body-strong) + 메타(1:1은 학생 닉네임, 그룹은 “반 이름 · n명”) + 배지(취소 회차 “취소됨”, 끝났는데 출결 미체크면 “미체크”) + 오른쪽 종류 배지(1:1/그룹). 취소 회차는 시간을 `ink-muted`로. 줄을 누르면 T-12. 빈 화면 “아직 레슨 일정이 없어요” / “학생의 고정 일정을 입력하면 회차가 여기에 보여요.”(버튼 없음), 오류 “일정을 불러오지 못했어요” + [다시 시도] + 당겨서 새로고침.
- **T-12** (#71): 앱바 “레슨 회차”, 탭바 없음. 배지(1:1/그룹, 취소됨) → 일시(title-1 “11월 21일 (토) 오후 7:00”, 오늘·내일은 “오늘 오전 10:00”) → 메타 두 줄(clock “오후 7:00 – 8:00 · 60분”, 1:1은 user “닉네임 · 수강권 이름”, 그룹은 users “반 이름 · 학생 n명”) → “학생” 섹션(건수, 줄마다 닉네임 + 출결 배지: 미체크·출석·결석·보강·사전 취소, 시작 전 none은 배지 없음, 줄은 누르지 않음) → 회차가 시작했고(`starts_at` 지남, 끝나기 전 포함) 출결이 `none`인 학생이 있으면 목록 아래 secondary [출결 체크](48, 꽉 채움, → T-13. 결정 2026-12-09 (1), #73. 시작 전·취소 회차에는 없다. ‘미체크’ 배지는 그대로 끝난 회차(`ends_at`)만) → “이 회차 숙제” 섹션(건수, 줄: 숙제 제목(설명 첫 줄) + “마감 · n명 중 m명 제출” + chevron → T-17) → “회차 관리” 카드(줄 두 개: “일정 변경” / “이 회차의 날짜·시간을 바꿔요”, “회차 취소”(`danger-ink`) / “사전 취소는 수강권이 차감되지 않아요”) → 하단 고정 primary [숙제 등록](→ T-15). 숙제가 없으면 섹션 카드에 “이 회차에 낸 숙제가 없어요.” / “숙제를 등록하면 학생의 홈과 숙제 목록에 보여요.” 취소된 회차: 안내 카드 “취소된 회차예요” / “취소된 회차에는 숙제를 낼 수 없어요.”, 숙제·출결 체크·회차 관리·하단 [숙제 등록]을 그리지 않는다(A3). 권한 없음 “이 회차를 볼 수 없어요” / “내 레슨 회차만 볼 수 있어요.” + [홈으로]. 오류 “회차를 불러오지 못했어요” + [다시 시도].
- **T-15** (#71): 앱바 “숙제 등록”, 탭바 없음. 회차 줄(calendar + “오늘 오후 7:00 · 저녁 그룹반”) → 대상(라벨 오른쪽 “n명 선택” + ‘전체 선택’/‘전체 해제’, CheckRow 목록. 그룹은 참여 학생 전원이고 사전 취소하지 않은 학생만 처음에 켜짐(팀장 결정 #6), 사전 취소 학생 줄에 ‘사전 취소’ 배지, 도움말 “사전 취소한 학생은 처음에 빼 두었어요. 눌러서 넣을 수 있어요.” 1:1은 그 학생 줄 하나가 켜진 채 disabled이고 도움말 “1:1 회차는 이 학생에게 내요.”) → 설명(여러 줄 TextField 최소 120, 안내 “무엇을, 어떻게 연습할지 적어 주세요.”, 도움말 “첫 줄이 학생에게 숙제 제목으로 보여요.”) → 예시 영상 자리(#71에서는 카드 한 줄 버튼 “예시 영상 붙이기”였고 누르면 “준비 중이에요”. #76부터 아래 “T-15 예시 영상” 모양) → 마감일(PickerField. 기본값이 있으면 그 값과 도움말 “다음 레슨 시작 전까지예요.”(팀장 결정 #5), 없으면 “마감일을 골라 주세요” + 도움말 “다음 레슨 일정이 없어요. 마감일을 직접 골라 주세요.”) → 하단 고정 primary [등록]. 설명이 비었거나 대상 0명이거나 마감일이 없으면 [등록] disabled. 저장 중: 입력 모두 disabled(`surface-sunken` 바탕) + 버튼 “등록하는 중”(스피너, disabled). 숙제 insert 실패: 버튼 위에 alert + “숙제를 등록하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.”, 입력은 그대로. 학생 연결 실패(숙제는 만들어짐, 팀장 결정 #7): 맨 위 `danger-soft` 안내 “숙제는 만들었지만 아직 학생에게 보이지 않아요” / “학생 연결을 다시 시도해 주세요. 숙제를 새로 만들지 않아요.”, 입력은 disabled, 하단 버튼이 primary [학생 연결 다시 시도]로 바뀐다. 성공하면 T-12로 돌아가 숙제 목록에 보인다. 로딩(스켈레톤), 오류 “회차 정보를 불러오지 못했어요” + [다시 시도], 권한 없음 “이 회차를 볼 수 없어요” / “내 레슨 회차에만 숙제를 낼 수 있어요.” + [홈으로].
- **T-15 예시 영상** (#76): 설명과 마감일 사이 섹션. 라벨 “예시 영상 (선택)” + 오른쪽 “n/3” → 붙인 영상 VideoUploadRow(위에서부터 붙인 순, 제목 “예시 영상 1~3”, 메타 “영상 보관함에서 고름”/“갤러리”/“새로 촬영”, 줄마다 [빼기]) → VideoSourcePicker [새로 촬영][갤러리][영상 보관함] → caption “3개까지, 한 영상은 5분까지예요. 올린 영상은 영상 보관함에도 남아요.” 3개를 붙이면 타일 disabled + caption “예시 영상은 3개까지 붙일 수 있어요. 하나를 빼면 더 붙일 수 있어요.”
  - [새로 촬영]·[갤러리]는 고르자마자 그 줄을 더하고 올리기 시작한다(S-15와 같은 길이 규칙·진행률·이어 올리기·실패 안내). 5분이 넘으면 줄을 더하지 않고 타일 위 InlineAlert “5분이 넘는 영상은 붙일 수 없어요. 고른 영상은 6:20이에요. 5분 안의 영상을 골라 주세요.”
  - [영상 보관함] → T-16. 고르면 돌아와 준비됨 줄로 붙는다. 같은 영상은 두 번 붙지 않는다(T-16에서 [붙였어요] disabled).
  - [등록]: 기존 조건(설명·대상·마감일)에 더해, 붙인 영상이 하나라도 준비됨이 아니면 disabled + 버튼 위 caption “예시 영상이 모두 준비되면 등록할 수 있어요.”(실패가 있으면 “올리지 못한 영상을 빼면 등록할 수 있어요.”). 예시 영상 0개는 등록된다. 등록하면 붙인 순서대로 `homework_videos` 한 줄씩.
  - 올리는 중·준비 중에 뒤로 가면 확인 “등록하지 않고 나갈까요?” / “입력한 숙제는 저장되지 않아요. 올리던 영상도 멈춰요.” [계속 쓰기] [나가기]. 준비가 끝난 영상은 등록하지 않아도 보관함에 남는다.
- **S-15** (#76): 앱바 “숙제 제출”(뒤로 가기: S-14), 탭바 없음. 숙제 줄(카드 10: 숙제 제목 body-strong + user 16 “트레이너 · 마감 11월 22일 (일) 23:59까지” caption) → “연습 영상”(label 굵게) → 고르기 전: VideoSourcePicker [새로 촬영][갤러리] + caption “5분까지 올릴 수 있어요. 촬영은 5분이 되면 멈춰요.” / 고른 뒤: VideoUploadRow(제목 “내 연습 영상”, 메타 없음, [빼기] 없음) → 질문 여러 줄 TextField(라벨 “질문 (선택)”, 안내 “트레이너에게 묻고 싶은 점을 적어 주세요.”, 도움말 “트레이너가 피드백할 때 함께 봐요.”, 오른쪽 “0/500”) → 하단 고정 primary [제출].
  - [제출]은 영상이 준비됨일 때만 눌린다. 그 전에는 disabled + 버튼 위 caption “영상을 고르면 제출할 수 있어요.”(고르기 전·5분 넘음·권한 없음) / “영상이 준비되면 제출할 수 있어요.”(올리는 중·다시 연결하는 중·준비 중·실패). 질문은 올리는 동안 언제든 쓴다.
  - 5분 넘는 영상: 타일 위 InlineAlert “5분이 넘는 영상은 올릴 수 없어요. 고른 영상은 5:12예요. 5분 안의 영상을 골라 주세요.” 올리기를 시작하지 않는다(`create-video-upload`를 부르지 않음).
  - 실패: VideoUploadRow 실패 + secondary [다른 영상 고르기](md, refresh) → 누르면 VideoSourcePicker 상태로 돌아간다(질문 유지). 다시 연결하는 중에도 같은 [다른 영상 고르기]가 보인다(이어지지 않을 때 빠져나오는 길).
  - 제출하는 중: [제출] busy “제출하는 중” + 스피너, 질문 칸 disabled. 제출 실패: 버튼 위 alert 16 + “제출하지 못했어요. 영상과 질문은 그대로 있어요. 다시 눌러 주세요.”
  - 권한 없음(기기): 카메라·사진 접근이 꺼져 있으면 타일 위 InlineAlert “카메라를 쓸 수 없어요. 설정에서 카메라 접근을 허용해 주세요.”(사진은 “사진을 볼 수 없어요. 설정에서 사진 접근을 허용해 주세요.”) + 밑줄 [설정 열기]. 숙제를 볼 권한이 없을 때는 S-14 권한 없음과 같다.
  - 로딩: 스켈레톤(숙제 줄·영상 자리·질문 칸), [제출] disabled. 오류: StateView “숙제를 불러오지 못했어요” / “연결을 확인하고 다시 시도해 주세요.” + [다시 시도].
- **S-16** (#76 재생, #83 피드백): 앱바 “제출 영상”(뒤로 가기: S-14). 화면 너비 VideoPlayer(390×219, 모서리 0) → TimeMarkerBar(390×32, 시점 코멘트 위치) → “n번째 제출”(title-1) + caption “숙제 제목 · 11월 22일 (일) 오후 9:12 제출” → “내 질문” 카드(질문 글, 질문이 없으면 이 섹션 없음) → “피드백” 섹션(제목 옆 건수, FeedbackCommentRow 카드. 순서: 시점 코멘트 `at_sec` 오름차순(같으면 작성 순) → 텍스트 코멘트 작성 순. 시점 버튼을 누르면 그 위치로 이동). 코멘트가 없으면 빈 카드 “아직 피드백이 없어요” / “트레이너가 코멘트를 달면 여기에 보여요.”(버튼 없음, 시점 표시 줄은 트랙만). 입력·수정·삭제 없음. 화면을 열면 이 제출의 읽지 않은 `feedback_added` 알림을 읽음으로 바꾼다(화면에는 표시 없음). 불러오는 중·재생 실패([다시 시도])는 플레이어 안 상태, 권한 없음은 StateView(lock) “이 영상을 볼 수 없어요” / “내가 제출한 영상만 볼 수 있어요.” + [홈으로].
- **T-16** (#76): 앱바 “영상 보관함”(뒤로 가기: T-15), 탭바 없음. “숙제에 붙일 예시 영상을 골라 주세요”(body-strong) + caption “최근에 올린 순이에요. n개 더 붙일 수 있어요.” → LibraryVideoRow 목록(숨기지 않은 `ready` 내 예시 영상, `created_at` 최근 순). 썸네일을 누르면 검정 전체 화면 플레이어(위 x 닫기 48 + “11월 22일 (일) 올림 · 0:33”, 아래 primary [이 영상 고르기]). [고르기]·[이 영상 고르기]는 T-15로 돌아가 붙인다. [숨기기]는 확인 “보관함에서 숨길까요?” / “이미 붙인 숙제에서는 학생이 계속 볼 수 있어요. 숨긴 영상은 다시 꺼낼 수 없어요.” [취소] [숨기기](빨간 글자) → 줄이 빠지고 Toast “보관함에서 숨겼어요”. 빈 화면 StateView(inbox) “보관함에 영상이 없어요” / “숙제 등록에서 새로 촬영하거나 갤러리에서 고른 영상이 여기에 모여요.” + secondary [숙제 등록으로](뒤로 가기와 같음). 로딩 스켈레톤, 오류 “영상 보관함을 불러오지 못했어요” + [다시 시도].
- **T-17** (#71): 앱바 “제출 현황”, 탭바 없음. 숙제 제목(설명 첫 줄, title-1) → 메타 두 줄(calendar “반 이름 또는 닉네임 · 11월 21일 (토) 레슨”, clock 마감 “오늘 23:59까지”) → primary 배지 “n명 중 m명 제출” → “제출됨” 섹션(건수, 줄: 닉네임 + ‘제출됨’ 배지 + “제출 2번 · 마지막 어제 오후 9:00 · 피드백 없음/피드백 있음”) → “미제출” 섹션(건수, 줄: 닉네임 + ‘미제출’ + 마감 배지(#63 규칙: 마감 임박/마감 지남)) → “설명” 카드(전문). 대상이 아닌 학생은 보이지 않는다. ‘제출됨’ 학생 줄은 chevron이 있고 누르면 그 학생이 이 숙제에 낸 마지막 제출의 T-18(#83). ‘미제출’ 줄은 chevron 없이 누르지 않는 줄이다(#83에서 아트보드도 고침). 제출이 없으면 제출됨 카드에 “아직 제출한 학생이 없어요.” 권한 없음 “이 숙제를 볼 수 없어요” / “숙제를 낸 트레이너만 볼 수 있어요.” + [홈으로]. 오류 “제출 현황을 불러오지 못했어요” + [다시 시도].
- **T-18** (#83): 앱바 “제출 영상 피드백”(뒤로 가기: 들어온 화면 T-06 또는 T-17), 탭바 없음. 화면 너비 VideoPlayer(390×219, S-16과 같음) → TimeMarkerBar → 내용(여백 20/20/32, 섹션 사이 24): 머리(사진 40 + 학생 닉네임 body-strong → 숙제 제목(설명 첫 줄) title-1 → caption “2번째 제출 · 11월 19일 (목) 오후 9:12”, S-16과 같은 날짜 형식) → SubmissionPager → “학생 질문” 카드(질문이 없으면 섹션 전체가 없다. 화면 어디에도 “질문” 글자가 남지 않는다) → “피드백” 섹션(S-16과 같은 목록·순서·이동) → 하단 고정 FeedbackComposer.
  - 코멘트 없음: 피드백 카드 “아직 단 코멘트가 없어요” / “영상을 멈추고 코멘트를 보내면 그 시점에 달려요. 재생 중에 보내면 시점 없이 달려요.”
  - 로딩: 플레이어 자리 `video-bg` 빈 상자 + 트랙만 있는 TimeMarkerBar + 머리·버튼 둘·질문 스켈레톤(“불러오는 중”), 입력 `surface-sunken`·[보내기] disabled. 오류: StateView(alert) “제출 영상을 불러오지 못했어요” / “인터넷 연결을 확인하고 다시 시도해 주세요.” + [다시 시도], 입력 없음. 권한 없음(다른 트레이너): StateView(lock) “이 제출을 볼 수 없어요” / “숙제를 낸 트레이너만 볼 수 있어요.” + [홈으로], 플레이어·입력 없음(`video-playback`을 부르지 않는다).
  - 영상 불러오는 중·재생 실패([다시 시도])는 S-16과 같은 플레이어 안 상태이고 그동안에도 코멘트는 쓸 수 있다(멈춘 적이 없으니 시점 없이 보낸다).
- **T-13** (#73): 앱바 “출결 체크”, 탭바 없음. 머리(T-12와 같은 모양: 배지 1:1/그룹·보강 회차·취소됨 → 일시 title-1 → clock 시간·길이, user/users 학생 또는 반) → 안내 상자(alert 18 + caption, 일반 “출석·결석은 수강권 1회를 차감해요.”, 그룹에 사전 취소 학생이 있으면 “… 사전 취소한 학생은 기록하지 않고 차감하지 않아요.”, 보강 회차 “보강 회차예요. 학생이 오면 보강, 오지 않으면 결석으로 기록해요. 둘 다 수강권 1회를 차감해요.”) → “학생” 섹션(건수, AttendanceChoice 카드. 사전 취소 학생은 ‘사전 취소’ 배지만) → 하단 고정 primary [출결 저장]. 고를 수 있는 학생을 모두 고르기 전에는 disabled이고 위에 caption “모든 학생의 출결을 골라 주세요.”. 저장 중: 버튼 disabled+busy·스피너 “저장하는 중”, 고르기 버튼도 누를 수 없음. 저장 실패: 같은 화면, 고른 값 그대로, 버튼 위 `role=alert` “출결을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.” + [출결 저장] 다시 누를 수 있음. 이미 기록됨: 안내 카드(check 원 `success-soft`) “출결을 모두 기록했어요” / “기록한 출결은 학생의 레슨 기록에도 보여요.”, 학생 줄은 기록한 값 배지만, 하단 버튼 없음. 시작 전 회차: 안내 카드(clock) “아직 시작하지 않은 회차예요” / “회차가 시작되면 출결을 기록할 수 있어요.”, 학생 줄 배지 없음, 하단 버튼 없음. 취소된 회차: 안내 카드(x) “취소된 회차예요” / “취소된 회차에는 출결을 기록하지 않아요.”, 학생 줄 ‘사전 취소’, 하단 버튼 없음. 권한 없음 “이 회차를 볼 수 없어요” / “내 레슨 회차만 볼 수 있어요.” + [홈으로]. 오류 “회차를 불러오지 못했어요” + [다시 시도]. 출결 수정 안내(“정산 확정 전까지 고칠 수 있다”)는 넣지 않는다(결정 2026-12-09 (3)).
- **T-07** (#73): 트레이너 탭바(학생). 제목 “학생” + caption “수강 중 n명” → 학생 카드 목록(끝나지 않은 수강권이 있는 학생만). 줄: 사진 40 + 닉네임(body-strong) + 수강권마다 메타 한 줄(caption, 1:1은 “1:1 · 남은 2회”, 그룹은 “반 이름 · 남은 6회”. 수강권이 둘이면 두 줄, PAY-08) + 일정 대기 수강권이 있으면 ‘일정 대기’ 배지 + chevron. 줄을 누르면 T-08. 순서: ‘일정 대기’ 학생 먼저, 그다음 닉네임 가나다순. 빈 화면(users 원) “수강 중인 학생이 없어요” / “끝나지 않은 수강권이 있는 학생이 여기에 보여요.”(버튼 없음). 오류 “학생 목록을 불러오지 못했어요” + [다시 시도] + 당겨서 새로고침.
- **T-08** (#73): 앱바 “학생”, 탭바 없음. 머리(사진 56 + 닉네임 title-1 + caption “2026년 10월 5일부터 수강”) → “본인인증 정보”(InfoRow 실명·생년월일·휴대폰 + caption “끝나지 않은 수강권이 있는 동안만 보여요.”, AUTH-09) → “수강권”(건수, 수강권마다 카드: 이름 + 상태 배지, caption “남은 2회 / 8회 · 2027년 10월 5일까지”, 고정 일정 줄 calendar + “매주 토 오전 9:30” + text 버튼 [일정 수정](없으면 “고정 일정 없음” + [일정 입력]), secondary [보강 만들기] [환불 처리] 48 나란히. 종료 수강권은 일정 줄·버튼 없음) → “출결”(건수, 지난 회차 최근 순: 일시 + “1:1 · 50분”/“1:1 · 취소된 회차”/“1:1 · 보강 회차 · 50분” + 출결 배지, 누르지 않음) → “숙제”(건수, 제목(설명 첫 줄) + “마감 …” + 제출됨/미제출 배지, 누르지 않음. 없으면 “이 학생에게 낸 숙제가 없어요.”). 수강권이 모두 끝난 학생: “본인인증 정보” 섹션을 그리지 않고 머리 아래 caption “수강권이 모두 끝나 실명·생년월일·휴대폰 번호는 보이지 않아요.”. 끝나지 않은 수강권이 있는데 본인인증 행이 없으면(파일럿) 섹션 카드에 shield 원 + “본인인증 정보 없음” / “본인인증을 하지 않고 가입한 학생이에요.”(결정 2026-12-08 (8)). 권한 없음 “이 학생을 볼 수 없어요” / “내 학생만 볼 수 있어요.” + [학생 목록으로]. 오류 “학생 정보를 불러오지 못했어요” + [다시 시도].
- **T-07·T-08 #82**: T-07 수강권 없는 파일럿 학생(`pilot_free`·`active`) 줄은 메타 한 줄 대신 “수강권 발급 전” + ‘일정 대기’ 배지, ‘수강 중 n명’에 센다. 순서는 지금처럼 ‘일정 대기’ 학생 먼저, 그다음 닉네임 가나다순. 발급 뒤에는 “1:1 · 남은 n회”이고 배지 없음. T-08 수강권 없는 파일럿 학생: 머리 아래 “본인인증 정보” 섹션·안내 caption 없음 → “수강권”(건수 배지 없음) 카드: calendar 원 40 + “아직 수강권이 없어요”(body-strong) + caption “파일럿 링크로 수강을 시작한 학생이에요. 일정을 입력하면 무료 수강권이 함께 발급돼요.” + ‘일정 대기’ 배지 → primary 버튼 [일정 입력] 48 꽉 채움(→ T-09 발급 모드) → “출결” “지난 회차가 없어요.” → “숙제” “이 학생에게 낸 숙제가 없어요.”. 발급 뒤에는 기본 T-08과 같은 모양(파일럿이라 ‘본인인증 정보 없음’ 카드), 수강권 이름 “1:1 정기권 n회”(n = `total_sessions`), 고정 일정 줄은 요일 순으로 “매주 월 오후 7:00, 목 오후 8:00” + [일정 수정].
- **상품 없는 수강권 이름** (#82): `product_id`가 없는 파일럿 수강권은 어디서나(T-08·T-07 메타·S-04·T-13 메타) “1:1 정기권 n회”, n은 `total_sessions`. S-04 기본 상태(다가오는 레슨 있음)에는 수강권 이름 자리를 새로 만들지 않는다(팀장 결정). 수강권 카드가 보이는 S-04 빈 화면에서만 “트레이너 이름 · 1:1 정기권 8회”로 보인다. 발급됐지만 다가오는 레슨이 없는 경우(`S04-pilot-issued`): ‘일정 대기’ 빈 화면 모양에서 인사말 아래 “수강 중이에요. 새 레슨 일정이 생기면 여기에 보여요.”, 카드 배지 ‘진행 중’(primary), clock `primary-pressed`, 안내 “남은 8회 / 8회 · 일정이 바뀌면 알려 드려요”.
- **T-09** (#82): 앱바(뒤로 가기: 들어온 화면) 제목은 모드별 “수강권 발급” / “일정 입력” / “일정 수정”, 탭바 없음. 위에서부터 [InlineAlert(서버 오류일 때만)] → 학생 카드(사진 40 + 닉네임 + caption + 배지: 발급 “파일럿 링크로 수강 시작 · 11월 20일”+‘일정 대기’, 첫 일정 “1:1 정기권 4회 결제 · 11월 1일”+‘일정 대기’, 수정 “1:1 정기권 8회 · 남은 6회”+‘진행 중’) → InfoNote → (첫 일정·수정만) InfoRow 카드(수강권 · 레슨 길이 · 남은 회차 · 유효기간, 읽기 전용) → 입력 칸 → “요일·시각” 섹션 → 하단 고정 버튼.
  - 발급 모드: InfoNote “무료로 발급되고 유효기간은 발급일부터 1년이에요. 저장하면 시작일부터 회차가 만들어지고 학생에게 알림이 가요.” → “횟수”(단위 “회”, placeholder “예: 8”, 도움말 “1~100회”)와 “레슨 길이”(단위 “분”, placeholder “예: 50”, 도움말 “10~240분”)를 한 줄에 나란히(사이 12) → “시작일” PickerField(기본 오늘, 도움말 “오늘부터 고를 수 있어요.”) → 요일·시각(caption “줄마다 요일 하나와 시각을 골라요.”, ScheduleSlotRow 1줄 + [요일·시각 추가]) → 하단 [수강권 발급]. 기본값: 횟수·길이 빈칸, 시작일 오늘, 빈 줄 하나.
  - 첫 일정 모드: InfoNote “저장하면 시작일부터 남은 n회의 레슨이 만들어지고 학생에게 알림이 가요.” → InfoRow(수강권 이름, 레슨 길이 = 상품 길이, 남은 회차, 유효기간) → “시작일” → 요일·시각 → 하단 [일정 저장]. 횟수·레슨 길이는 입력 칸이 아니다.
  - 수정 모드: InfoNote “적용일 이후 아직 하지 않은 회차만 바뀌어요. 지난 회차·사전 취소·보강 회차는 그대로예요.” → InfoRow → “적용일”(기본 오늘, 도움말 “이날부터 새 요일·시각으로 바뀌어요.”) → 요일·시각(caption “지금: 매주 토 오전 9:30”, 지금 슬롯을 채운 줄) → 하단 [수정 저장].
  - 하단 버튼은 필수 값(발급: 횟수·길이·시작일, 모든 줄의 요일과 시각; 첫 일정: 시작일·모든 줄; 수정: 적용일·모든 줄)이 비었거나, 수정 모드에서 값이 지금과 같으면 disabled. 범위 밖 값은 disabled로 막지 않고 누를 때 칸 오류를 보이고 부르지 않는다.
  - 칸 오류 문구(칸 아래, alert 16 + caption `danger-ink`, 오류 테두리): 횟수 “1~100회로 입력해 주세요.”, 레슨 길이 “10~240분으로 입력해 주세요.”, 시작일 “시작일은 오늘이나 그 뒤로 골라 주세요.”, 적용일 “적용일은 오늘이나 그 뒤로 골라 주세요.”, 같은 요일·시각(뒤 줄에) “같은 요일·시각이 이미 있어요. 다른 요일이나 시각을 골라 주세요.” 숫자가 아닌 글자는 키패드로 막고, 붙여 넣은 글자는 횟수 오류와 같은 문구.
  - 서버 오류(InlineAlert, 입력값 유지): 유효기간 넘음 발급 “유효기간 안에 회차를 다 만들 수 없어요. 횟수를 줄이거나 요일·시각을 더해 주세요.” / 첫 일정 “… 요일·시각을 더하거나 시작일을 앞당겨 주세요.” / 수정 “… 요일·시각을 더하거나 적용일을 앞당겨 주세요.”(버튼은 그대로). 파일럿 아님 “파일럿이 끝나 무료 수강권을 발급할 수 없어요.”(하단 버튼 disabled). 네트워크·서버 오류 “수강권을 발급하지 못했어요.” / “일정을 저장하지 못했어요.” + “ 인터넷 연결을 확인하고 다시 시도해 주세요.”, 하단 버튼이 primary [refresh + 다시 시도]로 바뀐다. 이미 발급됨·대상 없음은 T-09에 안내 없이 T-08로 돌아가 다시 불러온다.
  - 로딩은 학생 카드·안내·칸 자리 스켈레톤(하단 버튼 disabled), 불러오기 실패는 StateView “일정 정보를 불러오지 못했어요” / “인터넷 연결을 확인하고 다시 시도해 주세요.” + [다시 시도]. 세 모드 같은 모양(앱바 제목만 다름).

## 5. 개발이 알아야 할 점

- **상태 전환**: 로딩 → 내용/빈 화면/오류는 150ms 페이드. 스켈레톤과 실제 내용의 자리·크기를 맞춰 레이아웃이 튀지 않게 한다. 300ms 안에 끝나는 로딩은 스켈레톤을 보여 주지 않는다.
- **스켈레톤 애니메이션**: 투명도 1 → 0.5 → 1, 1.2초 반복. 기기의 '동작 줄이기'(Reduce Motion) 설정이면 멈춘다. 스크린 리더에는 “불러오는 중” 하나만 읽힌다.
- **오류**: 화면 전체를 못 불러오면 StateView + [다시 시도]. 탭 화면(S-04, T-06)은 당겨서 새로고침도 된다. 일부 섹션만 실패하면 그 섹션 자리에만 “이 부분을 불러오지 못했어요 · 다시 시도” 한 줄. 오류 코드·기술 용어는 보여 주지 않는다.
- **로딩 중 버튼**: 하단 고정 버튼은 자리를 유지하고 disabled로 그린다(누를 수 없음).
- **누름 피드백**: 100ms 안에 바탕색(primary → `primary-pressed`) 또는 투명도 0.85.
- **S-01 [상품 고르기]**: 화면 안의 레슨 상품 섹션으로 스크롤만 한다(새 화면 없음). 결제는 상품 줄을 눌러 S-02로 간다.
- **S-01 영상**: 가로 스크롤, 끝 카드가 화면 오른쪽 밖으로 살짝 보이게(다음 영상이 있다는 신호). 누르면 전체 화면 플레이어.
- **S-14 하단 [제출하기]**: 제출 기록이 있어도 계속 보인다(HW-07 여러 번 제출).
- **safe area**: 아트보드에는 상태 표시줄·홈 인디케이터를 그리지 않았다. 앱바·탭바·하단 고정 영역에 safe area를 더한다.
- **바텀 시트**: 250ms 아래에서 위로 밀기 + 뒤 바탕 페이드. 아래로 끌기·바탕 누르기·뒤로 가기로 닫고, 열리면 포커스를 시트 제목으로 옮긴다. 필터 시트는 [적용]을 눌러야 목록이 바뀌고, 정렬 시트는 고르면 바로 닫히고 다시 불러온다.
- **S-20 필터**: 칩 줄과 결과 수 줄은 스크롤해도 위에 붙여 둔다(sticky). 필터·정렬을 바꾸면 목록을 맨 위로 올린다.
- **가격대 경계**: 구간은 아래 값을 포함하고 위 값을 뺀다(3만~5만 원 = 30,000원 이상 50,000원 미만). 경계는 디자인이 정한 해석이라, 다르면 알려 달라.
- **로그인 버튼 로고**: 카카오·Apple·Google 공식 로고 파일을 각 회사 가이드대로 넣는다. 디자인에는 자리만 있다.
- **S-05 링크 붙여 넣기**: 붙여 넣은 글 안에서 트레이너 프로필 링크(TRN-02) `vocals://t/<link_slug>`를 찾고(`link_slug`는 `[a-z0-9]+(-[a-z0-9]+)*`, 끝의 `-`·문장부호·공백·한글에서 끝남, 팀장 결정 2026-12-15, #137), 그 트레이너를 볼 수 있으면 S-01을 링크 진입으로 연다. 찾지 못하거나 볼 수 없으면 '링크 오류'. 파일럿 형식이고(팀장 결정 2026-12-11, #81, `docs/screens.md` S-05), Airbridge가 붙으면 그 링크 형식을 더한다.
- **#71 범위 밖 자리**: T-11 ‘주간 캘린더’, T-12 일정 변경·회차 취소(T-12 [출결 체크]는 #73부터 T-13으로 간다), T-15 예시 영상 줄(#76부터 동작)은 모양대로 두고 누르면 “준비 중이에요” 안내만 띄운다(이동·데이터 쓰기 없음). T-17 학생 줄은 #83부터 ‘제출됨’ 줄만 T-18로 가고 ‘미제출’ 줄은 누르지 않는다(안내도 없음).
- **T-15 등록 흐름**: [등록] → 저장 중(입력 disabled, 버튼 스피너) → 숙제 insert 성공 + 대상 insert 성공이면 T-12로 돌아가(뒤로 가기와 같은 전환) 숙제 목록에 새 숙제가 보인다. 대상 insert만 실패하면 같은 화면에 학생 연결 실패 상태로 바꾸고, [학생 연결 다시 시도]는 대상 insert만 다시 보낸다. 이 상태에서 뒤로 가면 확인 창 “아직 학생에게 보이지 않아요. 나갈까요?” [나가기] [계속 시도]를 띄운다. 오류 안내는 `accessibilityLiveRegion`(Android)·announce(iOS)로 읽어 준다.
- **T-15 대상 줄**: 줄 전체를 누르면 켜고 끈다. 사전 취소 학생도 고를 수 있다(팀장 결정 2026-12-08 #6). ‘전체 선택’은 참여 학생 전원(사전 취소 포함)을 켜고, 모두 켜져 있으면 ‘전체 해제’로 바뀐다.
- **T-15 마감일**: 기기 기본 선택기에서 날짜와 시간을 함께 고른다. 고른 값은 Asia/Seoul 기준으로 보여 주고 저장한다.
- **T-13 저장 흐름** (#73): [출결 저장] → 저장 중(고르기·버튼 disabled, 버튼 busy·스피너) → 성공하면 들어온 화면(T-12 또는 T-06)으로 돌아간다(뒤로 가기와 같은 전환, 따로 완료 화면·토스트 없음). 돌아간 화면은 다시 불러와 그 회차의 ‘미체크’ 배지·[출결 체크]가 사라진다. 실패하면 같은 화면에 남고 고른 값을 지우지 않는다. 오류 안내는 `accessibilityLiveRegion`(Android)·announce(iOS)로 읽힌다. 한 번에 고른 학생 전원을 보낸다(서버 함수 한 번).
- **T-13 고르기 버튼**: 누르면 바로 켜진다(100ms 바탕·테두리 전환). 같은 줄의 다른 값을 누르면 바뀌고, 켜진 값을 다시 눌러도 꺼지지 않는다. 그룹 회차 일부 학생만 이미 기록돼 있으면 그 줄은 배지만 두고, 나머지 줄만 고른다.
- **#73 범위 밖 자리**: (#82부터 1:1 정기권의 [일정 입력]/[일정 수정]과 수강권 없는 파일럿 학생의 [일정 입력]은 T-09를 연다. 그룹 수강권·일회권의 일정 버튼은 그대로) T-08 [일정 입력]/[일정 수정](T-09)·[보강 만들기](T-14)·[환불 처리](T-20)는 모양대로 두고 누르면 “준비 중이에요” 안내만 띄운다(이동·데이터 쓰기 없음).
- **#79 가입 흐름**: C-04에서 고른 역할·C-05의 닉네임·사진 주소는 앱 메모리에만 두고, 가입 함수(`complete-signup`)는 학생 C-05 [완료] 또는 트레이너 T-01 [신청하기]에서 한 번 부른다. C-05 → T-01 → 뒤로 가기에서 닉네임·사진은 유지된다. 앱을 끄면 C-04부터(입력값 남지 않음).
- **#79 사진**: AvatarPicker를 누르면 바로 기기 사진 고르기 → 줄이기 → 올리기. 올리는 동안 마치는 버튼(완료·다음·신청하기·저장) disabled. 실패하면 InlineAlert만 띄우고 다른 입력은 그대로. 사진을 지우는 버튼은 이번에 없다.
- **#79 오류 표시 시점**: 칸 오류는 칸에서 나갈 때(blur) 또는 마치는 버튼을 누를 때 보이고, 고치면 바로 사라진다. 입력 중에는 글자 수만 바뀐다. InlineAlert는 다음 시도에서 성공하거나 입력을 고치면 사라진다.
- **#79 상태 전환**: C-05·T-01·T-03 저장 중에는 입력 칸·칩·스위치를 그대로 보여 주되 누를 수 없게 한다(버튼만 스피너). T-03 저장 성공 토스트는 2초, 아래쪽(하단 버튼 위), 스크린 리더가 읽는다.
- **#81 합류 흐름 전환**: S-01 [시작하기] → (로그인 전이면 C-02 → 가입 전이면 C-05 링크 진입) → 합류 함수 → 성공 S-03. S-03은 스택을 S-03 하나로 바꿔 넣고(reset), [홈으로]는 학생 탭(홈)으로 reset한다. 그래서 S-03·S-04에서 뒤로 가기로 S-01·C-02·C-05에 돌아가지 않는다. 합류 실패는 S-01로 돌아와(C-05를 거쳤으면 C-05를 스택에서 뺀다) 실패 상태를 보인다.
- **#81 S-04 일정 대기 카드**: 수강권이 있는 카드와 같은 모양(Card, clock 20 `warning-ink`, ‘일정 대기’ 배지, 안내 한 줄)에서 제목 줄만 트레이너 이름 하나다(“ · 수강권 이름” 없음). 수강 관계마다 카드 하나, 수강 관계를 만든 순서.
- **#82 T-09 저장 흐름**: 하단 버튼 → 칸 검사(실패면 칸 오류만, 서버 호출 없음, 첫 오류 칸으로 스크롤) → 저장 중(모든 칸·칩·[요일·시각 추가]·삭제 disabled, 버튼 busy + 스피너 “발급하는 중”/“저장하는 중”) → 성공하면 T-08로 돌아가(뒤로 가기와 같은 전환) T-08을 다시 불러오고 토스트 2초: “수강권을 발급했어요” / “일정을 저장했어요” / “일정을 바꿨어요”. T-06에서 열었으면 T-06으로 돌아가 같은 토스트. 실패는 같은 화면에 남고 InlineAlert가 나타나면 맨 위로 스크롤, `accessibilityRole="alert"`로 읽힌다.
- **#82 [다시 시도]**: 네트워크·서버 오류 뒤 하단 버튼이 [다시 시도]로 바뀌고 누르면 같은 body로 다시 부른다. 칸·칩 하나라도 바꾸면 InlineAlert가 사라지고 버튼은 원래 이름([수강권 발급] 등)으로 돌아간다(바뀐 값으로 새로 부름).
- **#82 요일·시각 줄**: [요일·시각 추가]는 빈 줄을 맨 아래 붙이고 그 줄로 스크롤(200ms), 새 줄의 요일 칩에 접근성 포커스. 삭제는 확인 없이 바로(줄이 1개면 삭제 버튼 없음). 줄 번호는 위에서부터 다시 매긴다. 중복 검사는 저장을 누를 때와 이미 오류가 보인 뒤 값을 바꿀 때. 저장 body의 `slots`는 줄 순서 그대로, 요일 0(일)~6(토), 시각 “HH:MM” 24시간.
- **#82 날짜·시각 표시**: 칸에는 “11월 23일 (월)”·“오후 7:00”(Asia/Seoul, 기기 시간대와 무관), 보내는 값은 “YYYY-MM-DD”·“HH:MM”. 시각 선택기를 처음 열면 오후 7:00에 놓는다(레슨이 많은 시간대, 되돌릴 수 있는 디자인 결정). T-08 고정 일정 줄은 슬롯을 요일(일→토)·시각 순으로 “매주 월 오후 7:00, 목 오후 8:00”.
- **#76 업로드 흐름(S-15·T-15)**: 고르기 → 길이 검사(`allowedVideoDurationSec`, 실패면 InlineAlert만) → `create-video-upload` 한 번 → 조각 PUT(진행률은 받아들여진 바이트 기준, 화면 숫자는 1% 단위로 바꾸되 읽어 주기는 10%) → 끊기면(fetch 실패) 상태 줄만 “다시 연결하는 중”으로 바꾸고 막대는 멈춘 채 같은 주소로 이어 보낸다(재시도 간격은 개발이 정함, 화면은 깜빡이지 않게 같은 줄에서 글자·색만 바뀜) → 다 보내면 “영상 준비 중” → `videos.upload_status`를 다시 읽어 `ready`면 “준비됐어요”, `failed`면 실패. 상태 사이 전환은 150ms 페이드 없이 바로(진행률 막대 너비만 200ms 늘어남, 동작 줄이기면 없음).
- **#76 실패 이유 고르기**: 길이 판정에서 걸림(`failed`이고 Mux 길이가 300초 초과로 알 수 있을 때) “영상이 5분을 넘어서 올리지 못했어요.”, 전송이 끝나지 못함(주소 만료 등) “영상을 올리지 못했어요. 연결을 확인하고 다시 골라 주세요.”, 그 밖의 `failed` “영상을 처리하지 못했어요. 다른 영상을 골라 주세요.”(T-15는 “… 빼고 다른 영상을 붙여 주세요.”). 이유를 구분할 값이 없으면 마지막 문구 하나로 충분하다.
- **#76 뒤로 가기 확인**: S-15 올리는 중·다시 연결하는 중·준비 중에 앱바 뒤로 가기·기기 뒤로 가기·스와이프 모두 `Alert.alert("제출하지 않고 나갈까요?", "올리던 영상은 제출되지 않아요.", [{ text: "계속 올리기", style: "cancel" }, { text: "나가기", style: "destructive" }])`. 고르기 전·준비됨·실패에서는 확인 없이 나간다(준비됨에서 나가면 제출되지 않음, 질문은 남지 않음). T-15는 위 T-15 예시 영상 문구로 같은 규칙.
- **#76 재생**: 플레이어는 누를 때 `video-playback`을 불러 주소를 받고(카드에 스피너), 받으면 바로 재생한다. 토큰은 1시간이므로 주소를 오래 두지 말고 누를 때마다 새로 받는다. S-14 예시 영상은 카드 자리에서 바뀌고(200ms 페이드), 다른 카드를 누르면 앞 영상은 멈추고 썸네일로 돌아간다. 화면을 떠나면 멈춘다.
- **#76 T-16 숨기기**: 확인 뒤 `hidden_in_library = true`로 바꾸고 줄을 200ms 접어 빼며(동작 줄이기면 바로) Toast. 실패하면 줄을 그대로 두고 Alert “숨기지 못했어요. 다시 시도해 주세요.”
- **#83 진입**: T-06 “새 숙제 제출” 줄 → 그 제출의 T-18, T-17 ‘제출됨’ 줄 → 그 학생의 이 숙제 마지막 제출 T-18. 둘 다 “준비 중” 안내는 없어졌다. T-18에서 코멘트를 하나 달고 T-06으로 돌아오면 T-06을 다시 불러와 그 줄이 빠진다. S-04 “새로 온 피드백” → S-16 이동은 이번 범위가 아니다(지금처럼 “준비 중”).
- **#83 시점 붙이기**: 기기 컨트롤로 멈추면(`playingChange` false) 시점 칩이 나타나고 값은 그때 `currentTime`의 초 내림(영상 길이를 넘지 않음). 멈춘 채 위치를 옮기면(`timeUpdate`) 칩 숫자도 따라 바뀐다. [시점 빼기]를 누르면 칩이 사라지고 다시 재생했다 멈출 때까지 시점 없이 보낸다. 재생 중·재생 전에 보내면 `at_sec` 없음. 칩·안내 줄 전환은 애니메이션 없이 바로(높이 32 ↔ 18 차이로 입력이 살짝 움직이는 것은 허용). TimeMarkerBar의 새 코멘트 자리 원은 칩과 함께 나타나고 사라진다.
- **#83 보내기 흐름**: [보내기] → 보내는 중(입력 읽기만, x disabled, 버튼 busy) → 성공: 글을 비우고 목록을 다시 정렬해 새 줄을 넣고(시점 순서 자리), 그 줄로 스크롤(200ms, 동작 줄이기면 바로)한 뒤 바탕 `primary-soft` 1초 → `surface` 300ms. TimeMarkerBar에 표시가 더해진다. 아직 멈춰 있으면 시점 칩은 남는다(같은 시점에 이어 쓰기). 스크린 리더에는 “코멘트를 보냈어요”를 읽어 준다(화면 토스트 없음). 실패: 같은 자리, 글·시점 그대로, InlineAlert(`accessibilityRole="alert"`). 글을 고치거나 다시 보내 성공하면 InlineAlert가 사라진다.
- **#83 시점으로 이동**: 코멘트 줄의 시점 버튼 → 플레이어 위치를 그 초로 옮기고(재생·멈춤 상태는 바꾸지 않음) 화면을 맨 위(플레이어)로 스크롤(200ms, 동작 줄이기면 바로). T-18에서 멈춘 상태였다면 시점 칩도 그 초로 바뀐다. 플레이어가 아직 준비되지 않았으면 준비된 뒤 그 위치에서 시작한다.
- **#83 떠나기 확인**: T-18에서 보내지 않은 글(공백을 지우고 1자 이상)이 있을 때 [이전 제출]·[다음 제출]은 `Alert.alert("보내지 않은 코멘트가 있어요", "다른 제출로 넘기면 쓴 글은 지워져요.", [{ text: "계속 쓰기", style: "cancel" }, { text: "넘기기", style: "destructive" }])`, 앱바·기기 뒤로 가기·스와이프는 본문 “나가면 쓴 글은 지워져요.”, 버튼 [계속 쓰기] [나가기]. 글이 없으면 묻지 않는다. 이전·다음 제출은 같은 화면을 바꿔 넣고(replace) 뒤로 가기는 들어온 화면으로 간다.
- **#83 키보드**: 입력에 포커스가 가면 FeedbackComposer가 키보드 위로 올라가고 내용은 그 위에서 스크롤된다. 플레이어는 고정하지 않는다(키보드가 열린 작은 화면에서 입력 자리가 부족해지기 때문).
- **#84 채팅 실시간·스크롤**: 방을 열면 최신 50개를 읽고 맨 아래(최신)로 둔다. 실시간으로 남의 메시지가 오면, 맨 아래 근처(120 이내)를 보고 있을 때만 따라 내려간다(200ms, 동작 줄이기면 바로). 위를 읽는 중이면 자리를 지키고 입력 위에 작은 칩 “새 메시지”(primary-soft, label 14, 누르면 맨 아래로)를 띄운다. 내가 보낸 메시지는 언제나 맨 아래로 간다. 같은 id는 한 번만 그린다. 차단한 사람의 메시지는 실시간으로 와도 그리지 않는다.
- **#84 키보드**: 입력에 포커스가 가면 ChatComposer가 키보드 위로 올라가고 목록은 아래 끝을 유지한다(`KeyboardAvoidingView` + inverted 목록).
- **#84 길게 누르기**: 400ms. 손을 떼면 BottomSheet가 열리고 그 말풍선은 시트가 닫힐 때까지 강조(`primary-soft`). 진동(haptic) 가볍게 한 번(설정 따름).
- **#84 시트 전환**: 참여자 목록 → 프로필 시트 → 신고 시트는 같은 시트 자리에서 내용만 150ms 페이드로 바꾼다(시트를 쌓지 않음). 신고 완료·이미 신고함도 같은 시트 안에서 바뀐다. [확인]·닫기는 방으로 돌아간다.
- **#84 이름 겹침**: 메시지의 사진 버튼 라벨(“새벽감성 정보 보기”)과 참여자 목록 줄 라벨(“새벽감성”)에 같은 닉네임이 든다. 참여자 시트가 열려 있을 때는 시트 뒤 방 화면을 접근성 트리에서 숨긴다(`accessibilityViewIsModal`·`importantForAccessibility="no-hide-descendants"`).
- **#84 #85와 나누기**: 알림 끄기는 `muted`만 바꾸고 푸시는 #85. 목록·앱바의 “알림 끔” 표시만 이번에 동작한다.
- **#85 종 버튼 점**: 읽지 않은 알림(`read_at` 없음)이 하나라도 있는지만 본다(숫자·배지 숫자 없음). S-04에 들어올 때(포커스)마다, C-06에서 돌아올 때, 앱이 앞으로 올 때 다시 확인한다. 실패하면 점 없이 두고 오류는 보이지 않는다. 점은 나타나고 사라질 때 애니메이션 없음.
- **#85 C-06 줄 누르기**: 누르면 바로(서버 응답을 기다리지 않고) 그 줄을 읽음 모양으로 바꾸고 `read_at`을 쓴 뒤 이동한다(쓰기 실패해도 이동, 다음에 열 때 서버 값으로 돌아옴). 이동은 일반 화면 push(C-06 위에 쌓임, 뒤로 가면 C-06). 같은 줄을 빠르게 두 번 눌러도 한 번만 이동한다. 볼 수 없는 알림은 Alert만, [확인] 뒤 C-06에 남는다.
- **#85 목록 갱신**: C-06을 열 때마다 처음부터 다시 읽는다(실시간 구독 없음). 당겨서 새로고침은 처음 30개를 다시 읽는다. 다른 화면에서 돌아오면 이미 그려진 줄의 읽음 모양만 유지한다.
- **#85 푸시 누르기**: 앱이 켜져 있으면 지금 화면 위에 그 화면을 push(C-06을 거치지 않음), 꺼져 있다가 켜지면 역할 홈을 바닥에 두고 그 화면을 push해 뒤로 가면 홈. 볼 수 없는 알림이면 홈에서 같은 Alert. 채팅 푸시는 그 방을 연다(이미 그 방이면 그대로).
- **#85 앱을 쓰는 중 푸시**: 기기 배너로 보인다(앱 안 토스트 없음). 지금 열어 둔 채팅방의 `chat_message`만 보이지 않는다. 그때 S-04 종 점은 다음 확인 때 갱신된다.
- **이름**: 학생은 닉네임만, 트레이너는 프로필 이름. 아트보드의 이름·가격·장소·날짜는 모두 예시(더미)다.

## 6. 결정 필요

없음. #49의 1~5와 #54의 1~8은 결정됐다(`docs/decisions.md` 2026-11-22). #54 결정 요약:

- 가격대 구간: 1회 3만 원 미만 / 3만~5만 원 / 5만~7만 원 / 7만 원 이상 + 전체 (PM)
- 지역 필터는 시·군·구 하나, 시·도 '전체' 허용. 장르는 여러 개를 고르면 하나라도 맞으면(OR) (팀장)
- 가입 순서: C-02 → C-03 → C-04 → C-05, 트레이너는 C-04 → C-05 → T-01 (팀장, #79에서 C-05를 거치게 고침: 팀장 결정 2026-12-10 (1). 파일럿은 C-03 없음)
- 이미 가입한 사람이 다시 본인인증하면 가입 수단을 알려 주고 그 로그인으로 가는 버튼을 둔다 (PM)
- 약관·개인정보 처리방침: C-02 버튼 아래 안내 문구와 링크. 스토어 제출 전 법률 확인 (PM)
- 닉네임 2~12자·중복 허용, 프로필 사진은 선택. 후기 신고 이유는 직접 입력만 (팀장)
