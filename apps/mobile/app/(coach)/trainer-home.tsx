import { ScheduleScreen } from "../../src/screens/trainer/ScheduleScreen";
import { TrainerHomeScreen } from "../../src/screens/trainer/TrainerHomeScreen";
import { TrainerTabsScreen, useTrainerTab } from "../../src/navigation/TrainerShell";

// 트레이너 탭 화면: 홈(T-06) · 일정(T-11) + 하단 탭바
export default function TrainerTabs() {
  const tab = useTrainerTab();
  return (
    <TrainerTabsScreen>
      {tab === "home" ? <TrainerHomeScreen /> : <ScheduleScreen />}
    </TrainerTabsScreen>
  );
}
