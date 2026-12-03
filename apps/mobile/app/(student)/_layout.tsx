import { Redirect } from "expo-router";
import { useStudent } from "../../src/account/AccountProvider";
import { StudentShell } from "../../src/navigation/StudentShell";

// 학생 탭(screens 1장, design 3장 TabBar): 홈 · 찾기 · 레슨 · 채팅 · 내 정보.
// 학생 계정(로그인 뒤 갈 화면이 S-04·S-05)이 아니면 첫 화면 분기로 돌려보낸다.
export default function StudentLayout() {
  const student = useStudent();
  if (!student) return <Redirect href="/" />;
  return <StudentShell />;
}
