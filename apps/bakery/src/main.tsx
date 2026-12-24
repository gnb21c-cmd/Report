import { StrictMode, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { cloudNotice } from "@report/core";
import { App } from "./App";
import { cloudLink } from "./data";
import "./styles.css";

/** 서버가 주인(단계 5)인데 사무실 서버가 안 돼 Firebase(비상 사본)로 넘어갔을 때만 맨 위 띠 — 그 밖에는 아무것도 안 그림 (그룹웨어 docs/SERVER_FIRST.md 8장) */
function CloudNotice() {
  const st = useSyncExternalStore(cloudLink.subscribe, cloudLink.state);
  const text = cloudNotice(st, !location.pathname.startsWith("/w/")); // 근무자 화면(/w/)은 보기만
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
