import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DisplayMessage } from "../../hooks/useChat";
import { EntityPanelProvider } from "./EntityPanelContext";
import { MessageList } from "./MessageList";
import {
  advanceCompletionAnnouncementTracker,
  advanceUserSendTracker,
  type CompletionAnnouncementTracker,
  computeNextNearBottom,
  formatAssistantCompletionAnnouncement,
  shouldShowJumpToLatest,
  type UserSendTracker,
} from "./message-list.helpers";

function userMsg(id: string, content = "hi"): DisplayMessage {
  return { id, role: "user", content, createdAt: "2026-04-15T10:00:00.000Z" };
}

function modelMsg(id: string, content = "ok", isStreaming = false): DisplayMessage {
  return { id, role: "model", content, createdAt: "2026-04-15T10:00:01.000Z", isStreaming };
}

describe("computeNextNearBottom", () => {
  it("immediately unpins on even a gentle upward trackpad scroll during streaming", () => {
    const gentle = computeNextNearBottom({
      isNearBottom: true,
      scrollTop: 994,
      prevScrollTop: 1000,
      scrollHeight: 1500,
      prevScrollHeight: 1500,
      clientHeight: 500,
    });
    expect(gentle).toBe(false);

    const wheelTick = computeNextNearBottom({
      isNearBottom: true,
      scrollTop: 940,
      prevScrollTop: 1000,
      scrollHeight: 1500,
      prevScrollHeight: 1500,
      clientHeight: 500,
    });
    expect(wheelTick).toBe(false);
  });

  it("stays pinned when layout shrinks and browser clamps scrollTop to the new bottom", () => {
    const next = computeNextNearBottom({
      isNearBottom: true,
      scrollTop: 995,
      prevScrollTop: 1000,
      scrollHeight: 1495,
      prevScrollHeight: 1500,
      clientHeight: 500,
    });
    expect(next).toBe(true);
  });

  it("stays pinned during WebKit elastic bottom overscroll rebound", () => {
    const midBounce = computeNextNearBottom({
      isNearBottom: true,
      scrollTop: 1006,
      prevScrollTop: 1018,
      scrollHeight: 1500,
      prevScrollHeight: 1500,
      clientHeight: 500,
    });
    expect(midBounce).toBe(true);

    const settled = computeNextNearBottom({
      isNearBottom: true,
      scrollTop: 1000,
      prevScrollTop: 1006,
      scrollHeight: 1500,
      prevScrollHeight: 1500,
      clientHeight: 500,
    });
    expect(settled).toBe(true);
  });

  it("stays unpinned while scrolling down until within the near-bottom threshold", () => {
    const midScroll = computeNextNearBottom({
      isNearBottom: false,
      scrollTop: 750,
      prevScrollTop: 650,
      scrollHeight: 1500,
      prevScrollHeight: 1500,
      clientHeight: 500,
    });
    expect(midScroll).toBe(false);

    const repinned = computeNextNearBottom({
      isNearBottom: false,
      scrollTop: 910,
      prevScrollTop: 800,
      scrollHeight: 1500,
      prevScrollHeight: 1500,
      clientHeight: 500,
    });
    expect(repinned).toBe(true);
  });

  it("shows Jump to latest only when unpinned and scrolled past the near-bottom threshold", () => {
    expect(
      shouldShowJumpToLatest({
        isNearBottom: true,
        scrollTop: 500,
        scrollHeight: 1500,
        clientHeight: 500,
      }),
    ).toBe(false);

    expect(
      shouldShowJumpToLatest({
        isNearBottom: false,
        scrollTop: 920,
        scrollHeight: 1500,
        clientHeight: 500,
      }),
    ).toBe(false);

    expect(
      shouldShowJumpToLatest({
        isNearBottom: false,
        scrollTop: 800,
        scrollHeight: 1500,
        clientHeight: 500,
      }),
    ).toBe(true);
  });
});

describe("advanceUserSendTracker", () => {
  it("does not misclassify the optimistic-to-persisted refetch transition as a new user send", () => {
    let tracker: UserSendTracker = {
      conversationId: undefined,
      acknowledgedUserCount: 0,
      hadOptimisticUser: false,
    };

    // Initial load of conversation with Turn 1 already persisted
    const initial = advanceUserSendTracker(tracker, "conv-1", [userMsg("u1"), modelMsg("m1")]);
    expect(initial.isNewConversation).toBe(true);
    expect(initial.isNewUserSend).toBe(false);
    tracker = initial.next;

    // Turn 2 user sends message (optimistic user appears)
    const sent = advanceUserSendTracker(tracker, "conv-1", [
      userMsg("u1"),
      modelMsg("m1"),
      userMsg("optimistic-user", "second"),
      modelMsg("streaming-active", "reply", true),
    ]);
    expect(sent.isNewUserSend).toBe(true);
    tracker = sent.next;

    // Stream completes: optimistic user clears synchronously before getMessages resolves
    const preRefetch = advanceUserSendTracker(tracker, "conv-1", [userMsg("u1"), modelMsg("m1")]);
    expect(preRefetch.isNewUserSend).toBe(false);
    tracker = preRefetch.next;

    // Refetch resolves with Turn 2 persisted — must NOT re-trigger isNewUserSend
    const postRefetch = advanceUserSendTracker(tracker, "conv-1", [
      userMsg("u1"),
      modelMsg("m1"),
      userMsg("u2", "second"),
      modelMsg("m2", "reply"),
    ]);
    expect(postRefetch.isNewUserSend).toBe(false);
    tracker = postRefetch.next;

    // Turn 3 send still triggers isNewUserSend cleanly
    const turn3 = advanceUserSendTracker(tracker, "conv-1", [
      userMsg("u1"),
      modelMsg("m1"),
      userMsg("u2", "second"),
      modelMsg("m2", "reply"),
      userMsg("optimistic-user", "third"),
    ]);
    expect(turn3.isNewUserSend).toBe(true);
  });

  it("still snaps to bottom when retrying after a failed optimistic send rolls back", () => {
    let tracker = advanceUserSendTracker(
      { conversationId: undefined, acknowledgedUserCount: 0, hadOptimisticUser: false },
      "conv-1",
      [userMsg("u1"), modelMsg("m1")],
    ).next;

    tracker = advanceUserSendTracker(tracker, "conv-1", [
      userMsg("u1"),
      modelMsg("m1"),
      userMsg("optimistic-user", "retry me"),
    ]).next;

    // Error rollback clears optimistic message
    tracker = advanceUserSendTracker(tracker, "conv-1", [userMsg("u1"), modelMsg("m1")]).next;

    // User retries — new optimistic send snaps back to bottom
    const retry = advanceUserSendTracker(tracker, "conv-1", [
      userMsg("u1"),
      modelMsg("m1"),
      userMsg("optimistic-user", "retry me"),
    ]);
    expect(retry.isNewUserSend).toBe(true);
  });
});

describe("MessageList ARIA landmarks and streaming completion announcements", () => {
  it("renders role=log with aria-live=off, aria-busy state, sr-only h2, and polite completion live region", () => {
    const idleHtml = renderToStaticMarkup(
      <EntityPanelProvider>
        <MessageList
          conversationId="conv-1"
          isSending={false}
          messages={[userMsg("u1", "Hello"), modelMsg("m1", "### Heading\nDone", false)]}
        />
      </EntityPanelProvider>,
    );
    expect(idleHtml).toContain('role="log"');
    expect(idleHtml).toContain('aria-label="Conversation messages"');
    expect(idleHtml).toContain('aria-live="off"');
    expect(idleHtml).toContain('aria-busy="false"');
    expect(idleHtml).toContain('<h2 class="sr-only">Conversation messages</h2>');
    expect(idleHtml).toContain(
      '<div class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>',
    );

    const streamingHtml = renderToStaticMarkup(
      <EntityPanelProvider>
        <MessageList
          conversationId="conv-1"
          isSending
          messages={[userMsg("u1", "Hello"), modelMsg("streaming-active", "Thinking", true)]}
        />
      </EntityPanelProvider>,
    );
    expect(streamingHtml).toContain('aria-busy="true"');
  });

  it("formats concise plain-text assistant completion summaries without raw tags or Markdown punctuation", () => {
    const raw = [
      "<routing-info>TaskAgent</routing-info>",
      "## Summary",
      "- Created **Launch checklist** (`in_progress`) via [tasks](/tasks)",
      '<task-card>{"id":"t1","title":"Launch checklist","status":"in_progress"}</task-card>',
    ].join("\n");

    expect(formatAssistantCompletionAnnouncement(raw)).toBe(
      "Assistant replied: Summary Created Launch checklist (in_progress) via tasks",
    );
    expect(formatAssistantCompletionAnnouncement("<routing-info>TaskAgent</routing-info>")).toBe(
      "Assistant finished replying.",
    );
    expect(formatAssistantCompletionAnnouncement("a".repeat(300), 20)).toBe(
      `Assistant replied: ${"a".repeat(19)}…`,
    );
  });

  it("announces completion once on isStreaming true -> false without token spam or historical chatter", () => {
    let tracker: CompletionAnnouncementTracker = {
      conversationId: undefined,
      wasStreaming: false,
      streamingModelIndex: null,
      announcement: "",
    };

    // Historical conversation load produces no live announcement
    tracker = advanceCompletionAnnouncementTracker(tracker, "conv-1", [
      userMsg("u1"),
      modelMsg("m1", "Historical reply", false),
    ]);
    expect(tracker.announcement).toBe("");
    expect(tracker.wasStreaming).toBe(false);

    // Streaming chunks keep announcement quiet and preserve reference while streaming index is unchanged
    const streamingStart = advanceCompletionAnnouncementTracker(tracker, "conv-1", [
      userMsg("u1"),
      modelMsg("m1", "Historical reply", false),
      userMsg("optimistic-user", "Next"),
      modelMsg("streaming-active", "Partial", true),
    ]);
    expect(streamingStart.wasStreaming).toBe(true);
    expect(streamingStart.announcement).toBe("");

    const streamingMid = advanceCompletionAnnouncementTracker(streamingStart, "conv-1", [
      userMsg("u1"),
      modelMsg("m1", "Historical reply", false),
      userMsg("optimistic-user", "Next"),
      modelMsg("streaming-active", "Partial chunk two", true),
    ]);
    expect(streamingMid).toBe(streamingStart);

    // Transition to settled non-streaming message announces ONCE
    const settled = advanceCompletionAnnouncementTracker(streamingMid, "conv-1", [
      userMsg("u1"),
      modelMsg("m1", "Historical reply", false),
      userMsg("settled-user", "Next"),
      modelMsg("settled-model", "Created **2 tasks**.", false),
    ]);
    expect(settled.wasStreaming).toBe(false);
    expect(settled.announcement).toBe("Assistant replied: Created 2 tasks.");

    // Subsequent persisted refetch returns exact same tracker reference
    const refetched = advanceCompletionAnnouncementTracker(settled, "conv-1", [
      userMsg("u1"),
      modelMsg("m1", "Historical reply", false),
      userMsg("u2", "Next"),
      modelMsg("m2", "Created **2 tasks**.", false),
    ]);
    expect(refetched).toBe(settled);

    // Cancelled stream with no settled assistant message does not falsely announce
    const cancelledStart = advanceCompletionAnnouncementTracker(refetched, "conv-1", [
      userMsg("u1"),
      modelMsg("m1", "Historical reply", false),
      userMsg("u2", "Next"),
      modelMsg("m2", "Created **2 tasks**.", false),
      userMsg("optimistic-user", "Abort me"),
      modelMsg("streaming-active", "Partial...", true),
    ]);
    const cancelledEnd = advanceCompletionAnnouncementTracker(cancelledStart, "conv-1", [
      userMsg("u1"),
      modelMsg("m1", "Historical reply", false),
      userMsg("u2", "Next"),
      modelMsg("m2", "Created **2 tasks**.", false),
    ]);
    expect(cancelledEnd.wasStreaming).toBe(false);
    expect(cancelledEnd.announcement).toBe("");

    // Consecutive identical replies clear during streaming so the second completion mutates the live region
    const secondStream = advanceCompletionAnnouncementTracker(settled, "conv-1", [
      userMsg("u1"),
      modelMsg("m1", "Historical reply", false),
      userMsg("u2", "Next"),
      modelMsg("m2", "Created **2 tasks**.", false),
      userMsg("u3", "Again"),
      modelMsg("streaming-active", "", true),
    ]);
    expect(secondStream.wasStreaming).toBe(true);
    expect(secondStream.announcement).toBe("");

    const secondSettled = advanceCompletionAnnouncementTracker(secondStream, "conv-1", [
      userMsg("u1"),
      modelMsg("m1", "Historical reply", false),
      userMsg("u2", "Next"),
      modelMsg("m2", "Created **2 tasks**.", false),
      userMsg("u3", "Again"),
      modelMsg("m3", "Created **2 tasks**.", false),
    ]);
    expect(secondSettled.wasStreaming).toBe(false);
    expect(secondSettled.announcement).toBe("Assistant replied: Created 2 tasks.");

    // Switching conversations clears stale announcement
    const switched = advanceCompletionAnnouncementTracker(secondSettled, "conv-2", [
      userMsg("u9"),
      modelMsg("m9", "Other convo", false),
    ]);
    expect(switched.announcement).toBe("");
  });

  it("formats link/image labels and handles pathological unmatched brackets in linear time (<100ms)", () => {
    expect(
      formatAssistantCompletionAnnouncement("See [Guide](https://example.com) and ![Logo](x.png)"),
    ).toBe("Assistant replied: See Guide and Logo");

    const start = performance.now();
    const bracketsResult = formatAssistantCompletionAnnouncement("[".repeat(40_000));
    const imageBracketsResult = formatAssistantCompletionAnnouncement("![".repeat(40_000));
    const elapsedMs = performance.now() - start;

    expect(bracketsResult.startsWith("Assistant replied: ")).toBe(true);
    expect(imageBracketsResult.startsWith("Assistant replied: ")).toBe(true);
    expect(elapsedMs).toBeLessThan(100);
  });
});
