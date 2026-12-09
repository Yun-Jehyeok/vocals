import { ScheduleScreen } from "../../src/screens/trainer/ScheduleScreen";
import { StudentsScreen } from "../../src/screens/trainer/StudentsScreen";
import { TrainerHomeScreen } from "../../src/screens/trainer/TrainerHomeScreen";
import { TrainerTabsScreen, useTrainerTab } from "../../src/navigation/TrainerShell";

// 트레이너 탭 화면: 홈(T-06) · 학생(T-07) · 일정(T-11) + 하단 탭바
export default function TrainerTabs() {
  const tab = useTrainerTab();
  return (
    <TrainerTabsScreen>
      {tab === "home" ? (
        <TrainerHomeScreen />
      ) : tab === "students" ? (
        <StudentsScreen />
      ) : (
        <ScheduleScreen />
      )}
    </TrainerTabsScreen>
  );
}
