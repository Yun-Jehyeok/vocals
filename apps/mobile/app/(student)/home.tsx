import { FindScreen } from "../../src/screens/FindScreen";
import { HomeScreen } from "../../src/screens/HomeScreen";
import { LessonsScreen } from "../../src/screens/LessonsScreen";
import { StudentTabsScreen, useStudentTab } from "../../src/navigation/StudentShell";

// 학생 탭 화면: 홈(S-04·S-05) · 찾기(S-20) · 레슨(S-13) + 하단 탭바
export default function StudentTabs() {
  const tab = useStudentTab();
  return (
    <StudentTabsScreen>
      {tab === "home" ? <HomeScreen /> : tab === "find" ? <FindScreen /> : <LessonsScreen />}
    </StudentTabsScreen>
  );
}
