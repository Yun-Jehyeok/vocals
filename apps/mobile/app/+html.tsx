// 웹 HTML 틀(#192, tech-stack 3.13). 웹에서만 쓰이고 네이티브 앱에는 영향이 없다.
// Expo는 이 파일을 app.json web.output "static"일 때만 쓴다. 지금은 "single"(SPA)이라 public/index.html이 실제 틀이다.
// 두 파일의 lang·viewport를 같게 둔다(함께 고친다).
import { ScrollViewStyleReset } from "expo-router/html";
import type { PropsWithChildren } from "react";

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="ko">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  );
}
