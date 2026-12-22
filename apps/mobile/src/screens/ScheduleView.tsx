// S-10 일정(레슨 탭 › 일정, #179, SCH-09, design S-10): 다가오는 레슨(끝나지 않은 회차, 이른 순, 모두, 제목 옆 건수)
// → 지난 레슨(끝난 회차, 최근 순, 30개씩 더 불러오기, 결정 T2). 줄(SessionRow)을 누르면 그 회차 S-11.
// 줄은 레슨 탭 스크롤 안에 바로 그린다(가상 목록 아님). 읽기만 한다(쓰기·rpc·서버 함수 없음).
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { Card, SectionHeader } from "../components/Layout";
import { SessionRow } from "../components/SessionRow";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import type { StudentSchedule, StudentSession } from "../data/studentSchedule";
import { loadPastSessions, loadStudentSchedule } from "../data/studentSchedule";
import { markUserRequest } from "../lib/loadingClock";
import type { LoadState } from "../lib/useLoader";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { colors, radii, sizes, spacing, typography } from "../theme";

type ScheduleData = StudentSchedule & { now: Date };

interface MorePages {
  /** 이 쪽들을 붙인 첫 읽기 결과(다시 읽으면 버린다) */
  base: ScheduleData;
  sessions: StudentSession[];
  hasMore: boolean;
  status: "idle" | "loading" | "error";
}

export interface ScheduleController {
  state: LoadState<ScheduleData | null>;
  past: StudentSession[];
  moreStatus: "idle" | "loading" | "error";
  /** 지난 레슨 다음 30개(목록 끝에 닿았을 때). 실패한 뒤에는 retry로만 다시 한다 */
  loadMore: (retry?: boolean) => void;
  reload: () => void;
  refresh: () => Promise<void>;
}

/** 일정 보기 데이터. active가 아니면(숙제 보기) 읽지 않는다 */
export function useStudentSchedule(
  studentId: string | null,
  trainerId: string | null,
  active: boolean,
): ScheduleController {
  const { client } = useAuth();
  const loader = useLoader<ScheduleData | null>(
    async () => {
      if (!active) return null;
      if (!client || !studentId) throw new Error("no client");
      const now = new Date();
      return { now, ...(await loadStudentSchedule(client, studentId, trainerId, now)) };
    },
    `${active}:${Boolean(client)}:${studentId}:${trainerId ?? "all"}`,
  );
  const base = loader.state.status === "ready" ? loader.state.data : null;
  const [more, setMore] = useState<MorePages | null>(null);
  const current = more && base && more.base === base ? more : null;
  const busy = useRef(false);

  const loadMore = useCallback(
    (retry = false) => {
      if (!client || !studentId || !base || busy.current) return;
      const start: MorePages = current ?? {
        base,
        sessions: [],
        hasMore: base.hasMorePast,
        status: "idle",
      };
      if (!start.hasMore || (start.status === "error" && !retry)) return;
      busy.current = true;
      if (retry) markUserRequest();
      setMore({ ...start, status: "loading" });
      const offset = base.past.length + start.sessions.length;
      loadPastSessions(client, studentId, trainerId, base.now, offset)
        .then((page) => {
          setMore((prev) => {
            const from = prev && prev.base === base ? prev : start;
            // 같은 회차를 두 번 그리지 않는다(쪽 사이에 회차가 끝나 밀려도)
            const seen = new Set([...base.past, ...from.sessions].map((s) => s.id));
            return {
              base,
              sessions: [...from.sessions, ...page.sessions.filter((s) => !seen.has(s.id))],
              hasMore: page.hasMore,
              status: "idle",
            };
          });
        })
        .catch(() => {
          setMore((prev) => ({ ...(prev && prev.base === base ? prev : start), status: "error" }));
        })
        .finally(() => {
          busy.current = false;
        });
    },
    [client, studentId, trainerId, base, current],
  );

  return {
    state: loader.state,
    past: base ? [...base.past, ...(current?.sessions ?? [])] : [],
    moreStatus: current?.status ?? "idle",
    loadMore,
    reload: loader.reload,
    refresh: loader.refresh,
  };
}

/** 레슨 탭 스크롤이 끝 근처에 닿았는가(지난 레슨 더 불러오기) */
export function nearEnd(e: {
  nativeEvent: {
    contentOffset: { y: number };
    contentSize: { height: number };
    layoutMeasurement: { height: number };
  };
}): boolean {
  const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
  return (
    contentOffset.y + layoutMeasurement.height >= contentSize.height - layoutMeasurement.height
  );
}

export function ScheduleBody({ schedule }: { schedule: ScheduleController }) {
  const router = useRouter();
  const showSkeleton = useSkeleton(schedule.state);
  const open = (session: StudentSession) => {
    markUserRequest();
    router.push(`/lesson/${session.id}` as Href);
  };

  if (schedule.state.status === "loading") {
    return showSkeleton ? <ScheduleSkeleton /> : null;
  }
  if (schedule.state.status === "error" || schedule.state.data === null) {
    return (
      <StateView
        icon="alert-circle"
        tone="danger"
        title="일정을 불러오지 못했어요"
        description="인터넷 연결을 확인하고 다시 시도해 주세요. 화면을 아래로 당겨도 새로고침돼요."
      >
        <Button label="다시 시도" variant="secondary" onPress={schedule.reload} />
      </StateView>
    );
  }
  const { now, upcoming } = schedule.state.data;
  const past = schedule.past;
  if (upcoming.length === 0 && past.length === 0) {
    return (
      <StateView
        icon="calendar"
        title="아직 레슨 일정이 없어요"
        description="트레이너가 일정을 입력하면 여기에 보여요."
      />
    );
  }
  return (
    <View style={styles.sections}>
      <View style={styles.section}>
        <SectionHeader title="다가오는 레슨" count={upcoming.length} />
        {upcoming.length === 0 ? (
          <Card style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <Icon name="calendar" color={colors.inkMuted} />
            </View>
            <Text style={styles.emptyTitle}>다가오는 레슨이 없어요</Text>
            <Text style={styles.caption}>트레이너가 일정을 입력하면 여기에 보여요.</Text>
          </Card>
        ) : (
          <Card style={styles.listCard}>
            {upcoming.map((s, i) => (
              <SessionRow
                key={s.id}
                session={s}
                now={now}
                divider={i > 0}
                onPress={() => open(s)}
              />
            ))}
          </Card>
        )}
      </View>
      {past.length > 0 ? (
        <View style={styles.section}>
          <SectionHeader title="지난 레슨" />
          <Card style={styles.listCard}>
            {past.map((s, i) => (
              <SessionRow
                key={s.id}
                session={s}
                now={now}
                divider={i > 0}
                onPress={() => open(s)}
              />
            ))}
            {schedule.moreStatus === "loading" ? (
              <View role="status" style={styles.footer}>
                <ActivityIndicator size="small" color={colors.inkMuted} />
                <Text style={styles.caption}>더 불러오는 중</Text>
              </View>
            ) : schedule.moreStatus === "error" ? (
              <View style={styles.footer}>
                <Icon name="alert-circle" size={16} color={colors.dangerInk} />
                <Text accessibilityRole="alert" style={styles.footerError}>
                  더 불러오지 못했어요
                </Text>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => schedule.loadMore(true)}
                  style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
                >
                  <Text style={styles.retryText}>다시 시도</Text>
                </Pressable>
              </View>
            ) : null}
          </Card>
        </View>
      ) : null}
    </View>
  );
}

function ScheduleSkeleton() {
  return (
    <Skeleton style={styles.sections}>
      {["다가오는 레슨", "지난 레슨"].map((title) => (
        <View key={title} style={styles.section}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {[0, 1, 2].map((i) => (
            <SkeletonBlock key={i} height={64} radius={radii.radiusLg} />
          ))}
        </View>
      ))}
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  sections: { gap: spacing.space6, marginTop: spacing.space2 },
  section: { gap: spacing.space3 },
  sectionTitle: { ...typography.title2, color: colors.ink },
  listCard: { paddingVertical: 0, gap: 0 },
  emptyCard: { alignItems: "center", gap: spacing.space2, paddingVertical: spacing.space6 },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { ...typography.bodyStrong, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  footer: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space2,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  footerError: { ...typography.caption, color: colors.dangerInk },
  retry: { minHeight: sizes.touchMin, justifyContent: "center", paddingHorizontal: spacing.space2 },
  retryText: { ...typography.label, color: colors.primary },
  pressed: { opacity: 0.85 },
});
