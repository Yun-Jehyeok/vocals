// T-06 트레이너 홈(SCH-09, ATT-03, PAY-05, PAY-10, HW-11, design T-06):
// 인사말·오늘 날짜 → 오늘의 레슨(→ T-12) → 출결 체크가 필요한 회차 → 일정 입력이 필요한 학생 → 새 숙제 제출 → 환불 요청.
// 섹션 제목 옆에 건수. 오늘의 레슨은 항상 보이고, 나머지는 항목이 없으면 숨긴다. 모두 없으면 '확인할 일이 모두 끝났어요'.
// [출결 체크]는 그 회차의 T-13을 연다(#73). [일정 입력]은 1:1 정기권·수강권 없는 파일럿 학생이면 T-09를 연다(#82),
// 새 제출 줄은 그 제출의 T-18을 연다(#83). 그룹·일회권의 [일정 입력]·환불 요청 줄(T-20)은 "준비 중" 안내만(#71).
import { formatSeoulDate } from "@vocals/shared";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../components/Button";
import { Card, SectionError, SectionHeader } from "../../components/Layout";
import { Avatar } from "../../components/Media";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import { opensScheduleInput, scheduleInputPath } from "../../data/fixedSchedule";
import type { TrainerHomeData, TrainerSession, WaitingStudent } from "../../data/trainer";
import { loadTrainerHome } from "../../data/trainer";
import type { Section } from "../../data/student";
import { initials, relativeTime, sessionWhen, ticketName, timeRange } from "../../lib/format";
import { markUserRequest } from "../../lib/loadingClock";
import { showPreparing } from "../../lib/preparing";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { useAskPushPermission } from "../../push/usePush";
import { colors, radii, spacing, typography } from "../../theme";
import {
  Badges,
  CANCELED_BADGE,
  KindIcon,
  ListRow,
  sessionKindBadge,
  sessionWho,
  trainerStyles as ts,
} from "./common";
import { submissionFeedbackPath } from "./SubmissionFeedbackScreen";

export function TrainerHomeScreen() {
  const trainer = useTrainer();
  const { client } = useAuth();
  const { version } = useTrainerData();
  const insets = useSafeAreaInsets();
  const trainerId = trainer?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      const now = new Date();
      return { now, home: await loadTrainerHome(client, trainerId, now) };
    },
    `${Boolean(client)}:${trainerId}:${version}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  // 홈이 처음 그려진 뒤(로딩이 끝난 뒤) 알림 권한을 한 번 묻는다(#85 NOTI-01, design.md “알림 권한 창”)
  useAskPushPermission(loader.state.status !== "loading");
  if (!trainer) return null;

  const contentStyle = [
    ts.content,
    { paddingTop: insets.top + spacing.space6, paddingBottom: spacing.space8 },
  ];
  const refreshControl = (
    <RefreshControl refreshing={loader.refreshing} onRefresh={loader.refresh} />
  );
  const greeting = <Greeting name={trainer.name} />;

  if (loader.state.status === "loading") {
    return (
      <ScrollView style={ts.screen} contentContainerStyle={contentStyle}>
        {showSkeleton ? <HomeSkeleton /> : null}
      </ScrollView>
    );
  }
  if (loader.state.status === "error") {
    return (
      <ScrollView
        style={ts.screen}
        contentContainerStyle={contentStyle}
        refreshControl={refreshControl}
      >
        {greeting}
        <StateView
          icon="alert-circle"
          tone="danger"
          title="홈을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요. 화면을 아래로 당겨도 새로고침돼요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      </ScrollView>
    );
  }
  const { now, home } = loader.state.data;
  return (
    <ScrollView
      style={ts.screen}
      contentContainerStyle={contentStyle}
      refreshControl={refreshControl}
    >
      <Greeting name={trainer.name} now={now} todayCount={home.today.length} />
      <HomeContent home={home} now={now} onRetry={loader.reload} />
    </ScrollView>
  );
}

function Greeting({ name, now, todayCount }: { name: string; now?: Date; todayCount?: number }) {
  return (
    <View style={styles.greeting}>
      <Text accessibilityRole="header" style={styles.display}>
        {`안녕하세요, ${name} 트레이너님`}
      </Text>
      {now ? (
        <Text style={styles.lead}>
          {todayCount
            ? `${formatSeoulDate(now)} · 오늘 레슨 ${todayCount}개`
            : formatSeoulDate(now)}
        </Text>
      ) : null}
    </View>
  );
}

function count<T>(section: Section<T[]>): number {
  return section.ok ? section.data.length : 0;
}

function HomeContent({
  home,
  now,
  onRetry,
}: {
  home: TrainerHomeData;
  now: Date;
  onRetry: () => void;
}) {
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const openScheduleInput = (w: WaitingStudent) => {
    if (w.kind === "ticket" && !opensScheduleInput(w.ticket)) {
      showPreparing("일정 입력");
      return;
    }
    markUserRequest();
    router.push(
      w.kind === "ticket"
        ? scheduleInputPath("ticket", w.ticket_id)
        : scheduleInputPath("enrollment", w.enrollment_id),
    );
  };
  const openSession = (s: TrainerSession) => {
    markUserRequest();
    router.push(`/session/${s.id}`);
  };
  const allOk = home.waiting.ok && home.submissions.ok && home.refunds.ok;
  const allDone =
    allOk &&
    home.attendance.length === 0 &&
    count(home.waiting) === 0 &&
    count(home.submissions) === 0 &&
    count(home.refunds) === 0;

  return (
    <>
      <View style={ts.section}>
        <SectionHeader
          title="오늘의 레슨"
          count={home.today.length > 0 ? home.today.length : undefined}
          action={{ label: "일정 보기", onPress: () => goToTab("schedule") }}
        />
        {home.today.length === 0 ? (
          <Card>
            <Text style={ts.bodyMuted}>오늘은 레슨이 없어요.</Text>
          </Card>
        ) : (
          <Card style={ts.listCard}>
            {home.today.map((s, i) => (
              <ListRow
                key={s.id}
                divider={i > 0}
                onPress={() => openSession(s)}
                leading={<KindIcon group={Boolean(s.group_class_id)} />}
                trailing={
                  <Badges
                    badges={[s.status === "canceled" ? CANCELED_BADGE : null, sessionKindBadge(s)]}
                  />
                }
              >
                <Text style={s.status === "canceled" ? ts.rowTitleMuted : ts.rowTitle}>
                  {timeRange(s.starts_at, s.ends_at)}
                </Text>
                <Text style={ts.meta}>{sessionWho(s)}</Text>
              </ListRow>
            ))}
          </Card>
        )}
      </View>

      {allDone ? (
        <View style={ts.section}>
          <SectionHeader title="할 일" />
          <Card>
            <Text style={styles.cardTitle}>확인할 일이 모두 끝났어요</Text>
            <Text style={ts.bodyMuted}>
              출결 체크, 일정 입력, 새 숙제 제출, 환불 요청이 생기면 여기에 보여요.
            </Text>
          </Card>
        </View>
      ) : null}

      {home.attendance.length > 0 ? (
        <View style={ts.section}>
          <SectionHeader title="출결 체크가 필요한 회차" count={home.attendance.length} />
          <Card style={ts.listCard}>
            {home.attendance.map((s, i) => (
              <ListRow key={s.id} divider={i > 0}>
                <View style={ts.rowLine}>
                  <Text style={ts.rowTitle}>{sessionWhen(s.starts_at, now)}</Text>
                  <Badges badges={[{ label: "미체크", tone: "warning" }]} />
                </View>
                <Text style={ts.meta}>
                  {s.group_class_id ? sessionWho(s) : `${sessionWho(s)} · 1:1`}
                </Text>
                <View style={styles.rowButton}>
                  <Button
                    label="출결 체크"
                    variant="secondary"
                    size="md"
                    onPress={() => {
                      markUserRequest();
                      router.push(`/session/${s.id}/attendance`);
                    }}
                  />
                </View>
              </ListRow>
            ))}
          </Card>
        </View>
      ) : null}

      <OptionalSection
        title="일정 입력이 필요한 학생"
        section={home.waiting}
        onRetry={onRetry}
        render={(rows) =>
          rows.map((w, i) => (
            <ListRow
              key={w.kind === "ticket" ? w.ticket_id : w.enrollment_id}
              divider={i > 0}
              leading={<Avatar imageUrl={null} text={initials(w.nickname, "start")} size={40} />}
            >
              <View style={ts.rowLine}>
                <Text style={ts.rowTitle}>{w.nickname}</Text>
                <Badges badges={[{ label: "일정 대기", tone: "warning" }]} />
              </View>
              <Text style={ts.meta}>
                {w.kind === "ticket" ? ticketName(w.ticket) : "수강권 발급 전"}
              </Text>
              <View style={styles.rowButton}>
                <Button
                  label="일정 입력"
                  variant="secondary"
                  size="md"
                  onPress={() => openScheduleInput(w)}
                />
              </View>
            </ListRow>
          ))
        }
      />

      <OptionalSection
        title="새 숙제 제출"
        section={home.submissions}
        onRetry={onRetry}
        render={(rows) =>
          rows.map((sub, i) => (
            <ListRow
              key={sub.id}
              divider={i > 0}
              onPress={() => router.push(submissionFeedbackPath(sub.id))}
              leading={<Avatar imageUrl={null} text={initials(sub.nickname, "start")} size={40} />}
            >
              <Text numberOfLines={2} style={ts.rowTitle}>
                {sub.homework_title}
              </Text>
              <Text
                style={ts.meta}
              >{`${sub.nickname} · ${relativeTime(sub.submitted_at, now)}`}</Text>
            </ListRow>
          ))
        }
      />

      <OptionalSection
        title="환불 요청"
        section={home.refunds}
        onRetry={onRetry}
        render={(rows) =>
          rows.map((r, i) => (
            <ListRow
              key={r.id}
              divider={i > 0}
              onPress={() => showPreparing("환불 요청 화면")}
              trailing={<Badges badges={[{ label: "요청됨", tone: "warning" }]} />}
            >
              <Text style={ts.rowTitle}>{`${r.nickname} · ${ticketName(r.ticket)}`}</Text>
              <Text style={ts.meta}>{`${formatSeoulDate(r.created_at)} 요청`}</Text>
            </ListRow>
          ))
        }
      />
    </>
  );
}

/** 항목이 없으면 숨기는 섹션. 이 섹션만 실패하면 그 자리에 한 줄 오류(design 5장) */
function OptionalSection<T>({
  title,
  section,
  onRetry,
  render,
}: {
  title: string;
  section: Section<T[]>;
  onRetry: () => void;
  render: (rows: T[]) => ReactNode;
}) {
  if (section.ok && section.data.length === 0) return null;
  return (
    <View style={ts.section}>
      <SectionHeader title={title} count={section.ok ? section.data.length : undefined} />
      {section.ok ? (
        <Card style={ts.listCard}>{render(section.data)}</Card>
      ) : (
        <SectionError onRetry={onRetry} />
      )}
    </View>
  );
}

function HomeSkeleton() {
  return (
    <Skeleton style={styles.skeleton}>
      <SkeletonBlock width="70%" height={34} />
      <SkeletonBlock width="40%" height={24} />
      <View style={ts.section}>
        <Text style={ts.title2}>오늘의 레슨</Text>
        <SkeletonBlock height={72} radius={radii.radiusLg} />
        <SkeletonBlock height={72} radius={radii.radiusLg} />
      </View>
      <SkeletonBlock height={120} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  greeting: { gap: spacing.space2 },
  display: { ...typography.display, color: colors.ink },
  lead: { ...typography.body, color: colors.inkMuted },
  cardTitle: { ...typography.bodyStrong, color: colors.ink },
  rowButton: { marginTop: spacing.space2 },
  skeleton: { gap: spacing.space8 },
});
