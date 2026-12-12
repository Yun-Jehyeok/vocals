// T-17 숙제 제출 현황(HW-07, HW-11, HW-12, design T-17). 탭바 없음.
// 숙제 제목(설명 첫 줄) → 메타(반 이름 또는 닉네임 · 레슨 날짜, 마감) → "n명 중 m명 제출" → 제출됨(제출 수·마지막 제출·피드백 여부)
// → 미제출(마감 배지, #63 규칙) → 설명 전문. 대상이 아닌 학생은 보이지 않는다.
// '제출됨' 학생 줄은 그 학생이 이 숙제에 낸 마지막 제출의 T-18(#83, 결정 2026-12-11 (5)). '미제출' 줄은 누르지 않는다.
// 내가 낸 숙제가 아니면 "볼 수 없음".
import { formatSeoulDate, formatSeoulTime12 } from "@vocals/shared";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Card, SectionHeader, useSafeBottomPadding } from "../../components/Layout";
import { Avatar } from "../../components/Media";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import { homeworkBadges, StatusBadge } from "../../components/StatusBadge";
import type { HomeworkStatusData, TargetStatus } from "../../data/trainer";
import { loadHomeworkStatus } from "../../data/trainer";
import { dayLabel, dueLabel, initials } from "../../lib/format";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { colors, radii, spacing } from "../../theme";
import { Badges, Chevron, ListRow, trainerStyles as ts } from "./common";
import { submissionFeedbackPath } from "./SubmissionFeedbackScreen";

export function HomeworkStatusScreen({ homeworkId }: { homeworkId: string }) {
  const trainer = useTrainer();
  const { client } = useAuth();
  const { version } = useTrainerData();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const trainerId = trainer?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      const now = new Date();
      return { now, status: await loadHomeworkStatus(client, trainerId, homeworkId, now) };
    },
    `${Boolean(client)}:${trainerId}:${homeworkId}:${version}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));

  return (
    <View style={ts.detailScreen}>
      <AppBar title="제출 현황" onBack={back} />
      {loader.state.status === "loading" ? (
        <View style={ts.fill}>{showSkeleton ? <StatusSkeleton /> : null}</View>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="제출 현황을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data.status === null ? (
        <StateView
          icon="lock"
          title="이 숙제를 볼 수 없어요"
          description="숙제를 낸 트레이너만 볼 수 있어요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      ) : (
        <Status status={loader.state.data.status} now={loader.state.data.now} />
      )}
    </View>
  );
}

function Status({ status, now }: { status: HomeworkStatusData; now: Date }) {
  const total = status.submitted.length + status.pending.length;
  const lesson = status.session_starts_at
    ? `${formatSeoulDate(status.session_starts_at)} 레슨`
    : null;
  // 하단 바 없음: 아래쪽 안전 영역을 더한다(#105)
  const safeBottom = useSafeBottomPadding(spacing.space8);
  return (
    <ScrollView style={ts.fill} contentContainerStyle={[ts.detailContent, safeBottom]}>
      <View style={styles.headerBlock}>
        <Text accessibilityRole="header" style={ts.title1}>
          {status.title}
        </Text>
        <View style={ts.metaLine}>
          <Icon name="calendar" size={18} color={colors.inkMuted} />
          <Text style={ts.metaLineText}>{[status.who, lesson].filter(Boolean).join(" · ")}</Text>
        </View>
        <View style={ts.metaLine}>
          <Icon name="clock" size={18} color={colors.inkMuted} />
          <Text style={ts.metaLineText}>{dueLabel(status.due_at, now)}</Text>
        </View>
        <StatusBadge label={`${total}명 중 ${status.submitted.length}명 제출`} tone="primary" />
      </View>

      <View style={ts.section}>
        <SectionHeader title="제출됨" count={status.submitted.length} />
        {status.submitted.length === 0 ? (
          <Card>
            <Text style={ts.bodyMuted}>아직 제출한 학생이 없어요.</Text>
          </Card>
        ) : (
          <Card style={ts.listCard}>
            {status.submitted.map((t, i) => (
              <StudentRow key={t.student_id} target={t} now={now} divider={i > 0} />
            ))}
          </Card>
        )}
      </View>

      {status.pending.length > 0 ? (
        <View style={ts.section}>
          <SectionHeader title="미제출" count={status.pending.length} />
          <Card style={ts.listCard}>
            {status.pending.map((t, i) => (
              <StudentRow key={t.student_id} target={t} now={now} divider={i > 0} />
            ))}
          </Card>
        </View>
      ) : null}

      <View style={ts.section}>
        <SectionHeader title="설명" />
        <Card>
          <Text style={ts.body}>{status.description.trim()}</Text>
        </Card>
      </View>
    </ScrollView>
  );
}

function StudentRow({
  target,
  now,
  divider,
}: {
  target: TargetStatus;
  now: Date;
  divider: boolean;
}) {
  const router = useRouter();
  const last = target.last_submitted_at;
  const lastId = target.state.submitted ? target.last_submission_id : null;
  return (
    <ListRow
      divider={divider}
      onPress={lastId ? () => router.push(submissionFeedbackPath(lastId)) : undefined}
      leading={<Avatar imageUrl={null} text={initials(target.nickname, "start")} size={40} />}
      trailing={lastId ? <Chevron /> : undefined}
    >
      <View style={ts.rowLine}>
        <Text style={ts.rowTitle}>{target.nickname}</Text>
        <Badges badges={homeworkBadges(target.state)} />
      </View>
      {target.state.submitted && last ? (
        <Text style={ts.meta}>
          {[
            `제출 ${target.submission_count}번`,
            `마지막 ${dayLabel(last, now)} ${formatSeoulTime12(last)}`,
            target.has_feedback ? "피드백 있음" : "피드백 없음",
          ].join(" · ")}
        </Text>
      ) : null}
    </ListRow>
  );
}

function StatusSkeleton() {
  return (
    <Skeleton style={ts.detailContent}>
      <SkeletonBlock width="80%" height={30} />
      <SkeletonBlock width="60%" height={20} />
      <SkeletonBlock width={120} height={24} />
      <SkeletonBlock height={140} radius={radii.radiusLg} />
      <SkeletonBlock height={88} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  headerBlock: { gap: spacing.space2 },
});
