// T-18 제출 영상 피드백(#83. HW-07, HW-10, HW-12, HW-13, NFR-04, design T-18). 앱바 "제출 영상 피드백", 탭바 없음.
// 화면 너비 VideoPlayer → TimeMarkerBar → 머리(학생 사진·닉네임, 숙제 제목, "n번째 제출 · 날짜 시각") → SubmissionPager
// → "학생 질문"(있을 때만) → "피드백"(S-16과 같은 목록·순서·이동) → 하단 고정 FeedbackComposer.
// 시점: 기기 컨트롤로 멈추면 그때 위치의 초 내림(feedbackAtSec), 멈춘 채 옮기면 따라 바뀜, [시점 빼기]·재생 중·재생 전은 시점 없음.
// 쓰기는 [보내기]의 feedback_comments insert 한 번뿐(알림 행은 DB 트리거). 이전·다음 제출은 같은 숙제·같은 학생의 제출 순.
// 다른 트레이너(RLS 0행)는 권한 없음: 플레이어·입력 없음, video-playback을 부르지 않는다.
import {
  feedbackAtSec,
  formatSeoulDate,
  formatSeoulTime12,
  normalizeFeedbackBody,
} from "@vocals/shared";
import type { Href } from "expo-router";
import { usePreventRemove, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ScrollViewInstance } from "react-native";
import {
  AccessibilityInfo,
  Alert,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import type { ComposerTime } from "../../components/Feedback";
import {
  FeedbackComposer,
  FeedbackList,
  SubmissionPager,
  TimeMarkerBar,
  useReduceMotion,
} from "../../components/Feedback";
import { Card, SectionHeader } from "../../components/Layout";
import { Avatar } from "../../components/Media";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { PlaybackEvents, PlayerHandle } from "../../components/Video";
import { VideoPlayer } from "../../components/Video";
import type { FeedbackComment, TrainerSubmissionData } from "../../data/feedback";
import { loadTrainerSubmission, orderedComments, sendFeedbackComment } from "../../data/feedback";
import { initials } from "../../lib/format";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { requestPendingPushes } from "../../push/push";
import { colors, radii, spacing, typography } from "../../theme";
import { trainerStyles as ts } from "./common";

/** T-18 주소(동적 라우트 app/(coach)/trainer-submission/[id].tsx). id = submissions.id */
export function submissionFeedbackPath(submissionId: string): Href {
  return `/trainer-submission/${submissionId}` as Href;
}

export function SubmissionFeedbackScreen({ submissionId }: { submissionId: string }) {
  const trainer = useTrainer();
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const trainerId = trainer?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      return {
        now: new Date(),
        submission: await loadTrainerSubmission(client, trainerId, submissionId),
      };
    },
    `${Boolean(client)}:${trainerId}:${submissionId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));

  if (loader.state.status === "ready" && loader.state.data.submission) {
    return (
      <Feedback
        submission={loader.state.data.submission}
        now={loader.state.data.now}
        authorId={trainerId as string}
        onBack={back}
      />
    );
  }
  return (
    <View style={ts.detailScreen}>
      <AppBar title="제출 영상 피드백" onBack={back} />
      {loader.state.status === "loading" ? (
        <>
          <ScrollView style={ts.fill}>
            <View style={styles.playerPlaceholder} />
            <TimeMarkerBar durationSec={null} comments={[]} />
            {showSkeleton ? <LoadingSkeleton /> : null}
          </ScrollView>
          <FeedbackComposer
            value=""
            onChangeText={() => undefined}
            time={{ kind: "none" }}
            onRemoveTime={() => undefined}
            canSend={false}
            sending={false}
            failed={false}
            inactive
            onSend={() => undefined}
          />
        </>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="제출 영상을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : (
        <StateView
          icon="lock"
          title="이 제출을 볼 수 없어요"
          description="숙제를 낸 트레이너만 볼 수 있어요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      )}
    </View>
  );
}

const SEND_DONE = "코멘트를 보냈어요";

function Feedback({
  submission,
  now,
  authorId,
  onBack,
}: {
  submission: TrainerSubmissionData;
  now: Date;
  authorId: string;
  onBack: () => void;
}) {
  const { client } = useAuth();
  const { changed } = useTrainerData();
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const player = useRef<PlayerHandle | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  // 스크롤 안 세로 위치: 내용 묶음(플레이어·시점 표시 줄 아래) + 그 안의 피드백 섹션
  const contentY = useRef(0);
  const sectionY = useRef(0);
  const rowY = useRef(new Map<string, number>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [sent, setSent] = useState<FeedbackComment[]>([]);
  const [draft, setDraft] = useState("");
  const [time, setTime] = useState<ComposerTime>({ kind: "none" });
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const comments = useMemo(
    () => orderedComments([...submission.comments, ...sent]),
    [submission.comments, sent],
  );
  const duration = submission.duration_sec;
  const body = normalizeFeedbackBody(draft);
  const hasDraft = draft.trim().length > 0;

  // 시점 붙이기(design 4장 "#83 시점 붙이기")
  const events: PlaybackEvents = {
    onPause: (position) => {
      const seconds = feedbackAtSec(position, duration);
      setTime(seconds === null ? { kind: "none" } : { kind: "attached", seconds });
    },
    onPlay: () => setTime({ kind: "none" }),
    onSeekWhilePaused: (position) => {
      const seconds = feedbackAtSec(position, duration);
      setTime((t) =>
        t.kind === "attached" && seconds !== null ? { kind: "attached", seconds } : t,
      );
    },
  };

  const seek = (seconds: number) => {
    player.current?.seekTo(seconds);
    scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
  };

  // 보낸 줄로 스크롤: 그 줄의 자리를 안 뒤(onLayout) 옮긴다
  const scrollToRef = useRef<string | null>(null);
  const onRowLayout = (id: string, y: number) => {
    rowY.current.set(id, y);
    if (scrollToRef.current !== id) return;
    scrollToRef.current = null;
    scroll.current?.scrollTo({
      y: Math.max(0, contentY.current + sectionY.current + y - spacing.space6),
      animated: !reduceMotion,
    });
  };

  const send = async () => {
    if (!client || body === null || sending) return;
    setSending(true);
    setFailed(false);
    try {
      const row = await sendFeedbackComment(client, {
        submission_id: submission.id,
        author_id: authorId,
        body,
        at_sec: time.kind === "attached" ? time.seconds : null,
      });
      // 코멘트가 저장되면 DB가 feedback_added 알림을 만든다. 그 푸시를 보내 달라고 한다(#85, 실패해도 보내기는 성공)
      requestPendingPushes(client);
      if (!mounted.current) return;
      setSent((rows) => [...rows, row]);
      setDraft("");
      setHighlightId(row.id);
      scrollToRef.current = row.id;
      AccessibilityInfo.announceForAccessibility(SEND_DONE);
      // T-06 "새 숙제 제출"·T-17 피드백 여부를 다시 읽는다
      changed();
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setSending(false);
    }
  };

  // 앱바·기기 뒤로 가기·스와이프: 보내지 않은 글이 있으면 확인(design 4장 "#83 떠나기 확인")
  const disablePrevention = usePreventRemove(hasDraft, ({ repeat }) => {
    Alert.alert("보내지 않은 코멘트가 있어요", "나가면 쓴 글은 지워져요.", [
      { text: "계속 쓰기", style: "cancel" },
      {
        text: "나가기",
        style: "destructive",
        onPress: () => {
          setDraft("");
          repeat();
        },
      },
    ]);
  });

  // 이전·다음 제출: 같은 화면을 바꿔 넣는다(replace). 뒤로 가기는 들어온 화면으로 간다
  const goTo = (id: string) => {
    const target = submissionFeedbackPath(id);
    if (!hasDraft) {
      router.replace(target);
      return;
    }
    Alert.alert("보내지 않은 코멘트가 있어요", "다른 제출로 넘기면 쓴 글은 지워져요.", [
      { text: "계속 쓰기", style: "cancel" },
      {
        text: "넘기기",
        style: "destructive",
        onPress: () => {
          disablePrevention();
          setDraft("");
          router.replace(target);
        },
      },
    ]);
  };

  const canSend = body !== null && !sending;
  const draftSec = time.kind === "attached" ? time.seconds : null;

  // iOS·Android 모두 padding(#116): Android edge-to-edge는 키보드가 떠도 창이 줄지 않아 직접 올려야 한다
  return (
    <KeyboardAvoidingView style={ts.detailScreen} behavior="padding">
      <AppBar title="제출 영상 피드백" onBack={onBack} />
      <ScrollView ref={scroll} style={ts.fill} keyboardShouldPersistTaps="handled">
        <VideoPlayer videoId={submission.video_id} handleRef={player} events={events} />
        <TimeMarkerBar durationSec={duration} comments={comments} draftSec={draftSec} />
        <View
          style={styles.content}
          onLayout={(e) => {
            contentY.current = e.nativeEvent.layout.y;
          }}
        >
          <View style={styles.head}>
            <View style={styles.studentLine}>
              <Avatar
                imageUrl={submission.student_image_url}
                text={initials(submission.student_nickname, "start")}
                size={40}
              />
              <Text style={styles.nickname}>{submission.student_nickname}</Text>
            </View>
            <Text accessibilityRole="header" style={styles.title}>
              {submission.homework_title}
            </Text>
            <Text style={styles.caption}>
              {`${submission.ordinal}번째 제출 · ${formatSeoulDate(submission.submitted_at)} ${formatSeoulTime12(submission.submitted_at)}`}
            </Text>
          </View>
          <SubmissionPager
            ordinal={submission.ordinal}
            total={submission.total}
            onPrev={submission.prev_id ? () => goTo(submission.prev_id as string) : null}
            onNext={submission.next_id ? () => goTo(submission.next_id as string) : null}
          />
          {submission.question ? (
            <View style={styles.section}>
              <SectionHeader title="학생 질문" />
              <Card>
                <Text style={styles.body}>{submission.question}</Text>
              </Card>
            </View>
          ) : null}
          <View
            onLayout={(e) => {
              sectionY.current = e.nativeEvent.layout.y;
            }}
          >
            <FeedbackList
              comments={comments}
              now={now}
              onSeek={seek}
              highlightId={highlightId}
              onRowLayout={onRowLayout}
              empty={{
                title: "아직 단 코멘트가 없어요",
                description:
                  "영상을 멈추고 코멘트를 보내면 그 시점에 달려요. 재생 중에 보내면 시점 없이 달려요.",
              }}
            />
          </View>
        </View>
      </ScrollView>
      <FeedbackComposer
        value={draft}
        onChangeText={(text) => {
          setDraft(text);
          if (failed) setFailed(false);
        }}
        time={time}
        onRemoveTime={() => setTime({ kind: "removed" })}
        canSend={canSend}
        sending={sending}
        failed={failed}
        onSend={() => void send()}
      />
    </KeyboardAvoidingView>
  );
}

function LoadingSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <View style={styles.studentLine}>
        <SkeletonBlock width={40} height={40} radius={radii.radiusFull} />
        <SkeletonBlock width="30%" height={20} />
      </View>
      <SkeletonBlock width="70%" height={30} />
      <SkeletonBlock width="50%" height={18} />
      <View style={styles.studentLine}>
        <SkeletonBlock width="45%" height={48} radius={radii.radiusMd} />
        <SkeletonBlock width="45%" height={48} radius={radii.radiusMd} />
      </View>
      <SkeletonBlock height={88} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  playerPlaceholder: { aspectRatio: 16 / 9, backgroundColor: colors.videoBg },
  content: {
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.screenX,
    paddingBottom: spacing.space8,
    gap: spacing.space6,
  },
  head: { gap: spacing.space2 },
  studentLine: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  nickname: { ...typography.bodyStrong, color: colors.ink },
  title: { ...typography.title1, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  section: { gap: spacing.space1 },
  body: { ...typography.body, color: colors.ink },
});
