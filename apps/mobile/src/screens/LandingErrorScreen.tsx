// 로그인 뒤 내 정보(users 행·수강 관계·트레이너 승인 상태)를 읽지 못했을 때(C3, #79 AUTH-05).
// 가입 화면(C-04)·T-02·T-06으로 보내지 않는다. 모양은 T-02 오류 아트보드(“가입 상태를 불러오지 못했어요” + [다시 시도] + [로그아웃],
// design T-02: 로그인 직후 가입 상태를 확인할 때도 이 모양). 오류 코드·기술 용어는 보여 주지 않는다(design 5장).
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccount } from "../account/AccountProvider";
import { Button } from "../components/Button";
import { StateView } from "../components/StateView";
import { colors, spacing } from "../theme";
import { SignOutButton } from "./signup/common";

export function LandingErrorScreen() {
  const { reload } = useAccount();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{
        paddingTop: insets.top,
        paddingBottom: insets.bottom + spacing.space6,
      }}
    >
      <StateView
        icon="alert-circle"
        tone="danger"
        title="가입 상태를 불러오지 못했어요"
        description="인터넷 연결을 확인하고 다시 시도해 주세요."
      >
        <Button label="다시 시도" variant="secondary" size="md" onPress={reload} />
      </StateView>
      <View style={styles.signOut}>
        <SignOutButton />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  signOut: { marginTop: spacing.space6 },
});
