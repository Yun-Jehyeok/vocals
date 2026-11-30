import { FindScreen } from "../../src/screens/FindScreen";
import { HomeScreen } from "../../src/screens/HomeScreen";
import { LessonsScreen } from "../../src/screens/LessonsScreen";
import { useStudentTab } from "../../src/navigation/StudentShell";

// 학생 탭 화면: 홈(S-04·S-05) · 찾기(S-20) · 레슨(S-13). 탭은 하단 탭바가 바꾼다
export default function StudentTabs() {
  const tab = useStudentTab();
  switch (tab) {
    case "home":
      return <HomeScreen />;
    case "find":
      return <FindScreen />;
    case "lessons":
      return <LessonsScreen />;
  }
}
