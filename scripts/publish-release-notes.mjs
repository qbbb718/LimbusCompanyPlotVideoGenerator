#!/usr/bin/env node
/**
 * Put the release body onto the GitHub release of one tag, then prove it stuck.
 *
 * docs/版本更新笔记.md is the single source of truth for "what changed"; scripts/changelog.mjs
 * turns one section into release-notes.md. This script is the last mile: it writes that text onto
 * the release that actually ships.
 *
 * Why not softprops/action-gh-release's body_path, which looks like it does exactly this:
 *   1. electron-builder --publish always creates the release as a DRAFT, and
 *      GET /repos/{owner}/{repo}/releases/tags/{tag} never returns drafts.
 *   2. action-gh-release therefore gets a 404, creates a SECOND draft that carries the body.
 *   3. Its de-duplication keeps the electron-builder draft (older, it has the installers) and
 *      deletes the draft it just created - body included.
 *   4. The step stays green (a missing body_path only logs a warning), so the release ships with
 *      body = null. v0.6.1 and v0.6.2 both did: installers, latest.yml and changelog.json were
 *      all correct, the release page and the GitHub-provider releaseNotes were blank.
 *
 * Listing releases DOES include drafts for a token with write access, so this script finds the
 * release that really exists, PATCHes the body, reads it back and exits 1 when the body is empty.
 * A silent "更新内容 is blank" turns into a red job.
 *
 * Usage (from the repository root):
 *   node scripts/publish-release-notes.mjs --tag v0.6.2 --repo owner/name
 *   node scripts/publish-release-notes.mjs --tag v0.6.2 --repo owner/name --notes release-notes.md
 *   node scripts/publish-release-notes.mjs --tag v0.6.2 --repo owner/name --dry-run
 *
 * Token: GITHUB_TOKEN (fallback GH_TOKEN), needs "contents: write". --dry-run works without one.
 *
 * Keep this file ASCII-only: it may run in a cmd.exe window with a non-UTF-8 code page.
 * The Chinese text it publishes always comes from release-notes.md, which is read as UTF-8.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");
const DEFAULT_NOTES = path.join(ROOT, "release-notes.md");
const DEFAULT_API = "https://api.github.com";

/**
 * Pick the release to write when several share a tag.
 *
 * Two releases with the same tag really can exist: one is the draft electron-builder published
 * its installers to, the other is the throwaway draft a tool created because it could not see the
 * first one. The one worth writing is the published release if there is one, otherwise the draft
 * that carries the assets (that is the electron-builder one), and only then the oldest.
 *
 * @param {{id: number, tag_name: string, draft?: boolean, assets?: unknown[]}[]} releases
 * @param {string} tag
 * @returns {{id: number, tag_name: string, draft?: boolean, assets?: unknown[]} | null}
 */
export function pickRelease(releases, tag) {
  const candidates = (releases || []).filter((release) => release && release.tag_name === tag);
  if (!candidates.length) return null;
  return [...candidates].sort((left, right) => {
    if (Boolean(left.draft) !== Boolean(right.draft)) return left.draft ? 1 : -1;
    const leftAssets = Array.isArray(left.assets) ? left.assets.length : 0;
    const rightAssets = Array.isArray(right.assets) ? right.assets.length : 0;
    if (leftAssets !== rightAssets) return rightAssets - leftAssets;
    return left.id - right.id;
  })[0];
}

/**
 * The PATCH payload, with the "an empty body must never be published" rule enforced here rather
 * than at the call site.
 *
 * @param {string} notes contents of release-notes.md
 * @returns {{body: string}}
 */
export function buildPayload(notes) {
  const body = String(notes ?? "")
    .replace(/^\uFEFF/, "")
    .trim();
  if (!body) {
    throw new Error("release notes are empty; refusing to publish an empty release body");
  }
  return { body };
}

async function request(fetchImpl, url, token, init = {}) {
  const response = await fetchImpl(url, {
    ...init,
    headers: {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "lbc-publish-release-notes",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.text()).slice(0, 300);
    } catch {
      detail = "";
    }
    throw new Error(`${init.method || "GET"} ${url} -> ${response.status}${detail ? `: ${detail}` : ""}`);
  }
  return response.json();
}

/**
 * Write `notes` onto the release for `tag`.
 *
 * @param {{repo: string, tag: string, notes: string, token?: string, api?: string,
 *          fetchImpl?: typeof fetch, dryRun?: boolean, log?: (message: string) => void}} options
 * @returns {Promise<{id: number, tag_name: string, bodyLength: number, draft: boolean}>}
 */
export async function publishReleaseNotes(options) {
  const {
    repo,
    tag,
    notes,
    token,
    api = DEFAULT_API,
    fetchImpl = globalThis.fetch,
    dryRun = false,
    log = (message) => console.log(message),
  } = options;

  if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    throw new Error(`repository must look like "owner/name", got "${repo}"`);
  }
  if (!tag) throw new Error("no tag given; pass --tag <vX.Y.Z>");
  if (!token && !dryRun) throw new Error("no token: set GITHUB_TOKEN (contents: write)");

  const payload = buildPayload(notes);

  const releases = await request(fetchImpl, `${api}/repos/${repo}/releases?per_page=100`, token);
  if (!Array.isArray(releases)) {
    throw new Error(`unexpected answer from the releases API for ${repo}`);
  }
  const release = pickRelease(releases, tag);
  if (!release) {
    throw new Error(`no release for tag ${tag} in the ${releases.length} newest releases of ${repo}`);
  }
  log(
    `target release ${release.id} (${release.tag_name}, draft=${release.draft === true}, ` +
      `${Array.isArray(release.assets) ? release.assets.length : 0} asset(s))`,
  );

  if (dryRun) {
    log(`dry run: would write ${payload.body.length} chars, nothing sent`);
    return { id: release.id, tag_name: release.tag_name, bodyLength: payload.body.length, draft: release.draft === true };
  }

  const patched = await request(fetchImpl, `${api}/repos/${repo}/releases/${release.id}`, token, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

  const stored = String((patched && patched.body) || "");
  if (!stored.trim()) {
    throw new Error(`release ${release.id} still has an empty body after the PATCH`);
  }
  if (stored.trim() !== payload.body) {
    log(
      `warning: the stored body differs from release-notes.md ` +
        `(${stored.trim().length} vs ${payload.body.length} chars)`,
    );
  }
  log(`release ${release.id} now has a ${stored.trim().length} char body`);
  return { id: release.id, tag_name: release.tag_name, bodyLength: stored.trim().length, draft: release.draft === true };
}

function fail(message) {
  console.error(`\n[ERROR] ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = {
    tag: null,
    repo: process.env.GITHUB_REPOSITORY || null,
    notes: null,
    api: DEFAULT_API,
    dryRun: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--tag") options.tag = argv[++i] || null;
    else if (arg === "--repo") options.repo = argv[++i] || null;
    else if (arg === "--notes") options.notes = argv[++i] || null;
    else if (arg === "--api") options.api = (argv[++i] || "").replace(/\/+$/, "") || DEFAULT_API;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "-h" || arg === "--help") options.help = true;
    else fail(`unknown option: ${arg}`);
  }
  return options;
}

const USAGE = `Write the release body onto one GitHub release (and fail when it stays empty)

  node scripts/publish-release-notes.mjs --tag v0.6.2 --repo owner/name
      patch the release for v0.6.2 with release-notes.md

  --tag <tag>       tag of the release to write (required)
  --repo <o/n>      repository (default: $GITHUB_REPOSITORY)
  --notes <file>    notes file (default: release-notes.md at the repository root)
  --dry-run         show which release would be patched, change nothing
  --api <url>       API base (default: https://api.github.com)

  Token comes from GITHUB_TOKEN or GH_TOKEN and needs "contents: write".
`;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  if (!options.tag) fail("no tag given; pass --tag <vX.Y.Z> (see --help)");
  if (!options.repo) fail("no repository: pass --repo owner/name (or set GITHUB_REPOSITORY)");

  const notesPath = path.resolve(ROOT, options.notes || DEFAULT_NOTES);
  if (!fs.existsSync(notesPath)) {
    fail(`notes file not found: ${notesPath} (run scripts/changelog.mjs --version <tag> --out first)`);
  }

  const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "").trim();
  try {
    const result = await publishReleaseNotes({
      repo: options.repo,
      tag: options.tag,
      notes: fs.readFileSync(notesPath, "utf8"),
      token,
      api: options.api,
      dryRun: options.dryRun,
    });
    console.log(`done: release ${result.id} (${result.tag_name}) carries ${result.bodyLength} chars`);
    return 0;
  } catch (err) {
    fail(err && err.message ? err.message : String(err));
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().then((code) => {
    process.exitCode = code;
  });
}
