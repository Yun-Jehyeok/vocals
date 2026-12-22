// S-19 내 정보 — #134 최소(AUTH-07, NOTI-01, 팀장 결정 2026-12-15, design S-19).
// 머리: 사진 56(users.profile_image_url, 없으면 neutral-soft 원 + user 아이콘) + 닉네임(users.nickname 그대로) + caption “학생”.
// 묶음 셋: 내 계정 — 프로필 수정 / 레슨과 결제 — 수강권 / 앱 — 설정.
// #142부터 [프로필 수정]은 학생 프로필 수정 화면(/my-profile)을 연다(팀장 결정 2026-12-15 (1), AUTH-06).
// #180부터 [수강권]은 S-06(/tickets)을 push로 열고, [결제 내역]은 파일럿 동안 그리지 않는다(결정 T4, 결제가 붙으면 되살린다).
// #182부터 [설정]은 C-07(/settings)을 연다(T-23과 같은 화면).
// 내 정보는 로그인 뒤 갈 화면을 정할 때 이미 읽었다(AccountProvider). 학생 화면 틀은 그 값이 있을 때만 열리므로
// 머리의 로딩·오류 상태(design S-19 로딩·오류)는 여기서 생기지 않는다.
// 화면 틀·[로그아웃]은 T-23과 같은 MyInfoView를 쓴다.
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { useStudent } from "../account/AccountProvider";
import { markUserRequest } from "../lib/loadingClock";
import { SETTINGS_PATH } from "./SettingsScreen";
import type { MyInfoGroup } from "./me/MyInfoView";
import { MyInfoView } from "./me/MyInfoView";
import { TICKETS_PATH } from "./tickets/paths";

/** S-19 › 프로필 수정 주소(#142) */
export const STUDENT_PROFILE_EDIT_PATH = "/my-profile";

// Feather 세트에 ticket이 없어 수강권은 credit-card(#85 알림과 같다) — 디자인 확인 대상
const groups = (
  openProfileEdit: () => void,
  openTickets: () => void,
  openSettings: () => void,
): MyInfoGroup[] => [
  { title: "내 계정", rows: [{ label: "프로필 수정", icon: "edit-2", onPress: openProfileEdit }] },
  {
    title: "레슨과 결제",
    rows: [{ label: "수강권", icon: "credit-card", onPress: openTickets }],
  },
  { title: "앱", rows: [{ label: "설정", icon: "settings", onPress: openSettings }] },
];

export function StudentMyInfoScreen() {
  const student = useStudent();
  const router = useRouter();
  if (!student) return null;
  const openProfileEdit = () => {
    markUserRequest();
    router.push(STUDENT_PROFILE_EDIT_PATH as Href);
  };
  const openTickets = () => {
    markUserRequest();
    router.push(TICKETS_PATH as Href);
  };
  const openSettings = () => router.push(SETTINGS_PATH as Href);
  return (
    <MyInfoView
      name={student.me.nickname}
      caption="학생"
      imageUrl={student.me.profile_image_url}
      fallback={{ kind: "icon" }}
      groups={groups(openProfileEdit, openTickets, openSettings)}
    />
  );
}
