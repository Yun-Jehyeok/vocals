import { WithdrawScreen } from "../src/screens/WithdrawScreen";

// C-08 탈퇴 확인(#169). S-19·T-23·T-02의 [탈퇴하기]에서 쌓이는 화면으로 연다.
// 열 수 없는 계정(로그아웃·운영자·탈퇴한 계정 등)이면 화면이 첫 화면 분기로 돌려보낸다.
export default function WithdrawRoute() {
  return <WithdrawScreen />;
}
