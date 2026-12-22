// S-11 레슨 회차 상세(학생, #179, SCH-09, ATT-05, HW-01, SCH-05 P1 A, design S-11). 탭바·하단 고정 버튼 없음(읽기만).
// 머리(배지 줄 1:1/그룹 · 보강 · 취소됨 → 날짜 → 시작~끝 · 분) → InfoRow 카드(트레이너 / 레슨 / [장소] / 내 출결)
// → [시작 전이고 취소되지 않은 회차: 채팅 안내 InfoNote] → 이 회차 숙제(→ S-14).
// 트레이너가 취소한 회차는 내 출결 줄·숙제 묶음 대신 안내 카드. 출결을 바꾸는 버튼·취소 버튼은 없다(ATT-05, P1 A).
// 다른 학생의 출결·참여자는 보이지 않는다. 내 참여 행이 없는 회차·없는 회차는 "볼 수 없는 레슨이에요".
// 열 때마다 다시 읽는다(#178의 시간 변경·취소가 바로 보이게).
import type { StudentSessionStatus } from "@vocals/shared";
import {
  formatSeoulDate,
  formatSeoulTime24,
  isStudentSessionEnded,
  studentSessionStatus,
} from "@vocals/shared";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useStudent } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { InfoRow } from "../components/InfoRow";
import { Card, SectionHeader, useSafeBottomPadding } from "../components/Layout";
import { InfoNote } from "../components/Notice";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import { StatusBadge, studentSessionBadge } from "../components/StatusBadge";
import type { StudentSessionDetail } from "../data/studentSchedule";
import { loadStudentSessionDetail } from "../data/studentSchedule";
import { fullTimeRange, minutesBetween, scheduleDate } from "../lib/format";
import { markUserRequest } from "../lib/loadingClock";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { useGoToTab } from "../navigation/StudentShell";
import { colors, radii, spacing, typography } from "../theme";
import { HomeworkRow } from "./HomeScreen";

export function StudentLessonScreen({ sessionId }: { sessionId: string }) {
  const student = useStudent();
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTab();
  const studentId = student?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !studentId) throw new Error("no client");
      const now = new Date();
      return { now, detail: await loadStudentSessionDetail(client, studentId, sessionId, now) };
    },
    `${Boolean(client)}:${studentId}:${sessionId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));

  return (
    <View style={styles.screen}>
      <AppBar title="레슨 회차" onBack={back} />
      {loader.state.status === "loading" ? (
        <View style={styles.fill}>{showSkeleton ? <DetailSkeleton /> : null}</View>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="레슨을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data.detail === null ? (
        <StateView
          icon="lock"
          title="볼 수 없는 레슨이에요"
          description="내가 듣는 레슨만 볼 수 있어요."
        >
          <Button label="뒤로 가기" variant="secondary" onPress={back} />
        </StateView>
      ) : (
        <Detail detail={loader.state.data.detail} now={loader.state.data.now} />
      )}
    </View>
  );
}

/** 내 출결 줄의 설명(배지 옆 caption). 끝나지 않은 none은 배지 대신 이 글만 */
function attendanceNote(status: StudentSessionStatus | null, ended: boolean): string | null {
  if (status === "unchecked") return "트레이너가 아직 출결을 기록하지 않았어요.";
  if (status === null && !ended) return "레슨이 끝나면 트레이너가 기록해요";
  return null;
}

function Detail({ detail, now }: { detail: StudentSessionDetail; now: Date }) {
  const router = useRouter();
  const safeBottom = useSafeBottomPadding(spacing.space8);
  const { session, place, homeworks } = detail;
  const canceled = session.status === "canceled";
  const makeup = session.kind === "makeup";
  const ended = isStudentSessionEnded(session, now);
  const started = new Date(session.starts_at).getTime() <= now.getTime();
  const status = studentSessionStatus({ session, attendee: session }, now);
  const badge = studentSessionBadge(status);
  const note = attendanceNote(status, ended);
  const lessonLine = [
    session.group ? "그룹" : "1:1",
    session.group ? session.group_name : null,
    makeup ? "보강 회차" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  // 취소 안내(P1 A): 시작 전이고 취소되지 않은 회차(내가 사전 취소한 회차 제외)에만
  const showCancelGuide = !started && !canceled && session.attendance !== "pre_canceled";

  return (
    <ScrollView style={styles.fill} contentContainerStyle={[styles.content, safeBottom]}>
      <View style={styles.header}>
        <View style={styles.badges}>
          <StatusBadge label={session.group ? "그룹" : "1:1"} tone="primary" />
          {makeup ? <StatusBadge label="보강" tone="primary" /> : null}
          {canceled ? <StatusBadge label="취소됨" tone="neutral" /> : null}
        </View>
        <Text accessibilityRole="header" style={[styles.title, canceled && styles.titleCanceled]}>
          {scheduleDate(session.starts_at, now)}
        </Text>
        <View style={styles.metaLine}>
          <Icon name="clock" size={18} color={colors.inkMuted} />
          <Text style={styles.metaText}>
            {`${fullTimeRange(session.starts_at, session.ends_at)} · ${minutesBetween(session.starts_at, session.ends_at)}분`}
          </Text>
        </View>
      </View>

      <Card style={styles.infoCard}>
        <InfoRow label="트레이너" value={session.trainer_name} divider={false} />
        <InfoRow label="레슨" value={lessonLine} divider />
        {place ? <InfoRow label="장소" value={place} divider /> : null}
        {canceled ? null : (
          <InfoRow label="내 출결" divider>
            <View style={styles.attendance}>
              {badge ? <StatusBadge label={badge.label} tone={badge.tone} /> : null}
              {note ? <Text style={styles.caption}>{note}</Text> : null}
            </View>
          </InfoRow>
        )}
      </Card>

      {canceled ? (
        <Card>
          <Text style={styles.cardTitle}>트레이너가 취소한 레슨이에요</Text>
          <Text style={styles.caption}>
            다른 날 레슨이 궁금하면 트레이너에게 채팅으로 물어보세요.
          </Text>
        </Card>
      ) : null}

      {showCancelGuide ? (
        <InfoNote
          icon="message-circle"
          text="레슨을 취소하려면 트레이너에게 채팅으로 말해 주세요."
        />
      ) : null}

      {canceled ? null : (
        <View style={styles.section}>
          <SectionHeader title="이 회차 숙제" count={homeworks.length} />
          {homeworks.length === 0 ? (
            <Card>
              <Text style={styles.bodyMuted}>이 회차에 받은 숙제가 없어요</Text>
            </Card>
          ) : (
            <Card style={styles.listCard}>
              {homeworks.map((h, i) => (
                <HomeworkRow
                  key={h.id}
                  homework={h}
                  now={now}
                  divider={i > 0}
                  meta={`${formatSeoulDate(h.due_at)} ${formatSeoulTime24(h.due_at)}까지`}
                  onPress={() => {
                    markUserRequest();
                    router.push(`/homework/${h.id}`);
                  }}
                />
              ))}
            </Card>
          )}
        </View>
      )}
    </ScrollView>
  );
}

function DetailSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <SkeletonBlock width={80} height={24} />
      <SkeletonBlock width="70%" height={30} />
      <SkeletonBlock width="50%" height={20} />
      <SkeletonBlock height={192} radius={radii.radiusLg} />
      <SkeletonBlock height={88} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.screenX, paddingTop: spacing.space6, gap: spacing.space6 },
  header: { gap: spacing.space2 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.space2 },
  title: { ...typography.title1, color: colors.ink },
  titleCanceled: { color: colors.inkMuted },
  metaLine: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  metaText: { ...typography.caption, color: colors.inkMuted },
  infoCard: { padding: 0, gap: 0 },
  attendance: { flex: 1, gap: spacing.space1, alignItems: "flex-start" },
  caption: { ...typography.caption, color: colors.inkMuted },
  cardTitle: { ...typography.bodyStrong, color: colors.ink },
  bodyMuted: { ...typography.body, color: colors.inkMuted },
  section: { gap: spacing.space3 },
  listCard: { paddingVertical: 0, gap: 0 },
});
