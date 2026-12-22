// T-11 일정(SCH-09, ATT-03, design T-11, 2026-12-08 결정 4): 제목 → 목록 / 주간 캘린더(목록만, 캘린더는 "준비 중")
// → 다가오는 레슨(가까운 순) → 지난 레슨(최근 순). 회차 줄을 누르면 T-12.
// 두 섹션 모두 날짜 머리 아래에 그날 회차를 카드 목록으로 묶는다.
import { formatSeoulDate, isSameSeoulDay } from "@vocals/shared";
import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../components/Button";
import { SegmentedControl } from "../../components/Chips";
import { Card, SectionHeader } from "../../components/Layout";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { TrainerSession } from "../../data/trainer";
import { loadMySessions, sessionNeedsCheck } from "../../data/trainer";
import { timeRange } from "../../lib/format";
import { markUserRequest } from "../../lib/loadingClock";
import { showPreparing } from "../../lib/preparing";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useTrainerData } from "../../navigation/TrainerShell";
import { radii, spacing, typography, colors } from "../../theme";
import {
  Badges,
  CANCELED_BADGE,
  MAKEUP_SESSION_BADGE,
  Chevron,
  KindIcon,
  ListRow,
  isEnded,
  sessionKindBadge,
  sessionWho,
  trainerStyles as ts,
} from "./common";

const VIEWS = [
  { key: "list", label: "목록" },
  { key: "calendar", label: "주간 캘린더" },
] as const;

export function ScheduleScreen() {
  const trainer = useTrainer();
  const { client } = useAuth();
  const { version } = useTrainerData();
  const insets = useSafeAreaInsets();
  const trainerId = trainer?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      return { now: new Date(), sessions: await loadMySessions(client, trainerId) };
    },
    `${Boolean(client)}:${trainerId}:${version}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const refreshControl = (
    <RefreshControl refreshing={loader.refreshing} onRefresh={loader.refresh} />
  );

  const header = (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.pageTitle}>
        일정
      </Text>
      <SegmentedControl
        options={VIEWS}
        selectedKey="list"
        onSelect={(key) => {
          if (key === "calendar") showPreparing("주간 캘린더");
        }}
      />
    </View>
  );
  const contentStyle = [
    ts.content,
    { paddingTop: insets.top + spacing.space6, paddingBottom: spacing.space8 },
  ];

  return (
    <ScrollView
      style={ts.screen}
      contentContainerStyle={contentStyle}
      refreshControl={loader.state.status === "loading" ? undefined : refreshControl}
    >
      {header}
      {loader.state.status === "loading" ? (
        showSkeleton ? (
          <ScheduleSkeleton />
        ) : null
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="일정을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요. 화면을 아래로 당겨도 새로고침돼요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data.sessions.length === 0 ? (
        <StateView
          icon="calendar"
          title="아직 레슨 일정이 없어요"
          description="학생의 고정 일정을 입력하면 회차가 여기에 보여요."
        />
      ) : (
        <SessionLists sessions={loader.state.data.sessions} now={loader.state.data.now} />
      )}
    </ScrollView>
  );
}

function SessionLists({ sessions, now }: { sessions: TrainerSession[]; now: Date }) {
  const upcoming = sessions.filter((s) => !isEnded(s, now));
  const past = sessions.filter((s) => isEnded(s, now)).reverse();
  return (
    <>
      <View style={ts.section}>
        <SectionHeader title="다가오는 레슨" count={upcoming.length} />
        {upcoming.length === 0 ? (
          <Card>
            <Text style={ts.bodyMuted}>다가오는 레슨이 없어요.</Text>
          </Card>
        ) : (
          <SessionCard sessions={upcoming} now={now} />
        )}
      </View>
      {past.length > 0 ? (
        <View style={ts.section}>
          <SectionHeader title="지난 레슨" />
          <SessionCard sessions={past} now={now} />
        </View>
      ) : null}
    </>
  );
}

/** 날짜 머리("11월 25일 (수)", 오늘은 "오늘 · 11월 23일 (월)") 아래에 그날 회차를 카드로 묶는다(design T-11) */
function SessionCard({ sessions, now }: { sessions: TrainerSession[]; now: Date }) {
  const days: { key: string; label: string; sessions: TrainerSession[] }[] = [];
  for (const s of sessions) {
    const label = formatSeoulDate(s.starts_at);
    const last = days[days.length - 1];
    if (last && last.key === label) last.sessions.push(s);
    else
      days.push({
        key: label,
        label: isSameSeoulDay(s.starts_at, now) ? `오늘 · ${label}` : label,
        sessions: [s],
      });
  }
  return (
    <View style={styles.days}>
      {days.map((day) => (
        <View key={day.key} style={styles.day}>
          <Text accessibilityRole="header" style={ts.dayLabel}>
            {day.label}
          </Text>
          <Card style={ts.listCard}>
            {day.sessions.map((s, i) => (
              <SessionRow key={s.id} session={s} now={now} divider={i > 0} />
            ))}
          </Card>
        </View>
      ))}
    </View>
  );
}

function SessionRow({
  session: s,
  now,
  divider,
}: {
  session: TrainerSession;
  now: Date;
  divider: boolean;
}) {
  const router = useRouter();
  const canceled = s.status === "canceled";
  return (
    <ListRow
      divider={divider}
      onPress={() => {
        markUserRequest();
        router.push(`/session/${s.id}`);
      }}
      leading={<KindIcon group={Boolean(s.group_class_id)} />}
      trailing={
        <View style={styles.trailing}>
          <Badges
            badges={[sessionKindBadge(s), s.kind === "makeup" ? MAKEUP_SESSION_BADGE : null]}
          />
          <Chevron />
        </View>
      }
    >
      <View style={ts.rowLine}>
        <Text style={canceled ? ts.rowTitleMuted : ts.rowTitle}>
          {timeRange(s.starts_at, s.ends_at)}
        </Text>
        <Badges
          badges={[
            canceled ? CANCELED_BADGE : null,
            !canceled && sessionNeedsCheck(s, now) ? { label: "미체크", tone: "warning" } : null,
          ]}
        />
      </View>
      <Text style={ts.meta}>{sessionWho(s)}</Text>
    </ListRow>
  );
}

function ScheduleSkeleton() {
  return (
    <Skeleton style={styles.skeleton}>
      <SkeletonBlock width="40%" height={26} />
      <SkeletonBlock height={88} radius={radii.radiusLg} />
      <SkeletonBlock height={88} radius={radii.radiusLg} />
      <SkeletonBlock height={88} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.space4 },
  pageTitle: { ...typography.title1, color: colors.ink },
  trailing: { flexDirection: "row", alignItems: "center", gap: spacing.space1 },
  days: { gap: spacing.space4 },
  day: { gap: spacing.space2 },
  skeleton: { gap: spacing.space3 },
});
