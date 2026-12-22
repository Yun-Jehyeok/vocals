import type { Href } from "expo-router";
import { Redirect } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { useAccount } from "../src/account/AccountProvider";
import { useAuth } from "../src/auth/AuthProvider";
import { ConfigMissingScreen } from "../src/screens/ConfigMissingScreen";
import { LandingErrorScreen } from "../src/screens/LandingErrorScreen";
import { linkEntryPath, linkSignupPath, useLinkJoin } from "../src/link/LinkJoin";
import { showStudentOnly } from "../src/screens/LinkEntryScreen";
import { LoginScreen } from "../src/screens/LoginScreen";
import { RolePendingScreen } from "../src/screens/RolePendingScreen";
import { RoleSelectScreen } from "../src/screens/signup/RoleSelectScreen";
import { TrainerPendingScreen } from "../src/screens/signup/TrainerPendingScreen";
import { WithdrawnAccountScreen } from "../src/screens/WithdrawnAccountScreen";
import { colors } from "../src/theme";

// 첫 화면 분기(#56 결정 2, screens 1장, AUTH-02, #63 결정 1, #79 B3):
// 세션 확인 중 스플래시 → 로그인 안 됨 C-02 → 로그인됨이면 users 행 확인(그동안 스플래시)
// → 행 없음 C-04 역할 선택(#79) / 학생 탭(S-04·S-05는 홈 탭이 고른다) / 승인·정지 트레이너는 트레이너 탭(T-06, #71 결정 3)
// / 승인 전·거절 트레이너 T-02(#79) / 탈퇴한 계정 "탈퇴한 계정이에요"(#169) / 운영자 등 "준비 중" 자리 표시.
// 내 정보 조회가 실패하면 C-04·T-02로 보내지 않고 오류 + [다시 시도].
// 링크 진입(#81): S-01 [시작하기]에서 로그인하러 왔으면(링크가 메모리에 있음) 로그인 뒤
// 가입 전 → C-05(링크 진입, 학생 고정) / 학생 → 그 S-01(다시 누르지 않아도 합류) / 그 밖의 계정 → 안내 뒤 역할 첫 화면.
export default function Index() {
  const { state } = useAuth();
  const { account } = useAccount();
  const { pending, setPending } = useLinkJoin();
  const blank = <View style={{ flex: 1, backgroundColor: colors.surface }} />;
  switch (state.status) {
    case "loading":
      return blank;
    case "configMissing":
      return <ConfigMissingScreen />;
    case "signedOut":
      return <LoginScreen />;
    case "signedIn":
      break;
  }
  switch (account.status) {
    case "idle":
    case "loading":
      return blank;
    case "error":
      return <LandingErrorScreen />;
    case "ready":
      break;
  }
  // 탈퇴한 계정(#169 T6): 링크 진입·역할과 관계없이 "탈퇴한 계정이에요"
  if (account.me?.status === "withdrawn") return <WithdrawnAccountScreen userId={account.me.id} />;
  if (pending !== null) {
    switch (account.landing) {
      case "C-04":
      case "C-05":
        return <Redirect href={linkSignupPath(pending) as Href} />;
      case "S-04":
      case "S-05":
        return <Redirect href={linkEntryPath(pending) as Href} />;
      default:
        return <StudentOnly onDone={() => setPending(null)} />;
    }
  }
  switch (account.landing) {
    case "C-02":
      return <LoginScreen />;
    case "C-04":
      return <RoleSelectScreen />;
    case "C-05":
      return <Redirect href="/signup-profile?entry=link" />;
    case "T-02":
    case "T-02-rejected":
      return <TrainerPendingScreen />;
    case "role-pending":
      return <RolePendingScreen />;
    case "S-04":
    case "S-05":
      return <Redirect href="/home" />;
    case "T-06":
      return <Redirect href="/trainer-home" />;
  }
}

/** 트레이너·운영자 계정으로 로그인한 링크 진입(design C-01): 링크를 버리고 안내한 뒤 그 역할의 첫 화면으로 */
function StudentOnly({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    onDone();
    showStudentOnly();
    // 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <View style={{ flex: 1, backgroundColor: colors.surface }} />;
}
