import { Redirect } from "expo-router";
import { View } from "react-native";
import { useAccount } from "../src/account/AccountProvider";
import { useAuth } from "../src/auth/AuthProvider";
import { ConfigMissingScreen } from "../src/screens/ConfigMissingScreen";
import { LandingErrorScreen } from "../src/screens/LandingErrorScreen";
import { LoginScreen } from "../src/screens/LoginScreen";
import { RolePendingScreen } from "../src/screens/RolePendingScreen";
import { RoleSelectScreen } from "../src/screens/signup/RoleSelectScreen";
import { TrainerPendingScreen } from "../src/screens/signup/TrainerPendingScreen";
import { colors } from "../src/theme";

// 첫 화면 분기(#56 결정 2, screens 1장, AUTH-02, #63 결정 1, #79 B3):
// 세션 확인 중 스플래시 → 로그인 안 됨 C-02 → 로그인됨이면 users 행 확인(그동안 스플래시)
// → 행 없음 C-04 역할 선택(#79) / 학생 탭(S-04·S-05는 홈 탭이 고른다) / 승인·정지 트레이너는 트레이너 탭(T-06, #71 결정 3)
// / 승인 전·거절 트레이너 T-02(#79) / 운영자·탈퇴 "준비 중" 자리 표시.
// 내 정보 조회가 실패하면 C-04·T-02로 보내지 않고 오류 + [다시 시도].
export default function Index() {
  const { state } = useAuth();
  const { account } = useAccount();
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
