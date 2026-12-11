// 트레이너 화면 틀(screens 1장, design 3장 TabBar·4장, 2026-12-08 결정 3·4).
// 하단 탭바는 탭의 첫 화면(T-06 홈, T-07 학생, T-11 일정, T-22 채팅)에만 있다. 탭은 /trainer-home 안에서 바로 바꾼다.
// 상세(T-08, T-12, T-13, T-15, T-17, T-22 채팅방)는 탭 위 스택으로 열고 뒤로 가기로 돌아간다(탭바 없음, 탭 선택은 그대로 남는다).
// 학생 탭은 #73부터 T-07, 채팅 탭은 #84부터 T-22.
// 내 정보 탭은 #81부터 최소 T-23(링크 공유만 동작, 팀장 결정 2026-12-11 (7)).
import { Stack, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { TabBar } from "../components/TabBar";
import { markUserRequest } from "../lib/loadingClock";
import { showPreparing } from "../lib/preparing";
import { colors } from "../theme";
import { ROLE_TABS } from "./roleTabs";

/** 트레이너 탭 화면이 있는 주소 */
export const TRAINER_HOME_PATH = "/trainer-home";

export type TrainerTabKey = "home" | "students" | "schedule" | "chat" | "me";
const TRAINER_TABS: readonly TrainerTabKey[] = ["home", "students", "schedule", "chat", "me"];
const PREPARING_TABS: Record<string, string> = {};

interface TrainerShellValue {
  tab: TrainerTabKey;
  selectTab: (key: TrainerTabKey) => void;
  /** 숙제를 등록하거나 출결을 기록하면 늘어난다. 회차·숙제를 보여 주는 화면은 이 값으로 다시 읽는다 */
  dataVersion: number;
  dataChanged: () => void;
}

const TrainerShellContext = createContext<TrainerShellValue | null>(null);

function useTrainerShell(): TrainerShellValue {
  const value = useContext(TrainerShellContext);
  if (!value) throw new Error("TrainerShell 안에서 써야 합니다");
  return value;
}

export function useTrainerTab(): TrainerTabKey {
  return useTrainerShell().tab;
}

/** 데이터 버전(다시 읽기 기준)과 바뀜 알리기 */
export function useTrainerData(): { version: number; changed: () => void } {
  const { dataVersion, dataChanged } = useTrainerShell();
  return { version: dataVersion, changed: dataChanged };
}

/** 탭으로 가기: 상세 화면에서 부르면 스택을 닫고 탭 화면으로 돌아간다 */
export function useGoToTrainerTab(): (key: TrainerTabKey) => void {
  const { selectTab } = useTrainerShell();
  const router = useRouter();
  return useCallback(
    (key: TrainerTabKey) => {
      selectTab(key);
      if (router.canDismiss()) router.dismissTo(TRAINER_HOME_PATH);
    },
    [selectTab, router],
  );
}

/** children: 스택 밖에서 이 틀의 문맥을 쓰는 것(누른 푸시 받기, #85) */
export function TrainerShell({ children }: { children?: ReactNode }) {
  const [tab, setTab] = useState<TrainerTabKey>("home");
  const [dataVersion, setDataVersion] = useState(0);
  const selectTab = useCallback((key: TrainerTabKey) => {
    markUserRequest();
    setTab(key);
  }, []);
  const dataChanged = useCallback(() => setDataVersion((n) => n + 1), []);
  const value = useMemo(
    () => ({ tab, selectTab, dataVersion, dataChanged }),
    [tab, selectTab, dataVersion, dataChanged],
  );
  return (
    <TrainerShellContext.Provider value={value}>
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }}
      />
      {children}
    </TrainerShellContext.Provider>
  );
}

/** 탭 화면: 지금 탭의 첫 화면 + 하단 탭바 */
export function TrainerTabsScreen({ children }: { children: ReactNode }) {
  const { tab, selectTab } = useTrainerShell();
  const onSelect = (key: string) => {
    const preparing = PREPARING_TABS[key];
    if (preparing) {
      showPreparing(preparing);
      return;
    }
    if ((TRAINER_TABS as readonly string[]).includes(key)) selectTab(key as TrainerTabKey);
  };
  return (
    <View style={styles.root}>
      <View style={styles.content}>{children}</View>
      <TabBar tabs={ROLE_TABS.trainer} selectedKey={tab} onSelect={onSelect} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: { flex: 1 },
});
