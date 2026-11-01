import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeChatMessages } from "../app/lib/chat-message-page.mjs";

test("new polls refresh edited messages while retaining and ordering older pages", () => {
  const old = [{ id: "M001", createdAt: "2026-09-11 06:00:00", body: "old" }];
  const latest = [{ id: "M002", createdAt: "2026-09-11 06:00:00", body: "new" }];
  const refreshed = [{ id: "M002", createdAt: "2026-09-11 06:00:00", body: "edited" }, { id: "M003", createdAt: "2026-09-11 06:00:01", body: "latest" }];
  assert.deepEqual(mergeChatMessages(mergeChatMessages(old, latest), refreshed).map(row => [row.id, row.body]),
    [["M001", "old"], ["M002", "edited"], ["M003", "latest"]]);
});
