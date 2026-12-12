// S-16 제출 상세(#76 재생, #83 피드백. HW-10, HW-12, NFR-04, NOTI-02, design S-16). 앱바 "제출 영상", 탭바 없음.
// 화면 너비 VideoPlayer(모서리 0, 열리면 video-playback 주소로 재생) → TimeMarkerBar(시점 코멘트 위치)
// → "n번째 제출" + 숙제 제목·제출 시각 → 내 질문 → "피드백"(HW-10 순서, 시점을 누르면 그 위치로 이동). 입력·수정·삭제 없음.
// 화면을 열면 이 제출의 읽지 않은 feedback_added 알림을 읽음으로 바꾼다(화면 표시 없음, 결정 2026-12-11 #83 (2)).
// 내 제출이 아니면(RLS로 0행) 권한 없음.
import { formatSeoulDate, formatSeoulTime12 } from "@vocals/shared";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import type { ScrollViewInstance } from "react-native";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useStudent } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { FeedbackList, TimeMarkerBar, useReduceMotion } from "../components/Feedback";
import { Card, SectionHeader, useSafeBottomPadding } from "../components/Layout";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import type { PlayerHandle } from "../components/Video";
import { VideoPlayer } from "../components/Video";
import { markFeedbackRead } from "../data/feedback";
import type { SubmissionDetailData } from "../data/student";
import { loadSubmissionDetail } from "../data/student";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { useGoToTab, useStudentData } from "../navigation/StudentShell";
import { colors, spacing, typography } from "../theme";

export function SubmissionScreen({ submissionId }: { submissionId: string }) {
  const { client } = useAuth();
  const student = useStudent();
  const router = useRouter();
  const goToTab = useGoToTab();
  const { changed } = useStudentData();
  const studentId = student?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !studentId) throw new Error("no client");
      return {
        now: new Date(),
        detail: await loadSubmissionDetail(client, studentId, submissionId),
      };
    },
    `${Boolean(client)}:${studentId}:${submissionId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("lessons"));

  // 내 제출을 열었으면 그 제출의 읽지 않은 feedback_added를 읽음으로(NOTI-02). 실패해도 화면은 그대로다
  const opened = loader.state.status === "ready" && loader.state.data.detail !== null;
  const marked = useRef(false);
  useEffect(() => {
    if (!opened || marked.current || !client || !studentId) return;
    marked.current = true;
    markFeedbackRead(client, studentId, submissionId).then(
      (didChange) => {
        if (didChange) changed();
      },
      () => undefined,
    );
  }, [opened, client, studentId, submissionId, changed]);

  return (
    <View style={styles.screen}>
      <AppBar title="제출 영상" onBack={back} />
      {loader.state.status === "loading" ? (
        showSkeleton ? (
          <Skeleton style={styles.skeleton}>
            <SkeletonBlock height={219} radius={0} />
            <View style={styles.body}>
              <SkeletonBlock width="40%" height={28} />
              <SkeletonBlock width="70%" height={18} />
            </View>
          </Skeleton>
        ) : null
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="제출 영상을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data.detail === null ? (
        <StateView
          icon="lock"
          title="이 영상을 볼 수 없어요"
          description="내가 제출한 영상만 볼 수 있어요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      ) : (
        <Detail detail={loader.state.data.detail} now={loader.state.data.now} />
      )}
    </View>
  );
}

function Detail({ detail, now }: { detail: SubmissionDetailData; now: Date }) {
  const reduceMotion = useReduceMotion();
  const player = useRef<PlayerHandle | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  // 시점 버튼: 플레이어 위치를 그 초로 옮기고 화면 맨 위(플레이어)로(design 4장 "#83 시점으로 이동")
  const seek = (seconds: number) => {
    player.current?.seekTo(seconds);
    scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
  };
  // 하단 바 없음: 마지막 피드백이 시스템 바에 가리지 않게 아래쪽 안전 영역을 더한다(#105)
  const safeBottom = useSafeBottomPadding(spacing.space8);
  return (
    <ScrollView ref={scroll} style={styles.fill}>
      <VideoPlayer videoId={detail.video_id} handleRef={player} />
      <TimeMarkerBar durationSec={detail.duration_sec} comments={detail.comments} />
      <View style={[styles.body, safeBottom]}>
        <View style={styles.titleBlock}>
          <Text accessibilityRole="header" style={styles.title}>
            {`${detail.ordinal}번째 제출`}
          </Text>
          <Text style={styles.caption}>
            {`${detail.homework_title} · ${formatSeoulDate(detail.submitted_at)} ${formatSeoulTime12(detail.submitted_at)} 제출`}
          </Text>
        </View>
        {detail.question ? (
          <View style={styles.section}>
            <SectionHeader title="내 질문" />
            <Card>
              <Text style={styles.question}>{detail.question}</Text>
            </Card>
          </View>
        ) : null}
        <FeedbackList
          comments={detail.comments}
          now={now}
          onSeek={seek}
          empty={{
            title: "아직 피드백이 없어요",
            description: "트레이너가 코멘트를 달면 여기에 보여요.",
          }}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  fill: { flex: 1 },
  skeleton: { gap: spacing.space6 },
  body: {
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.screenX,
    paddingBottom: spacing.space8,
    gap: spacing.screenX,
  },
  titleBlock: { gap: spacing.space1 },
  title: { ...typography.title1, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  section: { gap: spacing.space1 },
  question: { ...typography.body, color: colors.ink },
});
