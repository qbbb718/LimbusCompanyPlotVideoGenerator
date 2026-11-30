#!/usr/bin/env node
/**
 * Self-test for scripts/publish-release-notes.mjs.
 *
 * Run: node scripts/publish-release-notes.test.mjs
 *
 * The cases that matter are the ones that produced the v0.6.1 / v0.6.2 blank release body:
 * two releases sharing a tag (electron-builder's draft with the installers, plus a throwaway
 * draft), GET /releases/tags/<tag> being blind to drafts, and a PATCH that reports success while
 * the body stays empty. The fetch stub below reproduces that shape without touching the network.
 */

import assert from "node:assert/strict";
import { pickRelease, buildPayload, publishReleaseNotes } from "./publish-release-notes.mjs";

let passed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}\n       ${err.message}`);
    process.exitCode = 1;
  }
};

const NOTES = "- fix the tag persistence\n- upgrade the framework\n\n---\noverwrite install is fine\n";

const jsonResponse = (payload, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
  text: async () => JSON.stringify(payload),
});

/** GitHub stub: a releases list plus a PATCH endpoint that answers with the stored body. */
function fakeApi({ releases, storedBody }) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method || "GET";
    calls.push({ url, method, body: init.body });
    if (method === "PATCH") {
      const sent = JSON.parse(init.body);
      return jsonResponse({ ...releases.find((release) => url.endsWith(`/${release.id}`)), body: storedBody ?? sent.body });
    }
    return jsonResponse(releases);
  };
  return { fetchImpl, calls };
}

const published = { id: 900, tag_name: "v0.6.2", draft: false, assets: [{ id: 1 }], body: null };
const builderDraft = { id: 100, tag_name: "v0.6.2", draft: true, assets: [{ id: 2 }, { id: 3 }], body: null };
const throwawayDraft = { id: 101, tag_name: "v0.6.2", draft: true, assets: [] };

// ---------------------------------------------------------------------------
// pickRelease
// ---------------------------------------------------------------------------

await test("prefers the published release over any draft", () => {
  assert.equal(pickRelease([builderDraft, throwawayDraft, published], "v0.6.2").id, 900);
});

await test("without a published release, picks the draft that carries the assets", () => {
  // This is the v0.6.2 shape: the body lives on the asset-less draft that got deleted.
  assert.equal(pickRelease([throwawayDraft, builderDraft], "v0.6.2").id, 100);
});

await test("asset-less drafts fall back to the oldest one", () => {
  assert.equal(pickRelease([{ id: 101, tag_name: "v1.0.0", draft: true, assets: [] }, { id: 55, tag_name: "v1.0.0", draft: true, assets: [] }], "v1.0.0").id, 55);
});

await test("returns null for an unknown or empty tag", () => {
  assert.equal(pickRelease([builderDraft], "v9.9.9"), null);
  assert.equal(pickRelease([], "v0.6.2"), null);
  assert.equal(pickRelease(null, "v0.6.2"), null);
});

// ---------------------------------------------------------------------------
// buildPayload
// ---------------------------------------------------------------------------

await test("trims the notes and strips a BOM", () => {
  assert.deepEqual(buildPayload("\uFEFF  - a bullet  \n\n"), { body: "- a bullet" });
});

await test("refuses to publish an empty body", () => {
  assert.throws(() => buildPayload(""), /empty/);
  assert.throws(() => buildPayload(" \n\t "), /empty/);
  assert.throws(() => buildPayload(undefined), /empty/);
});

// ---------------------------------------------------------------------------
// publishReleaseNotes
// ---------------------------------------------------------------------------

await test("PATCHes the asset-carrying draft and reports what the API stored", async () => {
  const { fetchImpl, calls } = fakeApi({ releases: [throwawayDraft, builderDraft] });
  const result = await publishReleaseNotes({
    repo: "owner/name",
    tag: "v0.6.2",
    notes: NOTES,
    token: "t",
    fetchImpl,
    log: () => {},
  });
  assert.equal(result.id, 100, "must write the release that has the installers");
  const patch = calls.find((call) => call.method === "PATCH");
  assert.ok(patch, "a PATCH must be sent");
  assert.ok(patch.url.endsWith("/releases/100"), `PATCH must target release 100, got ${patch.url}`);
  assert.deepEqual(JSON.parse(patch.body), buildPayload(NOTES));
  assert.equal(result.bodyLength, buildPayload(NOTES).body.length);
});

await test("fails when the API keeps an empty body after the PATCH", async () => {
  const { fetchImpl } = fakeApi({ releases: [builderDraft], storedBody: "" });
  await assert.rejects(
    publishReleaseNotes({ repo: "owner/name", tag: "v0.6.2", notes: NOTES, token: "t", fetchImpl, log: () => {} }),
    /empty body after the PATCH/,
  );
});

await test("fails when no release has the tag", async () => {
  const { fetchImpl, calls } = fakeApi({ releases: [published] });
  await assert.rejects(
    publishReleaseNotes({ repo: "owner/name", tag: "v0.0.1", notes: NOTES, token: "t", fetchImpl, log: () => {} }),
    /no release for tag v0.0.1/,
  );
  assert.equal(calls.filter((call) => call.method === "PATCH").length, 0, "must not PATCH a random release");
});

await test("dry run lists and decides but sends nothing", async () => {
  const { fetchImpl, calls } = fakeApi({ releases: [builderDraft] });
  const result = await publishReleaseNotes({
    repo: "owner/name",
    tag: "v0.6.2",
    notes: NOTES,
    fetchImpl,
    dryRun: true,
    log: () => {},
  });
  assert.equal(result.id, 100);
  assert.equal(calls.filter((call) => call.method === "PATCH").length, 0);
});

await test("dry run needs no token, a real run does", async () => {
  const { fetchImpl } = fakeApi({ releases: [builderDraft] });
  await publishReleaseNotes({ repo: "owner/name", tag: "v0.6.2", notes: NOTES, fetchImpl, dryRun: true, log: () => {} });
  await assert.rejects(
    publishReleaseNotes({ repo: "owner/name", tag: "v0.6.2", notes: NOTES, fetchImpl, log: () => {} }),
    /no token/,
  );
});

if (process.exitCode === 0) {
  console.log(`\nall ${passed} checks passed`);
}
