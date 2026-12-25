import { isCoarsePointer } from "../../lib/dom";

export function resolveChatFallbackFocus(): HTMLElement | null {
  if (typeof document === "undefined") return null;

  const demoPause = document.querySelector<HTMLElement>("[data-demo-pause]:not([disabled])");
  if (demoPause) return demoPause;

  if (!isCoarsePointer()) {
    const chatInput = document.querySelector<HTMLElement>("[data-chat-input]:not([disabled])");
    if (chatInput) return chatInput;
  }

  return document.getElementById("main-content") ?? document.querySelector<HTMLElement>("main");
}
