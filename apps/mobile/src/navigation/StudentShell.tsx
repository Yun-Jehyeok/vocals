// 학생 화면 틀: 지금 화면 하나(Slot) + 하단 탭(screens 1장, design 3장 TabBar).
// 홈·찾기·레슨 탭은 같은 주소(/home) 안에서 바로 바꾼다(탭을 누르면 그 자리에서 열린다).
// 탭 안에서 연 화면(S-01, S-14)도 탭바를 그대로 두고, 탭을 누르면 그 화면을 닫고 탭으로 돌아간다.
// 채팅·내 정보 탭은 이번 범위 밖이라 누르면 "준비 중" 안내만(이슈 #63).
import { Slot, usePathname, useRouter } from "expo-router";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { TabBar } from "../components/TabBar";
import { markUserRequest } from "../lib/loadingClock";
import { showPreparing } from "../lib/preparing";
import { colors } from "../theme";
import { ROLE_TABS } from "./roleTabs";

/** 학생 탭 화면이 있는 주소 */
export const STUDENT_HOME_PATH = "/home";

export type StudentTabKey = "home" | "find" | "lessons";
const STUDENT_TABS: readonly StudentTabKey[] = ["home", "find", "lessons"];
const PREPARING_TABS: Record<string, string> = { chat: "채팅", me: "내 정보" };

interface StudentTabsValue {
  tab: StudentTabKey;
  goToTab: (key: StudentTabKey) => void;
}

const StudentTabsContext = createContext<StudentTabsValue | null>(null);

export function useStudentTab(): StudentTabKey {
  return useContext(StudentTabsContext)?.tab ?? "home";
}

/** 탭으로 가기: 탭 안에서 연 화면이면 닫고 탭 화면으로 돌아간다 */
export function useGoToTab(): (key: StudentTabKey) => void {
  const value = useContext(StudentTabsContext);
  if (!value) throw new Error("StudentShell 안에서 써야 합니다");
  return value.goToTab;
}

export function StudentShell() {
  const pathname = usePathname();
  const router = useRouter();
  const [tab, setTab] = useState<StudentTabKey>("home");

  const goToTab = useCallback(
    (key: StudentTabKey) => {
      markUserRequest();
      setTab(key);
      if (pathname !== STUDENT_HOME_PATH) router.dismissTo(STUDENT_HOME_PATH);
    },
    [pathname, router],
  );
  const value = useMemo(() => ({ tab, goToTab }), [tab, goToTab]);

  const onSelect = (key: string) => {
    const preparing = PREPARING_TABS[key];
    if (preparing) {
      showPreparing(preparing);
      return;
    }
    if ((STUDENT_TABS as readonly string[]).includes(key)) goToTab(key as StudentTabKey);
  };

  return (
    <StudentTabsContext.Provider value={value}>
      <View style={styles.root}>
        <View style={styles.content}>
          <Slot />
        </View>
        <TabBar tabs={ROLE_TABS.student} selectedKey={tab} onSelect={onSelect} />
      </View>
    </StudentTabsContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: { flex: 1 },
});
