// T-11 일정 › 주간 캘린더(SCH-09, #181, design T-11 주간 캘린더·WeekNav·ThisWeekButton·WeekStrip·DayHeader).
// 같은 탭 화면에서 SegmentedControl "주간 캘린더"를 고른 보기. 주는 Asia/Seoul 월요일부터 일요일(팀장 결정 T1),
// 처음은 오늘(서울)이 든 주. 휴대폰 폭이라 시간 격자 대신 요일별 세로 목록(날짜 머리 + 그날 회차 카드, 시작 순).
// 라이브러리를 더하지 않는다(결정 T2). 가상 목록을 쓰지 않아 한 주 카드를 모두 그린다.
import {
  addCalendarDays,
  formatCalendarDate,
  formatSeoulDate,
  formatSeoulWeekTitle,
  seoulDate,
  seoulWeekDays,
  seoulWeekStart,
} from "@vocals/shared";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Card } from "../../components/Layout";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { TrainerSession } from "../../data/trainer";
import { loadMyWeekSessions, sessionNeedsCheck } from "../../data/trainer";
import { timeRange } from "../../lib/format";
import { markUserRequest } from "../../lib/loadingClock";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useTrainerData } from "../../navigation/TrainerShell";
import { colors, radii, spacing, typography, withWeight } from "../../theme";
import {
  Badges,
  CANCELED_BADGE,
  Chevron,
  KindIcon,
  ListRow,
  MAKEUP_SESSION_BADGE,
  sessionKindBadge,
  sessionWho,
  trainerStyles as ts,
} from "./common";

/** 오늘(서울)이 든 주의 월요일 */
const currentWeek = () => seoulWeekStart(new Date());

/**
 * 주간 캘린더 보기. header: 제목 "일정"과 보기 전환(목록과 같은 자리, 불러오기 실패·빈 주에도 보인다).
 * 보던 주는 이 보기가 그려져 있는 동안 남는다: T-12에서 뒤로 오면 같은 주, 다른 탭에 갔다 오면 이번 주(결정 T3).
 */
export function WeekCalendar({ header }: { header: ReactNode }) {
  const trainer = useTrainer();
  const { client } = useAuth();
  const { version } = useTrainerData();
  const insets = useSafeAreaInsets();
  const trainerId = trainer?.me.id ?? null;
  const [weekStart, setWeekStart] = useState(currentWeek);
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      return { now: new Date(), sessions: await loadMyWeekSessions(client, trainerId, weekStart) };
    },
    `${Boolean(client)}:${trainerId}:${version}:${weekStart}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const isThisWeek = weekStart === currentWeek();
  const moveTo = (week: string) => {
    markUserRequest();
    setWeekStart(week);
  };
  const state = loader.state;

  return (
    <View style={ts.fill}>
      <ScrollView
        style={ts.screen}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.space6,
            paddingBottom: isThisWeek ? spacing.space8 : THIS_WEEK_CLEARANCE,
          },
        ]}
        refreshControl={
          state.status === "loading" ? undefined : (
            <RefreshControl refreshing={loader.refreshing} onRefresh={loader.refresh} />
          )
        }
      >
        {header}
        <WeekNav
          weekStart={weekStart}
          onPrev={() => moveTo(addCalendarDays(weekStart, -7))}
          onNext={() => moveTo(addCalendarDays(weekStart, 7))}
        />
        {state.status === "error" ? null : (
          <WeekStrip
            weekStart={weekStart}
            sessions={state.status === "ready" ? state.data.sessions : []}
          />
        )}
        <View style={styles.body}>
          {state.status === "loading" ? (
            showSkeleton ? (
              <WeekSkeleton />
            ) : null
          ) : state.status === "error" ? (
            <StateView
              icon="alert-circle"
              tone="danger"
              title="일정을 불러오지 못했어요"
              description="인터넷 연결을 확인하고 다시 시도해 주세요. 화면을 아래로 당겨도 새로고침돼요."
            >
              <Button label="다시 시도" variant="secondary" onPress={loader.reload} />
            </StateView>
          ) : state.data.sessions.length === 0 ? (
            <EmptyWeek />
          ) : (
            <WeekDays weekStart={weekStart} sessions={state.data.sessions} now={state.data.now} />
          )}
        </View>
      </ScrollView>
      {isThisWeek ? null : <ThisWeekButton onPress={() => moveTo(currentWeek())} />}
    </View>
  );
}

/** WeekNav: [이전 주] 주 제목 [다음 주] */
function WeekNav({
  weekStart,
  onPrev,
  onNext,
}: {
  weekStart: string;
  onPrev: () => void;
  onNext: () => void;
}) {
  return (
    <View style={styles.weekNav}>
      <NavButton label="이전 주" icon="chevron-left" onPress={onPrev} />
      <Text accessibilityRole="header" style={styles.weekTitle}>
        {formatSeoulWeekTitle(weekStart)}
      </Text>
      <NavButton label="다음 주" icon="chevron-right" onPress={onNext} />
    </View>
  );
}

function NavButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: "chevron-left" | "chevron-right";
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.navButton, pressed && ts.pressed]}
    >
      <Icon name={icon} color={colors.ink} />
    </Pressable>
  );
}

/** WeekStrip: 주 한눈에 보기(장식, 스크린 리더에서 숨김). 날짜는 숫자만이라 날짜 머리로 읽히지 않는다 */
function WeekStrip({ weekStart, sessions }: { weekStart: string; sessions: TrainerSession[] }) {
  const today = seoulDate(new Date());
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.strip}
    >
      {seoulWeekDays(weekStart).map((day, i) => {
        const dots = Math.min(
          3,
          sessions.filter((s) => s.status !== "canceled" && seoulDate(s.starts_at) === day).length,
        );
        const isToday = day === today;
        return (
          <View key={day} style={styles.stripDay}>
            <Text style={styles.stripWeekday}>{WEEKDAY_LABELS[i]}</Text>
            <View style={[styles.stripDate, isToday && styles.stripDateToday]}>
              <Text style={[styles.stripDateText, isToday && styles.stripDateTextToday]}>
                {Number(day.slice(8))}
              </Text>
            </View>
            <View style={styles.dots}>
              {Array.from({ length: dots }, (_, n) => (
                <View key={n} style={styles.dot} />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const WEEKDAY_LABELS = ["월", "화", "수", "목", "금", "토", "일"] as const;

/** 날짜 7개를 월요일부터: DayHeader + 그날 회차 카드(시작 순). 회차 없는 날은 "레슨 없음" */
function WeekDays({
  weekStart,
  sessions,
  now,
}: {
  weekStart: string;
  sessions: TrainerSession[];
  now: Date;
}) {
  const today = seoulDate(now);
  return (
    <View style={styles.days}>
      {seoulWeekDays(weekStart).map((day) => {
        const daySessions = sessions
          .filter((s) => seoulDate(s.starts_at) === day)
          .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
        const isToday = day === today;
        const label = formatCalendarDate(day);
        return (
          <View key={day} style={styles.day}>
            <View style={styles.dayHeader}>
              <Text
                accessibilityRole="header"
                style={[ts.dayLabel, isToday && styles.dayLabelToday]}
              >
                {isToday ? `오늘 · ${label}` : label}
              </Text>
              {daySessions.length === 0 ? <Text style={styles.noLesson}>레슨 없음</Text> : null}
            </View>
            {daySessions.length > 0 ? (
              <Card style={ts.listCard}>
                {daySessions.map((s, i) => (
                  <ScheduleSessionRow key={s.id} session={s} now={now} divider={i > 0} calendar />
                ))}
              </Card>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * T-11 회차 줄(#71 목록 줄과 같은 컴포넌트): 아이콘 원 + 시간 + [취소됨/미체크] + 메타 + 오른쪽 종류 배지·[보강].
 * calendar: 주간 캘린더 카드(#181) — 화살표 없이, 읽는 이름에 날짜를 넣는다
 * ("11월 25일 (수) 오후 2:00 – 2:50, 민트초코, 1:1, 보강, 취소됨").
 */
export function ScheduleSessionRow({
  session: s,
  now,
  divider,
  calendar = false,
}: {
  session: TrainerSession;
  now: Date;
  divider: boolean;
  calendar?: boolean;
}) {
  const router = useRouter();
  const canceled = s.status === "canceled";
  const kind = sessionKindBadge(s);
  const makeup = s.kind === "makeup" ? MAKEUP_SESSION_BADGE : null;
  const state = canceled
    ? CANCELED_BADGE
    : sessionNeedsCheck(s, now)
      ? ({ label: "미체크", tone: "warning" } as const)
      : null;
  const time = timeRange(s.starts_at, s.ends_at);
  const label = calendar
    ? [
        `${formatSeoulDate(s.starts_at)} ${time}`,
        sessionWho(s),
        kind.label,
        makeup?.label,
        state?.label,
      ]
        .filter(Boolean)
        .join(", ")
    : undefined;
  return (
    <ListRow
      divider={divider}
      accessibilityLabel={label}
      onPress={() => {
        markUserRequest();
        router.push(`/session/${s.id}`);
      }}
      leading={<KindIcon group={Boolean(s.group_class_id)} />}
      trailing={
        <View style={styles.trailing}>
          <Badges badges={[kind, makeup]} />
          {calendar ? null : <Chevron />}
        </View>
      }
    >
      <View style={ts.rowLine}>
        <Text style={canceled ? ts.rowTitleMuted : ts.rowTitle}>{time}</Text>
        <Badges badges={[state]} />
      </View>
      <Text style={ts.meta}>{sessionWho(s)}</Text>
    </ListRow>
  );
}

/** 빈 주: calendar 원 48 + "이 주에는 레슨이 없어요"(버튼 없음) */
function EmptyWeek() {
  return (
    <View accessibilityLiveRegion="polite" style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name="calendar" color={colors.inkMuted} />
      </View>
      <Text style={styles.emptyText}>이 주에는 레슨이 없어요</Text>
    </View>
  );
}

/** ThisWeekButton: 이번 주가 아닌 주를 볼 때만, 화면 아래 16 위 가운데 떠 있는 알약 */
function ThisWeekButton({ onPress }: { onPress: () => void }) {
  return (
    <View pointerEvents="box-none" style={styles.floating}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="이번 주"
        onPress={onPress}
        style={({ pressed }) => [styles.pill, pressed && ts.pressed]}
      >
        <Icon name="calendar" size={18} color={colors.ink} />
        <Text style={styles.pillLabel}>이번 주</Text>
      </Pressable>
    </View>
  );
}

/** 로딩: 날짜 머리 + 카드 스켈레톤 3묶음 */
function WeekSkeleton() {
  return (
    <Skeleton style={styles.days}>
      {[0, 1, 2].map((n) => (
        <View key={n} style={styles.day}>
          <SkeletonBlock width="36%" height={20} />
          <SkeletonBlock height={64} radius={radii.radiusLg} />
        </View>
      ))}
    </Skeleton>
  );
}

/** [이번 주]에 내용이 가리지 않게 둘 아래 여백 */
const THIS_WEEK_CLEARANCE = 96;

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.screenX },
  weekNav: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space1,
    marginTop: spacing.space3,
    marginHorizontal: -spacing.space2,
  },
  navButton: {
    width: 48,
    height: 48,
    borderRadius: radii.radiusFull,
    alignItems: "center",
    justifyContent: "center",
  },
  weekTitle: { ...typography.title2, color: colors.ink, flex: 1, textAlign: "center" },
  strip: {
    flexDirection: "row",
    marginTop: spacing.space2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    paddingVertical: spacing.space2,
    paddingHorizontal: spacing.space1,
  },
  stripDay: { flex: 1, alignItems: "center", gap: spacing.space1 },
  stripWeekday: { ...typography.micro, color: colors.inkMuted },
  stripDate: {
    width: 32,
    height: 32,
    borderRadius: radii.radiusFull,
    alignItems: "center",
    justifyContent: "center",
  },
  stripDateToday: { backgroundColor: colors.primary },
  stripDateText: { ...typography.bodyStrong, color: colors.ink },
  stripDateTextToday: { color: colors.onPrimary },
  dots: { flexDirection: "row", gap: 3, height: 4 },
  dot: { width: 4, height: 4, borderRadius: radii.radiusFull, backgroundColor: colors.primary },
  body: { marginTop: spacing.space4 },
  days: { gap: spacing.space4 },
  day: { gap: spacing.space2 },
  dayHeader: { flexDirection: "row", alignItems: "center", gap: spacing.space2, minHeight: 24 },
  dayLabelToday: { color: colors.primaryPressed },
  noLesson: { ...typography.caption, color: colors.inkMuted, marginLeft: "auto" },
  trailing: { flexDirection: "row", alignItems: "center", gap: spacing.space1 },
  empty: { alignItems: "center", gap: spacing.space3, paddingTop: spacing.space8 },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: { ...typography.bodyStrong, color: colors.ink, textAlign: "center" },
  floating: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: spacing.space4,
    alignItems: "center",
  },
  pill: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space2,
    paddingHorizontal: spacing.screenX,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.lineControl,
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 4,
  },
  pillLabel: { ...withWeight(typography.label, "700"), color: colors.ink },
});
