// T-15 숙제 등록(HW-01~05, design T-15, 2026-12-08 결정 5·6·7). 탭바 없음.
// 회차 줄 → 대상(CheckRow, 그룹은 사전 취소 안 한 학생이 처음에 켜짐 · 1:1은 그 학생 하나가 켜진 채 고정)
// → 설명(첫 줄이 제목) → 예시 영상 자리("준비 중") → 마감일(기본값: 다음 회차 시작) → 하단 고정 [등록].
// 등록: homeworks insert → 돌려받은 id로 homework_targets insert → T-12로 돌아간다.
// 대상 insert만 실패하면 같은 화면에서 "학생 연결 다시 시도"(숙제를 새로 만들지 않음, 결정 7).
import { formatSeoulDate, formatSeoulTime12 } from "@vocals/shared";
import { usePreventRemove, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { DateTimePickerField } from "../../components/DueDatePicker";
import { Icon } from "../../components/Icon";
import { Card } from "../../components/Layout";
import { Avatar } from "../../components/Media";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { RegisterFormData } from "../../data/trainer";
import { createHomework, linkHomeworkTargets, loadRegisterForm } from "../../data/trainer";
import { initials, sessionWhen } from "../../lib/format";
import { showPreparing } from "../../lib/preparing";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { colors, radii, shadows, spacing, typography, withWeight } from "../../theme";
import { attendanceBadge, Badges, trainerStyles as ts } from "./common";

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
  /** 숙제는 만들었고 대상 연결이 실패(결정 7). linking = 다시 시도 중 */
  | { kind: "linkFailed"; homeworkId: string; linking: boolean };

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
  // 학생 연결 실패 상태에서 나가려 하면 확인 창(design 5장 T-15 등록 흐름)
  const disablePrevention = usePreventRemove(save.kind === "linkFailed", ({ repeat }) => {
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
  const canSubmit = !canceled && trimmed.length > 0 && targets.length > 0 && dueAt !== null;

  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));
  const finish = () => {
    disablePrevention();
    setSave({ kind: "idle" });
    changed();
    back();
  };

  const link = async (homeworkId: string) => {
    if (!client) return;
    setSave({ kind: "linkFailed", homeworkId, linking: true });
    try {
      await linkHomeworkTargets(client, homeworkId, targets);
    } catch {
      setSave({ kind: "linkFailed", homeworkId, linking: false });
      return;
    }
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
    try {
      await linkHomeworkTargets(client, homeworkId, targets);
    } catch {
      setSave({ kind: "linkFailed", homeworkId, linking: false });
      return;
    }
    finish();
  };

  const toggle = (studentId: string) =>
    setTargets((list) =>
      list.includes(studentId) ? list.filter((id) => id !== studentId) : [...list, studentId],
    );
  const everyone = session.attendees.map((a) => a.student_id);
  const allOn = everyone.every((id) => targets.includes(id));

  return (
    <View style={ts.detailScreen}>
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
            {[sessionWhen(session.starts_at, now), session.group_name].filter(Boolean).join(" · ")}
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
            ]}
          />
          <Text style={ts.meta}>첫 줄이 학생에게 숙제 제목으로 보여요.</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={locked}
          onPress={() => showPreparing("예시 영상 붙이기")}
          style={({ pressed }) => [styles.videoRow, pressed && ts.pressed]}
        >
          <Icon name="video" color={colors.primary} />
          <View style={ts.fill}>
            <Text style={ts.rowTitle}>예시 영상 붙이기</Text>
            <Text style={ts.meta}>선택 · 새로 촬영, 갤러리, 영상 보관함</Text>
          </View>
          <Icon name="chevron-right" size={20} color={colors.lineControl} />
        </Pressable>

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
        {save.kind === "linkFailed" ? (
          <Button
            label={save.linking ? "연결하는 중" : "학생 연결 다시 시도"}
            accessibilityLabel="학생 연결 다시 시도"
            busy={save.linking}
            onPress={() => void link(save.homeworkId)}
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
  videoRow: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    paddingHorizontal: spacing.space4,
  },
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
