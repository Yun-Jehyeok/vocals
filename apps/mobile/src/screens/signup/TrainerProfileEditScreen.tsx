// T-03 프로필 편집(TRN-01, TRN-08, MKT-07, docs/design.md T-03, 팀장 결정 2026-12-10 (4)(6)). 탭바 없음, 뒤로 가기: T-02.
// AvatarPicker → 이름 → 지역(시·도 칩 → 시·군·구 칩, 하나) → 장르(10개, 여러 개) → 경력 → 소개글 → 레슨 장소
// → 목록 노출 SwitchRow(기본 켜짐) → 하단 [저장]. 소개 영상 칸은 없다(#76 뒤).
// [저장]은 항상 누를 수 있고 누를 때 검사한다(packages/shared normalizeTrainerProfileText). 지역·장르는 비워 둘 수 있다.
import type { TrainerProfileField } from "@vocals/shared";
import { normalizeTrainerProfileText, TRAINER_PROFILE_LIMITS } from "@vocals/shared";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import type { ScrollViewInstance } from "react-native";
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { FilterChip } from "../../components/Chips";
import {
  AvatarPicker,
  BottomActions,
  InlineAlert,
  SwitchRow,
  TextField,
} from "../../components/Form";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { ProfileEditForm } from "../../data/trainerProfile";
import { loadProfileEditForm, saveTrainerProfile } from "../../data/trainerProfile";
import { markUserRequest } from "../../lib/loadingClock";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import type { UploadedPhoto } from "../../signup/api";
import { pickAndUploadProfilePhoto, removeProfilePhoto } from "../../signup/api";
import { colors, radii, spacing, typography, withWeight } from "../../theme";

const ERRORS: Record<TrainerProfileField, Record<"required" | "too_long", string>> = {
  display_name: { required: "이름을 입력해 주세요.", too_long: "이름은 20자까지 쓸 수 있어요." },
  career: { required: "", too_long: "경력은 1,000자까지 쓸 수 있어요." },
  bio: { required: "", too_long: "소개글은 1,000자까지 쓸 수 있어요." },
  lesson_place: { required: "", too_long: "레슨 장소는 200자까지 쓸 수 있어요." },
};
const FIELD_ORDER: TrainerProfileField[] = ["display_name", "career", "bio", "lesson_place"];

export function TrainerProfileEditScreen({ userId }: { userId: string }) {
  const { client } = useAuth();
  const router = useRouter();
  const loader = useLoader(
    async () => {
      if (!client) throw new Error("no client");
      return loadProfileEditForm(client, userId);
    },
    `${Boolean(client)}:${userId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : router.dismissTo("/"));

  if (loader.state.status === "ready") {
    return <EditForm form={loader.state.data} userId={userId} onBack={back} />;
  }
  return (
    <View style={styles.screen}>
      <AppBar title="프로필 편집" onBack={back} />
      {loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="프로필을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button
            label="다시 시도"
            onPress={() => {
              markUserRequest();
              loader.reload();
            }}
          />
        </StateView>
      ) : showSkeleton ? (
        <Skeleton style={styles.skeleton}>
          <SkeletonBlock width={96} height={96} radius={radii.radiusFull} style={styles.center} />
          <SkeletonBlock height={52} />
          <SkeletonBlock height={120} />
          <SkeletonBlock height={120} />
        </Skeleton>
      ) : null}
      <BottomActions>
        <Button label="저장" disabled onPress={() => undefined} />
      </BottomActions>
    </View>
  );
}

function EditForm({
  form,
  userId,
  onBack,
}: {
  form: ProfileEditForm;
  userId: string;
  onBack: () => void;
}) {
  const { client } = useAuth();
  const [text, setText] = useState({
    display_name: form.profile.display_name ?? "",
    career: form.profile.career ?? "",
    bio: form.profile.bio ?? "",
    lesson_place: form.profile.lesson_place ?? "",
  });
  const [regionId, setRegionId] = useState<number | null>(form.profile.region_id);
  const [sido, setSido] = useState<string | null>(
    form.regions.find((r) => r.id === form.profile.region_id)?.sido ?? null,
  );
  const [genreIds, setGenreIds] = useState<number[]>(form.genreIds);
  const [listed, setListed] = useState(form.profile.listed);
  // 저장된 사진 주소와 새로 올린(아직 저장 안 한) 사진
  const [savedPhotoUrl, setSavedPhotoUrl] = useState<string | null>(form.photoUrl);
  const [newPhoto, setNewPhoto] = useState<UploadedPhoto | null>(null);
  const [uploading, setUploading] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [shown, setShown] = useState<Set<TrainerProfileField>>(new Set());
  const scrollRef = useRef<ScrollViewInstance>(null);
  const fieldY = useRef<Partial<Record<TrainerProfileField, number>>>({});

  const sidoList = [...new Set(form.regions.map((r) => r.sido))];
  const checked = normalizeTrainerProfileText(text);
  const errorOf = (field: TrainerProfileField): string | null => {
    if (checked.ok || !shown.has(field)) return null;
    const kind = checked.errors[field];
    return kind ? ERRORS[field][kind] : null;
  };

  // “저장했어요” 토스트는 2초(design 5장 #79 상태 전환)
  useEffect(() => {
    if (!saved) return;
    AccessibilityInfo.announceForAccessibility("저장했어요");
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);

  const busy = saving || uploading;

  const edit = (field: TrainerProfileField, value: string) => {
    setText((prev) => ({ ...prev, [field]: value }));
    setSaveFailed(false);
  };
  const reveal = (fields: TrainerProfileField[]) =>
    setShown((prev) => new Set([...prev, ...fields]));

  const onPickPhoto = async () => {
    if (!client || busy) return;
    setPhotoFailed(false);
    try {
      const uploaded = await pickAndUploadProfilePhoto(client, userId, () => setUploading(true));
      if (uploaded) {
        // 저장하지 않은 채 다시 고르면 앞에 올린 파일은 쓰지 않으므로 지운다
        if (newPhoto) void removeProfilePhoto(client, newPhoto.path);
        setNewPhoto(uploaded);
      }
    } catch {
      setPhotoFailed(true);
    } finally {
      setUploading(false);
    }
  };

  const onSave = async () => {
    if (!client || busy) return;
    if (!checked.ok) {
      reveal(FIELD_ORDER);
      const first = FIELD_ORDER.find((f) => checked.errors[f]);
      const y = first ? fieldY.current[first] : undefined;
      if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true });
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    try {
      await saveTrainerProfile(client, userId, {
        fields: { ...checked.value, region_id: regionId, listed },
        genreIds,
        photo: newPhoto ? { url: newPhoto.url, previousUrl: savedPhotoUrl } : null,
      });
      if (newPhoto) {
        setSavedPhotoUrl(newPhoto.url);
        setNewPhoto(null);
      }
      setSaved(true);
    } catch {
      setSaveFailed(true);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    } finally {
      setSaving(false);
    }
  };

  const textField = (
    field: TrainerProfileField,
    label: string,
    max: number,
    options: { helper?: string; multiline?: boolean } = {},
  ) => (
    <View
      onLayout={(e) => {
        fieldY.current[field] = e.nativeEvent.layout.y;
      }}
    >
      <TextField
        label={label}
        value={text[field]}
        onChangeText={(v) => edit(field, v)}
        onBlur={() => reveal([field])}
        {...(options.helper ? { helper: options.helper } : {})}
        multiline={options.multiline === true}
        max={max}
        error={errorOf(field)}
        editable={!saving}
      />
    </View>
  );

  return (
    <View style={styles.screen}>
      <AppBar title="프로필 편집" onBack={onBack} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {photoFailed ? (
          <InlineAlert text="사진을 올리지 못했어요. 다시 골라 주세요. 지금 사진은 그대로예요." />
        ) : null}
        {saveFailed ? (
          <InlineAlert text="저장하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요." />
        ) : null}
        <AvatarPicker
          imageUrl={newPhoto?.url ?? savedPhotoUrl}
          uploading={uploading}
          disabled={saving}
          onPress={() => void onPickPhoto()}
        />
        {textField("display_name", "이름", TRAINER_PROFILE_LIMITS.displayNameMax, {
          helper: "학생에게 보이는 이름이에요.",
        })}

        <View style={styles.group}>
          <Text style={styles.label}>지역</Text>
          <View style={styles.chips}>
            {sidoList.map((s) => (
              <FilterChip
                key={s}
                label={s}
                selected={sido === s}
                disabled={saving}
                onPress={() => setSido(s)}
              />
            ))}
          </View>
          {sido ? (
            <View style={[styles.chips, styles.subBox]}>
              {form.regions
                .filter((r) => r.sido === sido)
                .map((r) => (
                  <FilterChip
                    key={r.id}
                    label={r.sigungu}
                    selected={regionId === r.id}
                    disabled={saving}
                    onPress={() => setRegionId((cur) => (cur === r.id ? null : r.id))}
                  />
                ))}
            </View>
          ) : null}
        </View>

        <View style={styles.group}>
          <Text style={styles.label}>장르</Text>
          <View style={styles.chips}>
            {form.genres.map((g) => (
              <FilterChip
                key={g.id}
                label={g.name}
                showCheck
                selected={genreIds.includes(g.id)}
                disabled={saving}
                onPress={() =>
                  setGenreIds((cur) =>
                    cur.includes(g.id) ? cur.filter((x) => x !== g.id) : [...cur, g.id],
                  )
                }
              />
            ))}
          </View>
        </View>

        {textField("career", "경력", TRAINER_PROFILE_LIMITS.careerMax, { multiline: true })}
        {textField("bio", "소개글", TRAINER_PROFILE_LIMITS.bioMax, { multiline: true })}
        {textField("lesson_place", "레슨 장소", TRAINER_PROFILE_LIMITS.lessonPlaceMax)}

        <SwitchRow
          title="트레이너 찾기 목록에 보이기"
          description="끄면 링크로만 학생을 받아요. 목록에는 승인된 뒤부터 보여요."
          value={listed}
          disabled={saving}
          onValueChange={setListed}
        />
      </ScrollView>
      {saved ? (
        <View accessibilityLiveRegion="polite" style={styles.toast}>
          <Text style={styles.toastText}>저장했어요</Text>
        </View>
      ) : null}
      <BottomActions>
        <Button
          label={saving ? "저장하는 중…" : "저장"}
          accessibilityLabel="저장"
          busy={saving}
          disabled={uploading}
          onPress={() => void onSave()}
        />
      </BottomActions>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: {
    gap: spacing.space6,
    paddingTop: spacing.space6,
    paddingHorizontal: spacing.screenX,
    paddingBottom: spacing.space8,
  },
  skeleton: { paddingTop: spacing.space6, paddingHorizontal: spacing.screenX, gap: spacing.space6 },
  center: { alignSelf: "center" },
  group: { gap: spacing.space2 },
  label: { ...withWeight(typography.label, "700"), color: colors.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.space2 },
  subBox: {
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.radiusMd,
    padding: spacing.space3,
  },
  toast: {
    position: "absolute",
    left: spacing.screenX,
    right: spacing.screenX,
    bottom: 96,
    alignItems: "center",
  },
  toastText: {
    ...typography.label,
    color: colors.onPrimary,
    backgroundColor: colors.ink,
    borderRadius: radii.radiusMd,
    overflow: "hidden",
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
});
