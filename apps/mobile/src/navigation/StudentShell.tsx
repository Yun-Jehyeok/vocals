// 학생 화면 틀(screens 1장, design 3장 TabBar, 디자인 답 2026-11-30).
// 하단 탭바는 탭의 첫 화면(S-04·S-05·S-20·S-13·S-17·S-19)에만 있다. 홈·찾기·레슨·채팅 탭은 /home 안에서 바로 바꾼다.
// 상세(S-01, S-14, 채팅방 S-18·S-21)는 탭 위 스택으로 열고 뒤로 가기로 돌아간다(탭 선택은 그대로 남는다).
// 채팅 탭은 #84부터 S-17. 내 정보 탭은 #134부터 최소 S-19(줄은 "준비 중", [로그아웃]만 동작).
import { Stack, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { TabBar } from "../components/TabBar";
import { markUserRequest } from "../lib/loadingClock";
import { showPreparing } from "../lib/preparing";
import { colors } from "../theme";
import { ROLE_TABS } from "./roleTabs";

/** 학생 탭 화면이 있는 주소 */
export const STUDENT_HOME_PATH = "/home";

export type StudentTabKey = "home" | "find" | "lessons" | "chat" | "me";
const STUDENT_TABS: readonly StudentTabKey[] = ["home", "find", "lessons", "chat", "me"];
const PREPARING_TABS: Record<string, string> = {};

interface StudentTabsValue {
  tab: StudentTabKey;
  /** 탭 화면 안에서 탭 바꾸기 */
  selectTab: (key: StudentTabKey) => void;
  /** 알림을 읽거나 하면 늘어난다(#83 S-16을 열면 S-04 "새로 온 피드백"을 다시 읽는다) */
  dataVersion: number;
  dataChanged: () => void;
}

const StudentTabsContext = createContext<StudentTabsValue | null>(null);

function useStudentTabs(): StudentTabsValue {
  const value = useContext(StudentTabsContext);
  if (!value) throw new Error("StudentShell 안에서 써야 합니다");
  return value;
}

export function useStudentTab(): StudentTabKey {
  return useStudentTabs().tab;
}

/** 데이터 버전(다시 읽기 기준)과 바뀜 알리기 */
export function useStudentData(): { version: number; changed: () => void } {
  const { dataVersion, dataChanged } = useStudentTabs();
  return { version: dataVersion, changed: dataChanged };
}

/** 탭으로 가기: 상세 화면에서 부르면 스택을 닫고 탭 화면으로 돌아간다 */
export function useGoToTab(): (key: StudentTabKey) => void {
  const { selectTab } = useStudentTabs();
  const router = useRouter();
  return useCallback(
    (key: StudentTabKey) => {
      selectTab(key);
      if (router.canDismiss()) router.dismissTo(STUDENT_HOME_PATH);
    },
    [selectTab, router],
  );
}

/** 학생 화면 스택. 탭 선택은 스택 위에 두어 상세를 열고 닫아도 남는다 */
/** children: 스택 밖에서 이 틀의 문맥을 쓰는 것(누른 푸시 받기, #85) */
export function StudentShell({ children }: { children?: ReactNode }) {
  const [tab, setTab] = useState<StudentTabKey>("home");
  const selectTab = useCallback((key: StudentTabKey) => {
    markUserRequest();
    setTab(key);
  }, []);
  const [dataVersion, setDataVersion] = useState(0);
  const dataChanged = useCallback(() => setDataVersion((n) => n + 1), []);
  const value = useMemo(
    () => ({ tab, selectTab, dataVersion, dataChanged }),
    [tab, selectTab, dataVersion, dataChanged],
  );
  return (
    <StudentTabsContext.Provider value={value}>
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }}
      />
      {children}
    </StudentTabsContext.Provider>
  );
}

/** 탭 화면(/home): 지금 탭의 첫 화면 + 하단 탭바 */
export function StudentTabsScreen({ children }: { children: ReactNode }) {
  const { tab, selectTab } = useStudentTabs();
  const onSelect = (key: string) => {
    const preparing = PREPARING_TABS[key];
    if (preparing) {
      showPreparing(preparing);
      return;
    }
    if ((STUDENT_TABS as readonly string[]).includes(key)) selectTab(key as StudentTabKey);
  };
  return (
    <View style={styles.root}>
      <View style={styles.content}>{children}</View>
      <TabBar tabs={ROLE_TABS.student} selectedKey={tab} onSelect={onSelect} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: { flex: 1 },
});
