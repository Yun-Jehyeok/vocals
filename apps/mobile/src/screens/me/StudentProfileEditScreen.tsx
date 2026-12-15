// S-19 › 프로필 수정(#142, 화면 ID 없음, AUTH-06·AUTH-07, docs/design.md S-19 › 프로필 수정, 팀장 결정 2026-12-15 (1)).
// S-19 [프로필 수정]에서만 연다. 탭바 없음. C-05와 같은 컴포넌트·간격: 앱바 “프로필 수정” → [InlineAlert 자리]
// → AvatarPicker → 닉네임 TextField → 하단 고정 [저장]. C-05의 제목·설명 줄은 없다.
// 열면 지금 users.nickname·profile_image_url을 채운다(S-19에서 이미 읽은 내 정보라 따로 로딩 화면 없음).
// 닉네임 검사는 C-05와 같다(packages/shared normalizeNickname). 비었으면 [저장] disabled.
// [저장]은 내 users 행의 nickname·profile_image_url만 고친다(data/studentProfile). 성공하면 화면에 남고 Toast “저장했어요”.
// 실패하면 입력값을 그대로 두고 InlineAlert. 뒤로 가기는 확인 창 없이 S-19(저장하지 않은 입력은 버린다).
// S-19 머리는 돌아올 때 내 정보를 다시 읽는다(StudentMyInfoScreen).
import { normalizeNickname } from "@vocals/shared";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import type { ScrollViewInstance } from "react-native";
import { ScrollView, StyleSheet, View } from "react-native";
import type { Me } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { AvatarPicker, BottomActions, InlineAlert, TextField } from "../../components/Form";
import { useToast } from "../../components/Toast";
import { saveStudentProfile } from "../../data/studentProfile";
import { STUDENT_HOME_PATH } from "../../navigation/StudentShell";
import type { UploadedPhoto } from "../../signup/api";
import { pickAndUploadProfilePhoto, removeProfilePhoto } from "../../signup/api";
import { colors, spacing } from "../../theme";
import { FadeIn } from "./FadeIn";

const NICKNAME_ERROR = "닉네임은 2~12자로 입력해 주세요.";
const PHOTO_FAILED = "사진을 올리지 못했어요. 다시 골라 주세요. 지금 사진은 그대로예요.";
const SAVE_FAILED = "저장하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요.";
const SAVED = "저장했어요";

export function StudentProfileEditScreen({ me }: { me: Me }) {
  const router = useRouter();
  const { client } = useAuth();
  const { showToast } = useToast();
  const [nicknameText, setNicknameText] = useState(me.nickname);
  // 저장된 사진 주소와 새로 올린(아직 저장 안 한) 사진
  const [savedPhotoUrl, setSavedPhotoUrl] = useState<string | null>(me.profile_image_url);
  const [newPhoto, setNewPhoto] = useState<UploadedPhoto | null>(null);
  const [showError, setShowError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  /** 사진 올리기·저장이 진행 중인지(빠른 연타가 상태 반영 전에 들어와도 한 번만) */
  const inFlight = useRef(false);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const nickname = normalizeNickname(nicknameText);
  const busy = saving || uploading;

  const back = () => (router.canGoBack() ? router.back() : router.dismissTo(STUDENT_HOME_PATH));

  const onChangeNickname = (value: string) => {
    setNicknameText(value);
    if (showError && normalizeNickname(value) !== null) setShowError(false);
  };

  const onPickPhoto = async () => {
    if (!client || busy || inFlight.current) return;
    inFlight.current = true;
    setPhotoFailed(false);
    try {
      const uploaded = await pickAndUploadProfilePhoto(client, me.id, () => setUploading(true));
      if (uploaded) {
        // 저장하지 않은 채 다시 고르면 앞에 올린 파일은 쓰지 않으므로 지운다(T-03과 같다)
        if (newPhoto) void removeProfilePhoto(client, newPhoto.path);
        setNewPhoto(uploaded);
      }
    } catch {
      setPhotoFailed(true);
    } finally {
      inFlight.current = false;
      setUploading(false);
    }
  };

  const onSave = async () => {
    if (!client || busy || inFlight.current) return;
    setPhotoFailed(false);
    if (nickname === null) {
      setShowError(true);
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setSaveFailed(false);
    try {
      await saveStudentProfile(client, me.id, {
        nickname,
        photo: newPhoto ? { url: newPhoto.url, previousUrl: savedPhotoUrl } : null,
      });
      if (newPhoto) {
        setSavedPhotoUrl(newPhoto.url);
        setNewPhoto(null);
      }
      // 칸은 저장한 값(앞뒤 공백을 지운 닉네임)으로
      setNicknameText(nickname);
      showToast(SAVED);
    } catch {
      setSaveFailed(true);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <AppBar title="프로필 수정" onBack={back} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {photoFailed ? (
          <FadeIn>
            <InlineAlert text={PHOTO_FAILED} />
          </FadeIn>
        ) : null}
        {saveFailed ? (
          <FadeIn>
            <InlineAlert text={SAVE_FAILED} />
          </FadeIn>
        ) : null}
        <AvatarPicker
          imageUrl={newPhoto?.url ?? savedPhotoUrl}
          uploading={uploading}
          disabled={saving}
          emptyCaption="사진은 고르지 않아도 돼요."
          onPress={() => void onPickPhoto()}
        />
        <TextField
          label="닉네임"
          value={nicknameText}
          onChangeText={onChangeNickname}
          onBlur={() => {
            if (nicknameText !== "" && nickname === null) setShowError(true);
          }}
          placeholder="2~12자로 입력해 주세요"
          helper="단체 채팅방에서는 닉네임과 프로필 사진만 보여요."
          error={showError && nickname === null ? NICKNAME_ERROR : null}
          max={12}
          editable={!saving}
        />
      </ScrollView>
      <BottomActions>
        <Button
          label={saving ? "저장하는 중…" : "저장"}
          accessibilityLabel="저장"
          busy={saving}
          disabled={uploading || nicknameText.trim() === ""}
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
});
