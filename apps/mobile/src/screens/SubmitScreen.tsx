// S-15 숙제 제출(#76, HW-06, HW-08, HW-09, HW-13, NFR-03, design S-15). 탭바 없음.
// 숙제 줄 → 연습 영상(고르기 전: [새로 촬영][갤러리] / 고른 뒤: VideoUploadRow) → 질문(선택, 500자) → 하단 고정 [제출].
// 영상은 고르자마자 올린다(create-video-upload → 조각 PUT → 영상 준비 중). ready가 되어야 [제출]을 누를 수 있다.
// 제출은 앱이 submissions 한 줄을 직접 만든다(팀장 결정 2026-12-11 #76 (5)) → S-14로 돌아가 Toast "제출했어요".
// 올리는 중·다시 연결하는 중·준비 중에 나가려 하면 확인을 받는다(design 5장 "#76 뒤로 가기 확인").
import { formatSeoulDate, formatSeoulTime24 } from "@vocals/shared";
import { usePreventRemove, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useState } from "react";
import { Alert, Linking, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStudent } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { InlineAlert, TextField } from "../components/Form";
import { Icon } from "../components/Icon";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import { useToast } from "../components/Toast";
import type { SourceTile } from "../components/Video";
import { VideoSourcePicker, VideoUploadRow } from "../components/Video";
import type { SubmitFormData } from "../data/student";
import { createSubmission, loadSubmitForm } from "../data/student";
import { duration } from "../lib/format";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { useGoToTab } from "../navigation/StudentShell";
import { colors, radii, shadows, spacing, typography, withWeight } from "../theme";
import type { VideoSource } from "../video/pick";
import { cameraDeniedText, durationIs, pickVideo } from "../video/pick";
import { isInProgress, useVideoUploads } from "../video/useVideoUploads";

const QUESTION_MAX = 500;
const TILES: readonly SourceTile<VideoSource>[] = [
  { key: "camera", label: "새로 촬영", icon: "video" },
  { key: "gallery", label: "갤러리", icon: "image" },
];

export function SubmitScreen({ homeworkId }: { homeworkId: string }) {
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTab();
  const loader = useLoader(
    async () => {
      if (!client) throw new Error("no client");
      return loadSubmitForm(client, homeworkId);
    },
    `${Boolean(client)}:${homeworkId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("lessons"));

  if (loader.state.status === "ready" && loader.state.data) {
    return <SubmitForm form={loader.state.data} />;
  }
  return (
    <View style={styles.screen}>
      <AppBar title="숙제 제출" onBack={back} />
      {loader.state.status === "loading" ? (
        <>
          <View style={styles.fill}>{showSkeleton ? <FormSkeleton /> : null}</View>
          <BottomBar>
            <Button label="제출" disabled onPress={() => undefined} />
          </BottomBar>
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
      ) : (
        <StateView
          icon="lock"
          title="이 숙제를 볼 수 없어요"
          description="숙제를 받은 학생과 그 트레이너만 볼 수 있어요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      )}
    </View>
  );
}

type Notice = { kind: "tooLong"; seconds: number } | { kind: "denied" } | { kind: "error" };

function SubmitForm({ form }: { form: SubmitFormData }) {
  const { client } = useAuth();
  const student = useStudent();
  const router = useRouter();
  const goToTab = useGoToTab();
  const { showToast } = useToast();
  const uploads = useVideoUploads(client);
  const video = uploads.videos[0] ?? null;
  const [question, setQuestion] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [submit, setSubmit] = useState<"idle" | "submitting" | "failed">("idle");
  const studentId = student?.me.id ?? null;

  const guarded = video !== null && isInProgress(video);
  usePreventRemove(guarded, ({ repeat }) => {
    Alert.alert("제출하지 않고 나갈까요?", "올리던 영상은 제출되지 않아요.", [
      { text: "계속 올리기", style: "cancel" },
      {
        text: "나가기",
        style: "destructive",
        onPress: () => {
          uploads.clear();
          repeat();
        },
      },
    ]);
  });

  const back = () => (router.canGoBack() ? router.back() : goToTab("lessons"));

  const pick = async (source: VideoSource) => {
    setNotice(null);
    const result = await pickVideo(source);
    if (result.kind === "picked") {
      uploads.clear();
      setSubmit("idle");
      uploads.upload(result.video, source, { purpose: "practice", homework_id: form.id });
    } else if (result.kind === "tooLong") {
      setNotice({ kind: "tooLong", seconds: result.seconds });
    } else if (result.kind === "denied") {
      setNotice({ kind: "denied" });
    } else if (result.kind === "error") {
      setNotice({ kind: "error" });
    }
  };

  const pickOther = () => {
    uploads.clear();
    setSubmit("idle");
  };

  const ready = video?.phase.kind === "ready" && video.videoId !== null;
  const tooLongQuestion = Array.from(question).length > QUESTION_MAX;
  const canSubmit = ready && !tooLongQuestion && submit !== "submitting";

  const send = async () => {
    if (!client || !studentId || !video?.videoId || !canSubmit) return;
    setSubmit("submitting");
    try {
      await createSubmission(client, {
        homeworkId: form.id,
        studentId,
        videoId: video.videoId,
        question,
      });
    } catch {
      setSubmit("failed");
      return;
    }
    showToast("제출했어요");
    back();
  };

  const hint =
    submit === "failed"
      ? null
      : video === null || video.phase.kind === "failed"
        ? "영상을 고르면 제출할 수 있어요."
        : video.phase.kind !== "ready"
          ? "영상이 준비되면 제출할 수 있어요."
          : null;

  return (
    <View style={styles.screen}>
      <AppBar title="숙제 제출" onBack={back} />
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.homeworkCard}>
          <Text style={styles.homeworkTitle}>{form.title}</Text>
          <View style={styles.metaLine}>
            <Icon name="user" size={16} color={colors.inkMuted} />
            <Text style={styles.caption}>
              {`${form.trainer_name} · ${formatSeoulDate(form.due_at)} ${formatSeoulTime24(form.due_at)}까지`}
            </Text>
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>연습 영상</Text>
          {video ? (
            <VideoUploadRow
              title="내 연습 영상"
              phase={video.phase}
              durationSec={video.durationSec}
              place="submit"
              onPickOther={pickOther}
            />
          ) : (
            <>
              {notice?.kind === "tooLong" ? (
                <InlineAlert
                  text={`5분이 넘는 영상은 올릴 수 없어요. 고른 영상은 ${durationIs(duration(notice.seconds))}. 5분 안의 영상을 골라 주세요.`}
                />
              ) : null}
              {notice?.kind === "denied" ? (
                <View style={styles.noticeBlock}>
                  <InlineAlert text={cameraDeniedText()} />
                  {/* 웹은 기기 설정을 열 수 없다(#193, T4) */}
                  {Platform.OS !== "web" ? (
                    <Button
                      label="설정 열기"
                      variant="secondary"
                      size="md"
                      onPress={() => void Linking.openSettings()}
                    />
                  ) : null}
                </View>
              ) : null}
              {notice?.kind === "error" ? (
                <InlineAlert text="영상을 가져오지 못했어요. 다시 골라 주세요." />
              ) : null}
              <VideoSourcePicker tiles={TILES} onPick={(key) => void pick(key)} />
              <Text style={styles.caption}>5분까지 올릴 수 있어요. 촬영은 5분이 되면 멈춰요.</Text>
            </>
          )}
        </View>

        <TextField
          label="질문 (선택)"
          value={question}
          onChangeText={setQuestion}
          placeholder="트레이너에게 묻고 싶은 점을 적어 주세요."
          helper="트레이너가 피드백할 때 함께 봐요."
          max={QUESTION_MAX}
          multiline
          editable={submit !== "submitting"}
        />
      </ScrollView>

      <BottomBar>
        {submit === "failed" ? (
          <View
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
            style={styles.saveError}
          >
            <Icon name="alert-circle" size={18} color={colors.dangerInk} />
            <Text style={styles.saveErrorText}>
              제출하지 못했어요. 영상과 질문은 그대로 있어요. 다시 눌러 주세요.
            </Text>
          </View>
        ) : null}
        {hint ? <Text style={[styles.caption, styles.hint]}>{hint}</Text> : null}
        <Button
          label={submit === "submitting" ? "제출하는 중" : "제출"}
          accessibilityLabel="제출"
          busy={submit === "submitting"}
          disabled={!canSubmit}
          onPress={() => void send()}
        />
      </BottomBar>
    </View>
  );
}

function BottomBar({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bottomBar, { paddingBottom: insets.bottom + spacing.space3 }]}>
      {children}
    </View>
  );
}

function FormSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <SkeletonBlock height={72} radius={radii.radiusMd} />
      <SkeletonBlock width={80} height={20} />
      <SkeletonBlock height={72} radius={radii.radiusMd} />
      <SkeletonBlock height={120} radius={radii.radiusMd} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  fill: { flex: 1 },
  content: { padding: spacing.screenX, gap: spacing.space6, paddingBottom: spacing.space8 },
  homeworkCard: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusMd,
    padding: spacing.space4,
    gap: spacing.space1,
  },
  homeworkTitle: { ...typography.bodyStrong, color: colors.ink },
  metaLine: { flexDirection: "row", alignItems: "center", gap: spacing.space1 },
  caption: { ...typography.caption, color: colors.inkMuted },
  hint: { textAlign: "center" },
  field: { gap: spacing.space2 },
  label: { ...withWeight(typography.label, "700"), color: colors.ink },
  noticeBlock: { gap: spacing.space2 },
  saveError: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  saveErrorText: { ...typography.caption, color: colors.dangerInk, flex: 1 },
  bottomBar: {
    paddingHorizontal: spacing.screenX,
    paddingVertical: spacing.space3,
    gap: spacing.space3,
    backgroundColor: colors.surface,
    ...shadows.shadowBottomBar,
  },
});
