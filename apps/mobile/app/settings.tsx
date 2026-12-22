import { Redirect } from "expo-router";
import { useStudent, useTrainer } from "../src/account/AccountProvider";
import { SettingsScreen } from "../src/screens/SettingsScreen";

// C-07 설정(#182). 학생(S-19)과 승인·정지 트레이너(T-23)의 [설정]에서 쌓이는 화면으로 연다. 두 역할 같은 화면(T2).
// 그 밖(로그아웃·승인 전·거절 트레이너·운영자·탈퇴한 계정)이면 첫 화면 분기로 돌려보낸다.
export default function SettingsRoute() {
  const student = useStudent();
  const trainer = useTrainer();
  if (!student && !trainer) return <Redirect href="/" />;
  return <SettingsScreen />;
}
