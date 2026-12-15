import { ChatListScreen } from "../../src/screens/chat/ChatListScreen";
import { FindScreen } from "../../src/screens/FindScreen";
import { HomeScreen } from "../../src/screens/HomeScreen";
import { LessonsScreen } from "../../src/screens/LessonsScreen";
import { StudentMyInfoScreen } from "../../src/screens/StudentMyInfoScreen";
import { StudentTabsScreen, useGoToTab, useStudentTab } from "../../src/navigation/StudentShell";

// 학생 탭 화면: 홈(S-04·S-05) · 찾기(S-20) · 레슨(S-13) · 채팅(S-17) · 내 정보(S-19, #134 최소) + 하단 탭바
export default function StudentTabs() {
  const tab = useStudentTab();
  const goToTab = useGoToTab();
  return (
    <StudentTabsScreen>
      {tab === "home" ? (
        <HomeScreen />
      ) : tab === "find" ? (
        <FindScreen />
      ) : tab === "chat" ? (
        <ChatListScreen
          roomPath={(roomId) => `/chat/${roomId}`}
          onFindTrainer={() => goToTab("find")}
        />
      ) : tab === "me" ? (
        <StudentMyInfoScreen />
      ) : (
        <LessonsScreen />
      )}
    </StudentTabsScreen>
  );
}
