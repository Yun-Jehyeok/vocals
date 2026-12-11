// T-01 가입 신청(AUTH-04 파일럿 예외, docs/design.md T-01, 팀장 결정 2026-12-10 (1)(3)).
// 앱바 “트레이너 가입 신청”(뒤로 가기: C-05, 닉네임 유지) → 단계 caption → 사업자 유형 ChoiceCard 셋
// → 사업자(개인사업자·법인)면 사업자등록번호 → 하단 [신청하기]. 정산 계좌 칸은 없다(파일럿 예외).
// [신청하기]에서 가입 함수를 한 번 부르고(C-05의 닉네임·사진과 함께), 성공하면 T-02.
import type { BusinessType } from "@vocals/shared";
import { normalizeBusinessInfo, normalizeNickname } from "@vocals/shared";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { BottomActions, ChoiceCard, InlineAlert, TextField } from "../../components/Form";
import type { IconName } from "../../components/Icon";
import { useSignupDraft } from "../../signup/SignupDraft";
import { colors, spacing, typography } from "../../theme";
import { StepCaption, useFinishSignup, useSignupGate } from "./common";

// 아이콘: design은 user / briefcase / building. 선 아이콘 세트(Feather)에 building이 없어 home으로 둔다.
const TYPES: { type: BusinessType; title: string; icon: IconName }[] = [
  { type: "individual", title: "개인", icon: "user" },
  { type: "sole_proprietor", title: "개인사업자", icon: "briefcase" },
  { type: "corporation", title: "법인", icon: "home" },
];

const NUMBER_ERROR = "사업자등록번호 숫자 10자리를 입력해 주세요.";

export function TrainerApplyScreen() {
  const router = useRouter();
  const { draft } = useSignupDraft();
  const { finish, saving, failed, done, clearFailed } = useFinishSignup(null);
  const gate = useSignupGate(done);
  const [type, setType] = useState<BusinessType | null>(null);
  const [number, setNumber] = useState("");
  const [showError, setShowError] = useState(false);

  if (gate === "wait") return <View style={styles.screen} />;
  const nickname = normalizeNickname(draft.nickname);
  if (gate === "leave" || draft.role !== "trainer" || (nickname === null && !done)) {
    return <Redirect href="/" />;
  }

  const business = type !== null && type !== "individual";
  const normalized =
    type === null
      ? null
      : normalizeBusinessInfo({
          business_type: type,
          business_registration_no: business ? number : null,
        });

  const back = () => (router.canGoBack() ? router.back() : router.dismissTo("/"));

  const onApply = () => {
    if (saving || type === null || nickname === null) return;
    if (!normalized) {
      setShowError(true);
      return;
    }
    void finish({
      role: "trainer",
      nickname,
      ...(draft.photo ? { profile_image_url: draft.photo.url } : {}),
      business_type: normalized.business_type,
      ...(normalized.business_registration_no
        ? { business_registration_no: normalized.business_registration_no }
        : {}),
    });
  };

  return (
    <View style={styles.screen}>
      <AppBar title="트레이너 가입 신청" onBack={back} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <StepCaption text="트레이너 가입 2/2 · 가입 신청" />
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>
            사업자 유형을 골라 주세요
          </Text>
          <Text style={styles.description}>신청하면 운영자가 확인한 뒤 승인해요.</Text>
        </View>
        {failed ? (
          <InlineAlert text="신청하지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요." />
        ) : null}
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="사업자 유형"
          style={styles.choices}
        >
          {TYPES.map((t) => (
            <ChoiceCard
              key={t.type}
              icon={t.icon}
              title={t.title}
              selected={type === t.type}
              disabled={saving}
              onPress={() => {
                setType(t.type);
                setShowError(false);
                clearFailed();
              }}
            />
          ))}
        </View>
        {business ? (
          <TextField
            label="사업자등록번호"
            value={number}
            onChangeText={(value) => {
              setNumber(value);
              clearFailed();
              if (
                showError &&
                normalizeBusinessInfo({ business_type: type, business_registration_no: value })
              )
                setShowError(false);
            }}
            onBlur={() => {
              if (number.trim() !== "" && !normalized) setShowError(true);
            }}
            placeholder="000-00-00000"
            keyboardType="number-pad"
            helper="숫자 10자리. 하이픈(-)은 넣어도 되고 빼도 돼요."
            error={showError && !normalized ? NUMBER_ERROR : null}
            editable={!saving}
          />
        ) : null}
      </ScrollView>
      <BottomActions>
        <Button
          label={saving ? "신청하는 중…" : "신청하기"}
          accessibilityLabel="신청하기"
          busy={saving}
          disabled={type === null || (business && number.trim() === "")}
          onPress={onApply}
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
  choices: { gap: spacing.space3 },
});
