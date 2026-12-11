// C-05 프로필 설정(AUTH-02, AUTH-06, docs/design.md C-05, 팀장 결정 2026-12-10 (1)(2)(4)).
// 앱바 “프로필 설정” → [트레이너만 “트레이너 가입 1/2 · 프로필”] → 제목·설명 → AvatarPicker(선택) → 닉네임 → 하단 버튼.
// 학생·링크 진입은 [완료]에서 가입 함수를 한 번 부르고, 트레이너는 저장 없이 [다음]으로 T-01에 간다.
// 링크 진입(#81): C-04 없이 학생 고정, 마치면 returnTo로 간다.
import { normalizeNickname } from "@vocals/shared";
import type { Href } from "expo-router";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { AvatarPicker, BottomActions, InlineAlert, TextField } from "../../components/Form";
import { useLinkJoin } from "../../link/LinkJoin";
import { pickAndUploadProfilePhoto, removeProfilePhoto } from "../../signup/api";
import { safeReturnTo, useSignupDraft } from "../../signup/SignupDraft";
import { colors, spacing, typography } from "../../theme";
import { SIGNUP_TRAINER_PATH, StepCaption, useFinishSignup, useSignupGate } from "./common";

const NICKNAME_ERROR = "닉네임은 2~12자로 입력해 주세요.";

export function ProfileSetupScreen({ entry, returnTo }: { entry?: string; returnTo?: string }) {
  const linkEntry = entry === "link";
  const router = useRouter();
  const { client, state } = useAuth();
  const userId = state.status === "signedIn" ? state.userId : null;
  const { draft, update } = useSignupDraft();
  const { setPending } = useLinkJoin();
  const role = linkEntry ? "student" : draft.role;
  const { finish, saving, failed, done, clearFailed } = useFinishSignup(
    linkEntry ? safeReturnTo(returnTo) : null,
  );
  const gate = useSignupGate(done);
  const [showError, setShowError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);

  if (gate === "wait") return <View style={styles.screen} />;
  if (gate === "leave" || role === null) return <Redirect href="/" />;

  const trainer = role === "trainer";
  const nickname = normalizeNickname(draft.nickname);
  const busy = saving || uploading;

  const linkReturn = linkEntry ? safeReturnTo(returnTo) : null;
  const back = () => {
    // 링크 진입(#81): 부른 화면(S-01)으로. 이어서 합류할 링크는 버린다(다시 [시작하기]를 누르면 다시 온다)
    if (linkReturn) {
      setPending(null);
      router.replace(linkReturn as Href);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.dismissTo("/");
  };

  const onChangeNickname = (value: string) => {
    update({ nickname: value });
    if (showError && normalizeNickname(value) !== null) setShowError(false);
    clearFailed();
  };

  const onPickPhoto = async () => {
    if (!client || !userId || busy) return;
    setPhotoFailed(false);
    try {
      const previous = draft.photo;
      const uploaded = await pickAndUploadProfilePhoto(client, userId, () => setUploading(true));
      if (uploaded) {
        update({ photo: uploaded });
        // 가입 전에 바꾼 이전 사진은 쓰지 않으므로 지운다
        if (previous) void removeProfilePhoto(client, previous.path);
      }
    } catch {
      setPhotoFailed(true);
    } finally {
      setUploading(false);
    }
  };

  const onFinish = () => {
    if (busy) return;
    if (nickname === null) {
      setShowError(true);
      return;
    }
    if (trainer) {
      router.push(SIGNUP_TRAINER_PATH);
      return;
    }
    void finish({
      role: "student",
      nickname,
      ...(draft.photo ? { profile_image_url: draft.photo.url } : {}),
    });
  };

  return (
    <View style={styles.screen}>
      <AppBar title="프로필 설정" onBack={back} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {trainer ? <StepCaption text="트레이너 가입 1/2 · 프로필" /> : null}
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>
            프로필을 만들어 주세요
          </Text>
          <Text style={styles.description}>
            {linkEntry
              ? "학생으로 가입해요. 마치면 보던 화면으로 돌아가요."
              : "나중에 내 정보에서 고칠 수 있어요."}
          </Text>
        </View>
        {photoFailed ? (
          <InlineAlert text="사진을 올리지 못했어요. 다시 고르거나 사진 없이 시작해 주세요." />
        ) : null}
        {failed ? (
          <InlineAlert text="가입하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요." />
        ) : null}
        <AvatarPicker
          imageUrl={draft.photo?.url ?? null}
          uploading={uploading}
          disabled={saving}
          emptyCaption="사진은 고르지 않아도 돼요."
          onPress={() => void onPickPhoto()}
        />
        <TextField
          label="닉네임"
          value={draft.nickname}
          onChangeText={onChangeNickname}
          onBlur={() => {
            if (draft.nickname !== "" && nickname === null) setShowError(true);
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
          label={trainer ? "다음" : saving ? "저장하는 중…" : "완료"}
          accessibilityLabel={trainer ? "다음" : "완료"}
          busy={saving}
          disabled={uploading || draft.nickname.trim() === ""}
          onPress={onFinish}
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
  heading: { gap: spacing.space2 },
  title: { ...typography.title1, color: colors.ink },
  description: { ...typography.body, color: colors.inkMuted },
});
