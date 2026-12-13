// T-15 숙제 등록(HW-01~05, design T-15, 2026-12-08 결정 5·6·7). 탭바 없음.
// 회차 줄 → 대상(CheckRow, 그룹은 사전 취소 안 한 학생이 처음에 켜짐 · 1:1은 그 학생 하나가 켜진 채 고정)
// → 설명(첫 줄이 제목) → 예시 영상(#76, 최대 3개: 새로 촬영·갤러리는 올리고, 영상 보관함(T-16)은 고른다)
// → 마감일(기본값: 다음 회차 시작) → 하단 고정 [등록]. 붙인 영상이 모두 ready여야 [등록](팀장 결정 2026-12-11 #76 (6)).
// 등록: homeworks insert → 돌려받은 id로 homework_videos insert(붙인 영상이 있을 때) → homework_targets insert → T-12.
// 영상·대상 연결이 실패하면 같은 화면에서 "학생 연결 다시 시도"(숙제를 새로 만들지 않음, 결정 7). 대상이 이어져야
// 학생에게 숙제가 보이므로 영상을 먼저 잇는다. 올리는 중·준비 중에 나가려 하면 확인을 받는다(design T-15 예시 영상).
import { formatSeoulDate, formatSeoulTime12 } from "@vocals/shared";
import type { Href } from "expo-router";
import { usePreventRemove, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useState } from "react";
import type { LibraryVideo } from "../../data/trainer";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { inputTextStyle } from "../../components/inputText";
import { DateTimePickerField } from "../../components/DueDatePicker";
import { Icon } from "../../components/Icon";
import { InlineAlert } from "../../components/Form";
import { Card } from "../../components/Layout";
import { Avatar } from "../../components/Media";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { SourceTile } from "../../components/Video";
import { VideoSourcePicker, VideoUploadRow } from "../../components/Video";
import type { RegisterFormData } from "../../data/trainer";
import {
  createHomework,
  linkHomeworkTargets,
  linkHomeworkVideos,
  loadRegisterForm,
} from "../../data/trainer";
import { duration, initials, sessionWhen } from "../../lib/format";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { requestPendingPushes } from "../../push/push";
import { colors, radii, shadows, spacing, typography, withWeight } from "../../theme";
import { durationIs, pickVideo } from "../../video/pick";
import type { AttachSource } from "../../video/useVideoUploads";
import { isInProgress, useVideoUploads } from "../../video/useVideoUploads";
import { attendanceBadge, Badges, trainerStyles as ts } from "./common";
import { VideoLibrary } from "./VideoLibrary";

/** 한 숙제에 붙이는 예시 영상 수(HW-04, 결정 (6)) */
const MAX_EXAMPLES = 3;
const TILES: readonly SourceTile<AttachSource>[] = [
  { key: "camera", label: "새로 촬영", icon: "video" },
  { key: "gallery", label: "갤러리", icon: "image" },
  { key: "library", label: "영상 보관함", icon: "film" },
];
const SOURCE_META: Record<AttachSource, string> = {
  camera: "새로 촬영",
  gallery: "갤러리",
  library: "영상 보관함에서 고름",
};

export function HomeworkRegisterScreen({ sessionId }: { sessionId: string }) {
  const trainer = useTrainer();
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const trainerId = trainer?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      return { now: new Date(), form: await loadRegisterForm(client, trainerId, sessionId) };
    },
    `${Boolean(client)}:${trainerId}:${sessionId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));

  if (loader.state.status === "ready" && loader.state.data.form && trainerId && client) {
    return (
      <RegisterForm
        key={sessionId}
        form={loader.state.data.form}
        now={loader.state.data.now}
        trainerId={trainerId}
      />
    );
  }
  return (
    <View style={ts.detailScreen}>
      <AppBar title="숙제 등록" onBack={back} />
      {loader.state.status === "loading" ? (
        <>
          <View style={ts.fill}>{showSkeleton ? <FormSkeleton /> : null}</View>
          <BottomBar>
            <Button label="등록" disabled onPress={() => undefined} />
          </BottomBar>
        </>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="회차 정보를 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : (
        <StateView
          icon="lock"
          title="이 회차를 볼 수 없어요"
          description="내 레슨 회차에만 숙제를 낼 수 있어요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      )}
    </View>
  );
}

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  /** 숙제 insert 실패: 입력은 그대로 */
  | { kind: "saveFailed" }
  /** 숙제는 만들었고 영상·대상 연결이 실패(결정 7). linking = 다시 시도 중, videosLinked = 영상은 이었음 */
  | { kind: "linkFailed"; homeworkId: string; linking: boolean; videosLinked: boolean };

type VideoNotice = { kind: "tooLong"; seconds: number } | { kind: "denied" } | { kind: "error" };

function RegisterForm({
  form,
  now,
  trainerId,
}: {
  form: RegisterFormData;
  now: Date;
  trainerId: string;
}) {
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const { changed } = useTrainerData();
  const { session } = form;
  const group = Boolean(session.group_class_id);
  const canceled = session.status === "canceled";
  const [targets, setTargets] = useState<string[]>(form.defaultTargets);
  const [description, setDescription] = useState("");
  const [dueAt, setDueAt] = useState<string | null>(form.defaultDueAt);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const uploads = useVideoUploads(client);
  const [notice, setNotice] = useState<VideoNotice | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const uploading = uploads.videos.some(isInProgress);
  // 학생 연결 실패 상태에서 나가려 하면 확인 창(design 5장 T-15 등록 흐름). 영상을 올리는 중·준비 중에도(#76).
  // 영상 보관함(T-16)이 열려 있으면 뒤로 가기는 T-15로 돌아온다.
  const prevent = save.kind === "linkFailed" || libraryOpen || uploading;
  const disablePrevention = usePreventRemove(prevent, ({ repeat }) => {
    if (libraryOpen) {
      setLibraryOpen(false);
      return;
    }
    if (save.kind !== "linkFailed") {
      Alert.alert(
        "등록하지 않고 나갈까요?",
        "입력한 숙제는 저장되지 않아요. 올리던 영상도 멈춰요.",
        [
          { text: "계속 쓰기", style: "cancel" },
          {
            text: "나가기",
            style: "destructive",
            onPress: () => {
              uploads.clear();
              repeat();
            },
          },
        ],
      );
      return;
    }
    Alert.alert("아직 학생에게 보이지 않아요. 나갈까요?", undefined, [
      { text: "계속 시도", style: "cancel" },
      {
        text: "나가기",
        style: "destructive",
        onPress: () => {
          setSave({ kind: "idle" });
          changed();
          repeat();
        },
      },
    ]);
  });

  const busy = save.kind === "saving" || (save.kind === "linkFailed" && save.linking);
  const locked = busy || save.kind === "linkFailed";
  const trimmed = description.trim();
  const videosReady = uploads.videos.every((v) => v.phase.kind === "ready" && v.videoId !== null);
  const videoIds = uploads.videos.flatMap((v) => (v.videoId ? [v.videoId] : []));
  const full = uploads.videos.length >= MAX_EXAMPLES;
  const canSubmit =
    !canceled && trimmed.length > 0 && targets.length > 0 && dueAt !== null && videosReady;

  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));
  const finish = () => {
    disablePrevention();
    setSave({ kind: "idle" });
    changed();
    // 등록하면 그 회차의 T-12로 돌아간다. T-12에서 열었으면 뒤로 가기와 같고, 다른 곳에서 열었으면 T-15를 T-12로 바꾼다
    router.dismissTo(`/session/${session.id}` as Href);
  };

  /** 영상(아직 안 이었으면) → 대상 잇기. 실패하면 학생 연결 실패 상태 */
  const link = async (homeworkId: string, videosLinked: boolean) => {
    if (!client) return;
    setSave({ kind: "linkFailed", homeworkId, linking: true, videosLinked });
    let linked = videosLinked;
    try {
      if (!linked) await linkHomeworkVideos(client, homeworkId, videoIds);
      linked = true;
      await linkHomeworkTargets(client, homeworkId, targets);
    } catch {
      setSave({ kind: "linkFailed", homeworkId, linking: false, videosLinked: linked });
      return;
    }
    // 대상이 이어지면 DB가 homework_created 알림을 만든다. 그 푸시를 보내 달라고 한다(#85, 실패해도 등록은 성공)
    requestPendingPushes(client);
    finish();
  };

  const submit = async () => {
    if (!client || !canSubmit || busy || !dueAt) return;
    setSave({ kind: "saving" });
    let homeworkId: string;
    try {
      homeworkId = await createHomework(client, {
        trainerId,
        sessionId: session.id,
        description: trimmed,
        dueAt,
      });
    } catch {
      setSave({ kind: "saveFailed" });
      return;
    }
    await link(homeworkId, false);
  };

  const attach = async (source: AttachSource) => {
    setNotice(null);
    if (full) return;
    if (source === "library") {
      setLibraryOpen(true);
      return;
    }
    const result = await pickVideo(source);
    if (result.kind === "picked") uploads.upload(result.video, source, { purpose: "example" });
    else if (result.kind === "tooLong") setNotice({ kind: "tooLong", seconds: result.seconds });
    else if (result.kind === "denied") setNotice({ kind: "denied" });
    else if (result.kind === "error") setNotice({ kind: "error" });
  };

  const pickFromLibrary = (video: LibraryVideo) => {
    if (!full && !videoIds.includes(video.id)) uploads.attachReady(video.id, video.duration_sec);
    setLibraryOpen(false);
  };

  const toggle = (studentId: string) =>
    setTargets((list) =>
      list.includes(studentId) ? list.filter((id) => id !== studentId) : [...list, studentId],
    );
  const everyone = session.attendees.map((a) => a.student_id);
  const allOn = everyone.every((id) => targets.includes(id));

  return (
    <View style={ts.detailScreen}>
      <View style={[ts.fill, libraryOpen && styles.gone]}>
        <AppBar title="숙제 등록" onBack={back} />
        <ScrollView
          style={ts.fill}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {save.kind === "linkFailed" ? (
            <View
              accessibilityRole="alert"
              accessibilityLiveRegion="assertive"
              style={styles.linkError}
            >
              <Icon name="alert-circle" color={colors.dangerInk} />
              <View style={ts.fill}>
                <Text style={styles.linkErrorTitle}>
                  숙제는 만들었지만 아직 학생에게 보이지 않아요
                </Text>
                <Text style={styles.linkErrorBody}>
                  학생 연결을 다시 시도해 주세요. 숙제를 새로 만들지 않아요.
                </Text>
              </View>
            </View>
          ) : null}

          <View style={ts.metaLine}>
            <Icon name="calendar" size={18} color={colors.inkMuted} />
            <Text style={ts.metaLineText}>
              {[sessionWhen(session.starts_at, now), session.group_name]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>

          {canceled ? (
            <Card>
              <Text style={styles.cardTitle}>취소된 회차예요</Text>
              <Text style={ts.bodyMuted}>취소된 회차에는 숙제를 낼 수 없어요.</Text>
            </Card>
          ) : null}

          <View style={styles.field}>
            <View style={styles.fieldHeader}>
              <Text style={styles.label}>대상</Text>
              <View style={styles.fieldHeaderRight}>
                <Text style={ts.meta}>{`${targets.length}명 선택`}</Text>
                {group && !locked ? (
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={12}
                    onPress={() => setTargets(allOn ? [] : everyone)}
                  >
                    <Text style={styles.textButton}>{allOn ? "전체 해제" : "전체 선택"}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
            <View style={styles.checkList}>
              {session.attendees.map((a, i) => (
                <CheckRow
                  key={a.student_id}
                  divider={i > 0}
                  nickname={a.nickname}
                  checked={targets.includes(a.student_id)}
                  disabled={locked || !group}
                  badge={
                    a.attendance === "pre_canceled" ? attendanceBadge(a.attendance, false) : null
                  }
                  onPress={() => toggle(a.student_id)}
                />
              ))}
            </View>
            <Text style={ts.meta}>
              {group
                ? "사전 취소한 학생은 처음에 빼 두었어요. 눌러서 넣을 수 있어요."
                : "1:1 회차는 이 학생에게 내요."}
            </Text>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>설명</Text>
            <TextInput
              accessibilityLabel="설명"
              multiline
              editable={!locked}
              value={description}
              onChangeText={setDescription}
              placeholder="무엇을, 어떻게 연습할지 적어 주세요."
              placeholderTextColor={colors.inkMuted}
              textAlignVertical="top"
              style={[
                styles.input,
                description.length > 0 && styles.inputFilled,
                locked && styles.inputDisabled,
                inputTextStyle(true),
              ]}
            />
            <Text style={ts.meta}>첫 줄이 학생에게 숙제 제목으로 보여요.</Text>
          </View>

          <View style={styles.field}>
            <View style={styles.fieldHeader}>
              <Text style={styles.label}>예시 영상 (선택)</Text>
              <Text style={ts.meta}>{`${uploads.videos.length}/${MAX_EXAMPLES}`}</Text>
            </View>
            {uploads.videos.map((video, i) => (
              <VideoUploadRow
                key={video.key}
                title={`예시 영상 ${i + 1}`}
                meta={SOURCE_META[video.source]}
                phase={video.phase}
                durationSec={video.durationSec}
                place="register"
                onRemove={locked ? undefined : () => uploads.remove(video.key)}
              />
            ))}
            {notice?.kind === "tooLong" ? (
              <InlineAlert
                text={`5분이 넘는 영상은 붙일 수 없어요. 고른 영상은 ${durationIs(duration(notice.seconds))}. 5분 안의 영상을 골라 주세요.`}
              />
            ) : null}
            {notice?.kind === "denied" ? (
              <InlineAlert text="카메라를 쓸 수 없어요. 설정에서 카메라 접근을 허용해 주세요." />
            ) : null}
            {notice?.kind === "error" ? (
              <InlineAlert text="영상을 가져오지 못했어요. 다시 골라 주세요." />
            ) : null}
            <VideoSourcePicker
              tiles={TILES}
              disabled={locked || full}
              onPick={(key) => void attach(key)}
            />
            <Text style={ts.meta}>
              {full
                ? "예시 영상은 3개까지 붙일 수 있어요. 하나를 빼면 더 붙일 수 있어요."
                : "3개까지, 한 영상은 5분까지예요. 올린 영상은 영상 보관함에도 남아요."}
            </Text>
          </View>

          <DateTimePickerField
            label="마감일"
            value={dueAt ? new Date(dueAt) : null}
            valueText={dueAt ? `${formatSeoulDate(dueAt)} ${formatSeoulTime12(dueAt)}` : null}
            placeholder="마감일을 골라 주세요"
            helper={
              dueAt === null
                ? "다음 레슨 일정이 없어요. 마감일을 직접 골라 주세요."
                : dueAt === form.defaultDueAt
                  ? "다음 레슨 시작 전까지예요."
                  : undefined
            }
            disabled={locked}
            onChange={(date) => setDueAt(date.toISOString())}
          />
        </ScrollView>

        <BottomBar>
          {save.kind === "saveFailed" ? (
            <View
              accessibilityRole="alert"
              accessibilityLiveRegion="assertive"
              style={styles.saveError}
            >
              <Icon name="alert-circle" size={18} color={colors.dangerInk} />
              <Text style={styles.saveErrorText}>
                숙제를 등록하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.
              </Text>
            </View>
          ) : null}
          {save.kind !== "linkFailed" && !videosReady ? (
            <Text style={[ts.meta, styles.hint]}>예시 영상이 모두 준비되면 등록할 수 있어요.</Text>
          ) : null}
          {save.kind === "linkFailed" ? (
            <Button
              label={save.linking ? "연결하는 중" : "학생 연결 다시 시도"}
              accessibilityLabel="학생 연결 다시 시도"
              busy={save.linking}
              onPress={() => void link(save.homeworkId, save.videosLinked)}
            />
          ) : (
            <Button
              label={save.kind === "saving" ? "등록하는 중" : "등록"}
              accessibilityLabel="등록"
              busy={save.kind === "saving"}
              disabled={!canSubmit}
              onPress={() => void submit()}
            />
          )}
        </BottomBar>
      </View>
      {libraryOpen ? (
        <VideoLibrary
          trainerId={trainerId}
          attachedIds={videoIds}
          remaining={MAX_EXAMPLES - uploads.videos.length}
          onPick={pickFromLibrary}
          onClose={() => setLibraryOpen(false)}
        />
      ) : null}
    </View>
  );
}

/** CheckRow(design 3장 #71): 줄 전체가 터치 영역, 체크 상자 24 + [사진 40] + 이름 + [배지] */
function CheckRow({
  nickname,
  checked,
  disabled,
  badge,
  divider,
  onPress,
}: {
  nickname: string;
  checked: boolean;
  disabled: boolean;
  badge: ReturnType<typeof attendanceBadge>;
  divider: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.checkRow, divider && styles.divider, pressed && ts.pressed]}
    >
      <View style={[styles.checkBox, checked && styles.checkBoxOn]}>
        {checked ? <Icon name="check" size={16} color={colors.onPrimary} /> : null}
      </View>
      <Avatar imageUrl={null} text={initials(nickname, "start")} size={40} />
      <Text style={[styles.checkName, checked && styles.checkNameOn]}>{nickname}</Text>
      <Badges badges={[badge]} />
    </Pressable>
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
      <SkeletonBlock width="60%" height={24} />
      <SkeletonBlock height={168} radius={radii.radiusLg} />
      <SkeletonBlock height={120} radius={radii.radiusMd} />
      <SkeletonBlock height={52} radius={radii.radiusMd} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.screenX, gap: spacing.space6, paddingBottom: spacing.space8 },
  cardTitle: { ...typography.bodyStrong, color: colors.ink },
  field: { gap: spacing.space2 },
  fieldHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  fieldHeaderRight: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  label: { ...withWeight(typography.label, "700"), color: colors.ink },
  textButton: { ...typography.label, color: colors.primary },
  checkList: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    paddingHorizontal: spacing.space4,
    backgroundColor: colors.surface,
  },
  checkRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  checkBox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.lineControl,
    alignItems: "center",
    justifyContent: "center",
  },
  checkBoxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkName: { ...typography.body, color: colors.ink, flex: 1 },
  checkNameOn: withWeight(typography.body, "700"),
  input: {
    ...typography.body,
    minHeight: 120,
    borderWidth: 1,
    borderColor: colors.lineControl,
    borderRadius: radii.radiusMd,
    paddingHorizontal: spacing.space4,
    paddingVertical: spacing.space3,
    color: colors.ink,
  },
  inputFilled: { borderWidth: 2, borderColor: colors.primary },
  inputDisabled: { backgroundColor: colors.surfaceSunken },
  gone: { display: "none" },
  hint: { textAlign: "center" },
  linkError: {
    flexDirection: "row",
    gap: spacing.space3,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.radiusMd,
    padding: spacing.space4,
  },
  linkErrorTitle: { ...typography.bodyStrong, color: colors.dangerInk },
  linkErrorBody: { ...typography.body, color: colors.dangerInk },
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
