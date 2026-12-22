// T-23 내 정보 — #81 최소(TRN-02, 팀장 결정 2026-12-11 (7), design T-23) + #134 [로그아웃](AUTH-07, NOTI-01).
// 머리: 사진 56 + 이름(title-1) + caption “트레이너”(누르는 동작 없음).
// 묶음 셋: 레슨 — 프로필 편집 · 레슨 상품 · 링크 공유 / 학생과 정산 — 받은 후기 · 정산 계좌 · 정산 내역 / 앱 — 설정.
// [링크 공유]는 T-05로, [프로필 편집]은 T-03으로(#142, 팀장 결정 2026-12-15 (2)), [설정]은 C-07로(#182, S-19와 같은 화면) 간다. 나머지 줄은 "준비 중이에요" 안내만 띄우고 T-23에 남는다. 링크 글자는 여기 보이지 않는다.
// 화면 틀·[로그아웃]은 S-19와 같은 MyInfoView를 쓴다.
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { useTrainer } from "../../account/AccountProvider";
import { initials } from "../../lib/format";
import { markUserRequest } from "../../lib/loadingClock";
import type { MyInfoGroup } from "../me/MyInfoView";
import { MyInfoView } from "../me/MyInfoView";
import { SETTINGS_PATH } from "../SettingsScreen";
import { PROFILE_EDIT_PATH } from "../signup/common";

/** T-05 프로필 링크 공유 주소 */
export const LINK_SHARE_PATH = "/link-share";

export function MyInfoScreen() {
  const trainer = useTrainer();
  const router = useRouter();
  if (!trainer) return null;

  const openLinkShare = () => {
    markUserRequest();
    router.push(LINK_SHARE_PATH as Href);
  };
  const openProfileEdit = () => {
    markUserRequest();
    router.push(PROFILE_EDIT_PATH as Href);
  };
  const openSettings = () => router.push(SETTINGS_PATH as Href);
  const groups: MyInfoGroup[] = [
    {
      title: "레슨",
      rows: [
        { label: "프로필 편집", icon: "edit-2", onPress: openProfileEdit },
        { label: "레슨 상품", icon: "music" },
        { label: "링크 공유", icon: "link", onPress: openLinkShare },
      ],
    },
    {
      title: "학생과 정산",
      rows: [
        { label: "받은 후기", icon: "message-square" },
        { label: "정산 계좌", icon: "credit-card" },
        { label: "정산 내역", icon: "file-text" },
      ],
    },
    { title: "앱", rows: [{ label: "설정", icon: "settings", onPress: openSettings }] },
  ];

  return (
    <MyInfoView
      name={trainer.name}
      caption="트레이너"
      imageUrl={trainer.me.profile_image_url}
      fallback={{ kind: "initials", text: initials(trainer.name, "end") }}
      groups={groups}
    />
  );
}
