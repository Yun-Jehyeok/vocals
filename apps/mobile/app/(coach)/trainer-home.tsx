import { ChatListScreen } from "../../src/screens/chat/ChatListScreen";
import { ScheduleScreen } from "../../src/screens/trainer/ScheduleScreen";
import { StudentsScreen } from "../../src/screens/trainer/StudentsScreen";
import { MyInfoScreen } from "../../src/screens/trainer/MyInfoScreen";
import { TrainerHomeScreen } from "../../src/screens/trainer/TrainerHomeScreen";
import { TrainerTabsScreen, useTrainerTab } from "../../src/navigation/TrainerShell";

// 트레이너 탭 화면: 홈(T-06) · 학생(T-07) · 일정(T-11) · 채팅(T-22) · 내 정보(T-23, #81 최소) + 하단 탭바
export default function TrainerTabs() {
  const tab = useTrainerTab();
  return (
    <TrainerTabsScreen>
      {tab === "home" ? (
        <TrainerHomeScreen />
      ) : tab === "students" ? (
        <StudentsScreen />
      ) : tab === "schedule" ? (
        <ScheduleScreen />
      ) : tab === "chat" ? (
        <ChatListScreen roomPath={(roomId) => `/coach-chat/${roomId}`} />
      ) : (
        <MyInfoScreen />
      )}
    </TrainerTabsScreen>
  );
}
