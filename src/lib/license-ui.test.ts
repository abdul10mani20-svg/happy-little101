import { test } from "node:test";
import assert from "node:assert/strict";
import { lastActiveAt, formatLastActive, type Activation } from "./license-ui";

function device(lastSeen: string, released = false): Activation {
  return { id: lastSeen, device_hash: "test-device", activated_at: "2026-11-01T00:00:00Z", last_seen_at: lastSeen, deactivated_at: released ? "2026-11-25T20:00:00Z" : null };
}

test("last active uses the latest device check-in, not activation time or array order", () => {
  assert.equal(lastActiveAt([device("2026-11-25T18:00:00Z"), device("2026-11-25T19:55:00Z"), device("2026-11-24T12:00:00Z")]), "2026-11-25T19:55:00Z");
});

test("released device activity remains part of license history", () => {
  assert.equal(lastActiveAt([device("2026-11-25T18:00:00Z"), device("2026-11-25T19:55:00Z", true)]), "2026-11-25T19:55:00Z");
});

test("a license without device activity has no last-active time", () => {
  assert.equal(lastActiveAt([]), null);
  assert.equal(lastActiveAt([device("not-a-date")]), null);
});

test("relative activity times show minutes, hours, days, and Never", () => {
  const now = Date.parse("2026-11-25T20:00:00Z");
  assert.equal(formatLastActive("2026-11-25T19:55:00Z", now), "5m ago");
  assert.equal(formatLastActive("2026-11-25T18:00:00Z", now), "2h ago");
  assert.equal(formatLastActive("2026-11-22T20:00:00Z", now), "3d ago");
  assert.equal(formatLastActive(null, now), "Never");
  assert.equal(formatLastActive("2026-11-25T20:01:00Z", now), "Just now");
});