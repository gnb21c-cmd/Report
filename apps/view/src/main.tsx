import { StrictMode, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { cloudNotice } from "@report/core";
import { App } from "./App";
import { cloudLink } from "./data/firebase";
import "./styles.css";

// 새 버전이 깔리면(배포 뒤) 한 번 저절로 다시 열어 새 화면으로 — 예전 화면이 남아 바뀐 것이 늦게 보이지 않게
// 처음 설치(이전 버전 없음)에는 다시 열지 않음. 앱을 다시 볼 때마다 새 버전이 있는지 확인
if ("serviceWorker" in navigator) {
  const had = !!navigator.serviceWorker.controller;
  let done = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!had || done) return;
    done = true;
    location.reload();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
  });
}

/** 서버가 주인(단계 5)인데 사무실 서버가 안 돼 Firebase(비상 사본)로 넘어갔을 때만 맨 위 띠 — 그 밖에는 아무것도 안 그림 (그룹웨어 docs/SERVER_FIRST.md 8장) */
function CloudNotice() {
  const st = useSyncExternalStore(cloudLink.subscribe, cloudLink.state);
  const text = cloudNotice(st);
  if (!text) return null;
  return (
    <div role="status" style={{ background: "#FFF4E0", color: "#7A4A00", borderBottom: "1px solid #F0CF94", padding: "8px 12px", fontSize: 13, lineHeight: 1.45, textAlign: "center", wordBreak: "keep-all" }}>
      {text}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CloudNotice />
    <App />
  </StrictMode>,
);
