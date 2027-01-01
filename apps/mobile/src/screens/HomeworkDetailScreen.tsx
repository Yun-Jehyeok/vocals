// S-14 숙제 상세(HW-02, HW-07, HW-11, HW-12, design S-14): 상태 배지 → 제목·트레이너·레슨 회차·마감일
// → 예시 영상(있을 때, 보관함에서 숨긴 영상 포함) → 설명 → 내 제출 기록 → 하단 고정 [제출하기].
// #76: ready 예시 영상을 누르면 그 자리에서 VideoPlayer로 재생(video-playback), ready가 아니면 "영상 준비 중".
// [제출하기] → S-15, 제출 기록 줄 → S-16. S-15에서 제출하고 돌아오면 다시 읽는다.
// 내가 대상이 아닌 숙제는 RLS로 0행이라 권한 없음(lock) 상태다(HW-12).
import { formatSeoulDate, formatSeoulTime12, formatSeoulTime24 } from "@vocals/shared";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useStudent } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { VideoCard } from "../components/Media";
import { VideoPlayer } from "../components/Video";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import { StatusBadge, homeworkBadges } from "../components/StatusBadge";
import type { HomeworkDetailData } from "../data/student";
import { loadHomeworkDetail } from "../data/student";
import { duration } from "../lib/format";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { exampleVideoWidth } from "../lib/videoWidth";
import { useColumnWidth } from "../lib/webColumn";
import { useGoToTab } from "../navigation/StudentShell";
import { colors, radii, shadows, sizes, spacing, typography } from "../theme";

export function HomeworkDetailScreen({ homeworkId }: { homeworkId: string }) {
  const { client } = useAuth();
  const student = useStudent();
  const router = useRouter();
  const goToTab = useGoToTab();
  const studentId = student?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !studentId) throw new Error("no client");
      return loadHomeworkDetail(client, studentId, homeworkId, new Date());
    },
    `${Boolean(client)}:${studentId}:${homeworkId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("lessons"));
  const submit = () => router.push(`/submit/${homeworkId}`);
  // S-15·S-16에서 돌아오면 다시 읽는다(제출 뒤 새 기록, design 4장 S-14 "#76 제출 뒤")
  const refresh = loader.refresh;
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) void refresh();
      focused.current = true;
    }, [refresh]),
  );

  return (
    <View style={styles.screen}>
      <AppBar title="숙제" onBack={back} />
      {loader.state.status === "loading" ? (
        <>
          <View style={styles.fill}>{showSkeleton ? <DetailSkeleton /> : null}</View>
          {/* 로딩 중에도 하단 고정 버튼은 자리를 지키고 누를 수 없다(design 5장) */}
          <BottomBar disabled onSubmit={submit} />
        </>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="숙제를 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data === null ? (
        <StateView
          icon="lock"
          title="이 숙제를 볼 수 없어요"
          description="숙제를 받은 학생과 그 트레이너만 볼 수 있어요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      ) : (
        <>
          <Detail
            homework={loader.state.data}
            onOpenSubmission={(id) => router.push(`/submission/${id}`)}
          />
          <BottomBar onSubmit={submit} />
        </>
      )}
    </View>
  );
}

function Detail({
  homework,
  onOpenSubmission,
}: {
  homework: HomeworkDetailData;
  onOpenSubmission: (submissionId: string) => void;
}) {
  const badges = homeworkBadges(homework.state);
  // 그 자리에서 재생 중인 예시 영상(homework_videos.id). 다른 카드를 누르면 앞 영상은 썸네일로 돌아간다
  const [playing, setPlaying] = useState<string | null>(null);
  const many = homework.examples.length > 1;
  // #160: 1개는 화면 안 너비 꽉 채움, 2개 이상은 min(300, 화면 안 너비). 고정 350은 좁은 화면에서 오른쪽이 잘렸다
  // #194 HW-09: 웹에서 "화면 너비"는 창 폭이 아니라 한 단 폭 min(창 폭, web-max-width)
  const screenWidth = useColumnWidth();
  const cardWidth = exampleVideoWidth(screenWidth, spacing.screenX, homework.examples.length);
  const sessionLabel = homework.session_starts_at
    ? `${formatSeoulDate(homework.session_starts_at)} 레슨`
    : null;
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.content}>
      <View style={styles.headerBlock}>
        <View style={styles.badges}>
          {badges.map((b) => (
            <StatusBadge key={b.label} label={b.label} tone={b.tone} />
          ))}
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {homework.title}
        </Text>
        <Text style={styles.meta}>
          {[homework.trainer_name, sessionLabel].filter(Boolean).join(" · ")}
        </Text>
        <View style={styles.dueLine}>
          <Icon name="clock" size={16} color={colors.inkMuted} />
          <Text style={styles.meta}>
            {`${formatSeoulDate(homework.due_at)} ${formatSeoulTime24(homework.due_at)}까지`}
          </Text>
        </View>
      </View>

      {homework.examples.length > 0 ? (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            {many ? `예시 영상 ${homework.examples.length}개` : "예시 영상"}
          </Text>
          <ScrollView
            horizontal={many}
            scrollEnabled={many}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.examples}
          >
            {homework.examples.map((video, i) =>
              playing === video.id && video.video_id ? (
                <VideoPlayer
                  key={video.id}
                  videoId={video.video_id}
                  style={[styles.inlinePlayer, { width: cardWidth }]}
                />
              ) : (
                <VideoCard
                  key={video.id}
                  label={`예시 영상 ${i + 1}`}
                  seconds={video.duration_sec}
                  width={cardWidth}
                  preparing={!video.ready || !video.video_id}
                  onPress={() => setPlaying(video.id)}
                />
              ),
            )}
          </ScrollView>
        </View>
      ) : null}

      {homework.body ? (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            설명
          </Text>
          <Text style={styles.body}>{homework.body}</Text>
        </View>
      ) : null}

      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          내 제출 기록
        </Text>
        {homework.submissions.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>아직 제출한 영상이 없어요</Text>
            <Text style={styles.meta}>연습 영상을 찍거나 갤러리에서 골라 올려 주세요.</Text>
          </View>
        ) : (
          <>
            <View style={styles.submissionList}>
              {homework.submissions.map((s, i) => (
                <Pressable
                  key={s.id}
                  accessibilityRole="button"
                  onPress={() => onOpenSubmission(s.id)}
                  style={({ pressed }) => [
                    styles.submissionRow,
                    i > 0 && styles.divider,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.thumb}>
                    <Text style={styles.thumbText}>{duration(s.duration_sec)}</Text>
                  </View>
                  <View style={styles.fill}>
                    <Text style={styles.rowTitle}>{`${s.ordinal}번째 제출`}</Text>
                    <Text style={styles.meta}>
                      {[
                        `${formatSeoulDate(s.submitted_at)} ${formatSeoulTime12(s.submitted_at)}`,
                        s.duration_sec !== null ? `영상 ${duration(s.duration_sec)}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                    {s.has_question ? <Text style={styles.question}>질문 있음</Text> : null}
                  </View>
                  <StatusBadge
                    label={s.feedback_count > 0 ? `피드백 ${s.feedback_count}개` : "피드백 없음"}
                    tone={s.feedback_count > 0 ? "primary" : "neutral"}
                  />
                </Pressable>
              ))}
            </View>
            <Text style={styles.meta}>여러 번 제출할 수 있어요. 제출할 때마다 기록이 남아요.</Text>
          </>
        )}
      </View>
    </ScrollView>
  );
}

function BottomBar({ onSubmit, disabled = false }: { onSubmit: () => void; disabled?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bottomBar, { paddingBottom: insets.bottom + spacing.space3 }]}>
      <Button label="제출하기" disabled={disabled} onPress={onSubmit} />
    </View>
  );
}

function DetailSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <SkeletonBlock width={120} height={24} />
      <SkeletonBlock width="80%" height={30} />
      <SkeletonBlock width="50%" height={18} />
      <Text style={styles.sectionTitle}>예시 영상</Text>
      <SkeletonBlock height={196} radius={radii.radiusMd} />
      <Text style={styles.sectionTitle}>설명</Text>
      <SkeletonBlock height={72} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  fill: { flex: 1 },
  pressed: { opacity: 0.85 },
  content: { padding: spacing.screenX, gap: spacing.space8, paddingBottom: spacing.space8 },
  headerBlock: { gap: spacing.space2 },
  badges: { flexDirection: "row", gap: spacing.space2 },
  title: { ...typography.title1, color: colors.ink },
  meta: { ...typography.caption, color: colors.inkMuted },
  dueLine: { flexDirection: "row", alignItems: "center", gap: spacing.space1 },
  section: { gap: spacing.space3 },
  sectionTitle: { ...typography.title2, color: colors.ink },
  examples: { gap: spacing.space3 },
  inlinePlayer: { borderRadius: radii.radiusMd },
  body: { ...typography.body, color: colors.ink },
  emptyBox: {
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.radiusLg,
    padding: spacing.space4,
    gap: spacing.space1,
  },
  emptyTitle: { ...typography.bodyStrong, color: colors.ink },
  submissionList: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    paddingHorizontal: spacing.space4,
  },
  submissionRow: {
    minHeight: sizes.listItemMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  thumb: {
    width: 72,
    aspectRatio: 16 / 9,
    borderRadius: radii.radiusMd,
    backgroundColor: colors.videoBg,
    alignItems: "flex-end",
    justifyContent: "flex-end",
    padding: 4,
  },
  thumbText: { ...typography.micro, color: colors.onPrimary },
  rowTitle: { ...typography.bodyStrong, color: colors.ink },
  question: { ...typography.caption, color: colors.primaryPressed },
  bottomBar: {
    paddingHorizontal: spacing.screenX,
    paddingVertical: spacing.space3,
    backgroundColor: colors.surface,
    ...shadows.shadowBottomBar,
  },
});
