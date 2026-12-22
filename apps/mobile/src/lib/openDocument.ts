// 이용약관·개인정보 처리방침 열기(#182 NFR-02, design C-07 "약관"). C-07 줄과 C-02 약관 낱말이 같이 쓴다.
// 주소 그대로 앱 안 브라우저 시트(expo-web-browser)로 연다. 닫으면 연 화면으로 돌아온다.
// 시트를 열 수 없으면(브라우저 없음 등) 기기 브라우저(Linking)로 한 번 더 시도하고, 그것도 안 되면 조용히 둔다.
import * as WebBrowser from "expo-web-browser";
import { Linking } from "react-native";

export async function openDocument(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}
