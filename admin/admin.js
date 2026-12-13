// Gearshift Robotics visual site editor.
// Runs entirely in the browser. Talks to the GitHub API with the admin's own access token,
// which is kept only in this browser (never in the website code).
//
// Workflow: edit → "Save draft" (commits to the cms-draft branch, not live) → "Publish"
// (applies the draft's changes to main, which triggers the deploy workflow).

import { createRenderer, PAGE_PATHS, slugify, esc, fmtDate } from "./lib/render.mjs";

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
};
const ICON = {
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12l7 7 7-7"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.1 6.1C3.6 7.8 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 4.4-1"/></svg>',
  grip: '<svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
};

// ---------------------------------------------------------------------------
// Config, schema, GitHub client
// ---------------------------------------------------------------------------
const CFG = await fetch("./config.json", { cache: "no-store" }).then((r) => r.json());
const SCHEMA = await fetch("./schema.json", { cache: "no-store" }).then((r) => r.json());
let API = "https://api.github.com";
// Local testing only: point the editor at a mock GitHub API.
if (["localhost", "127.0.0.1"].includes(location.hostname)) {
  try { API = localStorage.getItem("gs-api-base") || API; } catch {}
}
const REPO = `/repos/${CFG.owner}/${CFG.repo}`;
const MAIN = CFG.branch || "main";
const DRAFT = CFG.draftBranch || "cms-draft";
const TOKEN_KEY = "gs-admin-token";
const AUTOSAVE_KEY = `gs-admin-autosave:${CFG.owner}/${CFG.repo}`;

const store = {
  get(k) { try { return sessionStorage.getItem(k) ?? localStorage.getItem(k); } catch { return null; } },
  set(k, v, persist) { try { (persist ? localStorage : sessionStorage).setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch {} },
  getLocal(k) { try { return localStorage.getItem(k); } catch { return null; } },
  setLocal(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};

let TOKEN = null;
class GhError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
async function gh(method, path, body) {
  const res = await fetch(API + path, {
    method,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new GhError(res.status, data.message || `GitHub error ${res.status}`);
  return data;
}
const ghOr404 = (method, path) => gh(method, path).catch((e) => { if (e.status === 404) return null; throw e; });

const b64ToText = (b64) => {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};
const b64ToBlob = (b64, type) => {
  const bin = atob(String(b64).replace(/\s/g, ""));
  return new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type });
};
const blobToB64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1]);
  r.onerror = reject;
  r.readAsDataURL(blob);
});
const mimeFor = (p) => ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml", gif: "image/gif" })[p.split(".").pop().toLowerCase()] || "application/octet-stream";
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const S = {
  user: null,
  branch: MAIN,            // branch the content was loaded from
  draftExists: false,
  headSha: null, treeSha: null,
  mainSha: null, mainBlobs: {},   // path -> blob sha on main (for preview of draft-only media)
  files: {},               // path -> {sha, text}  (content files as loaded)
  data: null,              // { site, pages, news[] } working copy
  media: [],               // [{path, sha, size, pending}]
  pendingMedia: {},        // path -> {sha, size}
  deleted: new Set(),      // paths to delete on save
  mediaURLs: {},           // "/media/x.png" -> blob: URL for images not on the live site yet
  dirty: false,
  view: { kind: "dashboard" },
  selected: null,          // section index, "page", or null
  tab: "edit",
  device: "desktop",
  previewDark: false,
  busy: false,
};

const PAGE_KEYS = ["home", "about", "team", "biobuzz", "outreach", "news", "contact"];
const PAGE_NAMES = { home: "Home", about: "About Us", team: "Our Team", biobuzz: "BIOBUZZ 2027", outreach: "Outreach", news: "News", contact: "Contact" };
const SECTION_LISTS = { team: { members: ["members"], mentors: ["mentors"] }, outreach: { events: ["events"], gallery: ["gallery"] }, contact: { support: ["sponsors"] } };

// schema lookups
const schemaEntries = SCHEMA.content.flatMap((e) => (e.type === "group" ? e.items : [e]));
const fileSchema = (path) => schemaEntries.find((e) => e.path === path);
const pageSchema = (key) => fileSchema(`content/${key}.json`);
const newsSchema = () => schemaEntries.find((e) => e.name === "news");
const siteSchema = () => fileSchema("content/site.json");
const blockSchemas = (key) => (pageSchema(key)?.fields.find((f) => f.type === "block")?.blocks) || [];
const blockSchema = (key, name) => blockSchemas(key).find((b) => b.name === name);

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------
const getPath = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
function setPath(obj, path, value) {
  const keys = path.split(".");
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (o[keys[i]] == null) o[keys[i]] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------------------
// UI helpers: toasts, dialogs, status
// ---------------------------------------------------------------------------
function toast(msg, kind = "", ms = 3500) {
  const t = h("div", { class: `toast ${kind}` }, msg);
  $("#toasts").append(t);
  setTimeout(() => t.remove(), ms);
}
function dialog({ title, body, actions, wide = false }) {
  const dlg = $("#dialog");
  dlg.className = `dialog${wide ? " wide" : ""}`;
  dlg.innerHTML = "";
  return new Promise((resolve) => {
    const close = (v) => { dlg.close(); resolve(v); };
    const content = h("div", { class: "dlg-body" }, title ? h("h2", {}, title) : null, body);
    const bar = h("div", { class: "dlg-actions" }, ...(actions || [{ label: "OK", value: true, kind: "primary" }]).map((a) =>
      h("button", { class: `btn btn-${a.kind || "ghost"}`, type: "button", onclick: () => close(a.value) }, a.label)));
    dlg.append(content, bar);
    dlg.onclose = () => resolve(undefined);
    dlg.oncancel = () => resolve(undefined);
    dlg.showModal();
    dlg._close = close;
  });
}
const confirmDlg = (title, text, okLabel = "OK", danger = false) =>
  dialog({ title, body: h("p", {}, text), actions: [{ label: "Cancel", value: false }, { label: okLabel, value: true, kind: danger ? "danger" : "primary" }] });

function setStatus() {
  const pill = $("#status");
  const save = $("#btn-save"), pub = $("#btn-publish");
  pill.className = "status-pill";
  if (S.busy) { pill.textContent = S.busy; pill.classList.add("busy"); }
  else if (S.dirty) { pill.textContent = "Unsaved changes"; pill.classList.add("dirty"); }
  else if (S.draftExists) { pill.textContent = "Draft saved · not live yet"; pill.classList.add("draft"); }
  else { pill.textContent = "Published"; pill.classList.add("ok"); }
  save.disabled = !!S.busy || !S.dirty;
  pub.disabled = !!S.busy || (!S.dirty && !S.draftExists);
}

// ---------------------------------------------------------------------------
// Sign in
// ---------------------------------------------------------------------------
async function signIn(token, remember) {
  TOKEN = token;
  const repo = await gh("GET", REPO);
  if (!repo.permissions || !repo.permissions.push) throw new GhError(403, "This token can read the repository but can't edit it. Give it Contents: Read and write.");
  const user = await gh("GET", "/user").catch(() => ({ login: "Team admin" }));
  S.user = user;
  store.set(TOKEN_KEY, token, remember);
}

function showLogin(msg = "") {
  $("#app").hidden = true;
  $("#login").hidden = false;
  $("#login-error").textContent = msg;
  $("#token").focus();
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#login-error");
  const lock = JSON.parse(store.getLocal("gs-admin-lock") || '{"n":0,"until":0}');
  if (Date.now() < lock.until) {
    err.textContent = `Too many attempts. Try again in ${Math.ceil((lock.until - Date.now()) / 1000)} seconds.`;
    return;
  }
  const token = $("#token").value.trim();
  const btn = e.submitter || $("#login-form button");
  btn.disabled = true; btn.textContent = "Signing in…"; err.textContent = "";
  try {
    await signIn(token, $("#remember").checked);
    store.setLocal("gs-admin-lock", JSON.stringify({ n: 0, until: 0 }));
    $("#token").value = "";
    await startApp();
  } catch (ex) {
    TOKEN = null;
    lock.n += 1;
    if (lock.n >= 5) { lock.until = Date.now() + 60_000; lock.n = 0; }
    store.setLocal("gs-admin-lock", JSON.stringify(lock));
    err.textContent = ex.status === 401 ? "That token didn't work. Check that you copied all of it and that it hasn't expired."
      : ex.status === 404 ? "That token doesn't have access to the gearshift_site repository."
      : ex.message || "Couldn't sign in.";
  } finally { btn.disabled = false; btn.textContent = "Sign in"; }
});

function signOut() {
  store.del(TOKEN_KEY);
  TOKEN = null;
  location.reload();
}

// ---------------------------------------------------------------------------
// Load content from GitHub
// ---------------------------------------------------------------------------
async function loadContent() {
  S.busy = "Loading…"; setStatus();
  const [mainRef, draftRef] = await Promise.all([gh("GET", `${REPO}/git/ref/heads/${MAIN}`), ghOr404("GET", `${REPO}/git/ref/heads/${DRAFT}`)]);
  S.mainSha = mainRef.object.sha;
  S.draftExists = !!draftRef;
  S.branch = draftRef ? DRAFT : MAIN;
  S.headSha = draftRef ? draftRef.object.sha : S.mainSha;
  const commit = await gh("GET", `${REPO}/git/commits/${S.headSha}`);
  S.treeSha = commit.tree.sha;
  const tree = await gh("GET", `${REPO}/git/trees/${S.treeSha}?recursive=1`);
  S.mainBlobs = {};
  if (draftRef) {
    const mc = await gh("GET", `${REPO}/git/commits/${S.mainSha}`);
    const mt = await gh("GET", `${REPO}/git/trees/${mc.tree.sha}?recursive=1`);
    for (const e of mt.tree) if (e.type === "blob") S.mainBlobs[e.path] = e.sha;
  } else {
    for (const e of tree.tree) if (e.type === "blob") S.mainBlobs[e.path] = e.sha;
  }
  const contentFiles = tree.tree.filter((e) => e.type === "blob" && /^content\/.+\.json$/.test(e.path));
  S.files = {};
  await pool(contentFiles, 6, async (e) => {
    const blob = await gh("GET", `${REPO}/git/blobs/${e.sha}`);
    S.files[e.path] = { sha: e.sha, text: b64ToText(blob.content) };
  });
  S.media = tree.tree.filter((e) => e.type === "blob" && e.path.startsWith("media/") && !e.path.endsWith(".gitkeep") && /\.(png|jpe?g|webp|svg|gif)$/i.test(e.path))
    .map((e) => ({ path: e.path, sha: e.sha, size: e.size || 0 }));
  S.data = parseData();
  S.pendingMedia = {};
  S.deleted = new Set();
  S.dirty = false;
  S.busy = false;
  await restoreAutosave();
  setStatus();
}

function parseData() {
  const read = (p) => JSON.parse(S.files[p]?.text || "{}");
  const pages = {};
  for (const k of ["home", "about", "team", "biobuzz", "outreach", "contact"]) pages[k] = read(`content/${k}.json`);
  const news = Object.keys(S.files).filter((p) => p.startsWith("content/news/")).map((p) => ({ ...read(p), slug: p.split("/").pop().replace(/\.json$/, ""), _path: p }));
  return { site: read("content/site.json"), pages, news };
}

// Images that aren't on the live site yet (uploaded but unpublished) are shown from GitHub directly.
async function ensureMediaURLs() {
  const need = [];
  for (const m of S.media) {
    const key = "/" + m.path;
    if (S.mediaURLs[key]) continue;
    const onLive = S.mainBlobs[m.path] === m.sha && !S.pendingMedia[m.path];
    if (!onLive) need.push(m);
  }
  await pool(need, 4, async (m) => {
    try {
      const blob = await gh("GET", `${REPO}/git/blobs/${m.sha}`);
      S.mediaURLs["/" + m.path] = URL.createObjectURL(b64ToBlob(blob.content, mimeFor(m.path)));
    } catch {}
  });
}
const mediaSrc = (p) => (p ? S.mediaURLs[p] || (p.startsWith("/") ? ".." + p : p) : "");

// ---------------------------------------------------------------------------
// Changes, autosave, save draft, publish
// ---------------------------------------------------------------------------
const stripPost = (p) => { const o = { ...p }; delete o.slug; delete o._path; delete o._new; return o; };
const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function collectChanges() {
  const changes = [];
  const put = (path, obj) => {
    const base = S.files[path];
    if (base && sameJSON(JSON.parse(base.text), obj)) return;
    changes.push({ path, content: JSON.stringify(obj, null, 2) + "\n" });
  };
  put("content/site.json", S.data.site);
  for (const [k, v] of Object.entries(S.data.pages)) put(`content/${k}.json`, v);
  const used = new Set(Object.keys(S.files));
  for (const p of S.data.news) {
    if (!p._path) {
      const baseName = `${(p.date || today()).slice(0, 10)}-${slugify(p.title) || "post"}`;
      let name = baseName, n = 2;
      while (used.has(`content/news/${name}.json`)) name = `${baseName}-${n++}`;
      p._path = `content/news/${name}.json`;
      p.slug = name;
    }
    used.add(p._path);
    put(p._path, stripPost(p));
  }
  for (const path of S.deleted) if (S.files[path] || S.media.some((m) => m.path === path && !m.pending) || isInTree(path)) changes.push({ path, sha: null });
  for (const [path, m] of Object.entries(S.pendingMedia)) changes.push({ path, sha: m.sha });
  return changes;
}
const isInTree = (path) => S.files[path] || S.media.some((m) => m.path === path && !m.pending);
const today = () => new Date().toISOString().slice(0, 10);

let dirtyTimer = null;
function markDirty({ preview = true, panel = false } = {}) {
  S.dirty = true;
  setStatus();
  clearTimeout(dirtyTimer);
  dirtyTimer = setTimeout(autosave, 800);
  if (preview) schedulePreview();
  if (panel) renderPanel();
}
function autosave() {
  if (!S.dirty) return;
  const snapshot = {
    at: Date.now(), headSha: S.headSha, branch: S.branch,
    data: S.data, deleted: [...S.deleted], pendingMedia: S.pendingMedia,
    pendingList: S.media.filter((m) => m.pending),
  };
  store.setLocal(AUTOSAVE_KEY, JSON.stringify(snapshot));
}
async function restoreAutosave() {
  const raw = store.getLocal(AUTOSAVE_KEY);
  if (!raw) return;
  let snap; try { snap = JSON.parse(raw); } catch { store.del(AUTOSAVE_KEY); return; }
  if (snap.headSha !== S.headSha) {
    const ok = await confirmDlg("Unsaved changes found", `There are unsaved edits from ${new Date(snap.at).toLocaleString()}, but the website has been updated since then. Restore them anyway? (Restoring can undo the newer updates to the same pages.)`, "Restore", false);
    if (!ok) { store.del(AUTOSAVE_KEY); return; }
  } else {
    const ok = await confirmDlg("Restore unsaved changes?", `You have unsaved edits from ${new Date(snap.at).toLocaleString()}. Restore them?`, "Restore");
    if (!ok) { store.del(AUTOSAVE_KEY); return; }
  }
  S.data = snap.data;
  S.deleted = new Set(snap.deleted || []);
  S.pendingMedia = snap.pendingMedia || {};
  for (const m of snap.pendingList || []) if (!S.media.some((x) => x.path === m.path)) S.media.push(m);
  S.dirty = true;
}

async function saveDraft({ quiet = false } = {}) {
  if (!S.dirty || S.busy) return true;
  S.busy = "Saving…"; setStatus();
  const curPost = S.view.kind === "post" ? currentDoc() : null;
  try {
    const changes = collectChanges();
    if (curPost) S.view.slug = curPost.slug; // new posts get their real file name on first save
    if (!changes.length) { S.dirty = false; store.del(AUTOSAVE_KEY); return true; }
    // Build on the newest draft (or main) so we don't undo someone else's save.
    const ref = await ghOr404("GET", `${REPO}/git/ref/heads/${DRAFT}`);
    let parent, baseTree;
    if (ref) {
      parent = ref.object.sha;
      baseTree = parent === S.headSha ? S.treeSha : (await gh("GET", `${REPO}/git/commits/${parent}`)).tree.sha;
      if (parent !== S.headSha) toast("Someone else saved a draft too. Your changes were added on top of theirs.", "", 6000);
    } else {
      const m = await gh("GET", `${REPO}/git/ref/heads/${MAIN}`);
      parent = m.object.sha;
      baseTree = (await gh("GET", `${REPO}/git/commits/${parent}`)).tree.sha;
    }
    const tree = await gh("POST", `${REPO}/git/trees`, {
      base_tree: baseTree,
      tree: changes.map((c) => (c.content !== undefined
        ? { path: c.path, mode: "100644", type: "blob", content: c.content }
        : { path: c.path, mode: "100644", type: "blob", sha: c.sha })),
    });
    const summary = describeChanges(changes);
    const commit = await gh("POST", `${REPO}/git/commits`, { message: `Draft: ${summary}`, tree: tree.sha, parents: [parent] });
    if (ref) await gh("PATCH", `${REPO}/git/refs/heads/${DRAFT}`, { sha: commit.sha, force: false });
    else await gh("POST", `${REPO}/git/refs`, { ref: `refs/heads/${DRAFT}`, sha: commit.sha });
    // Update local base state
    for (const c of changes) {
      if (c.content !== undefined) S.files[c.path] = { sha: "local", text: c.content };
      else if (c.sha === null) { delete S.files[c.path]; S.media = S.media.filter((m) => m.path !== c.path); }
    }
    for (const m of S.media) m.pending = false;
    S.pendingMedia = {};
    S.deleted = new Set();
    S.branch = DRAFT; S.draftExists = true; S.headSha = commit.sha; S.treeSha = tree.sha;
    S.dirty = false;
    store.del(AUTOSAVE_KEY);
    if (!quiet) toast("Draft saved. It isn't on the live site until you publish.", "ok");
    return true;
  } catch (e) {
    toast(`Couldn't save: ${e.message}`, "error", 7000);
    return false;
  } finally {
    S.busy = false; setStatus();
    if (S.view.kind === "dashboard") renderDashboard();
  }
}

function describeChanges(changes) {
  const names = new Set();
  for (const c of changes) {
    if (c.path.startsWith("content/news/")) names.add("news");
    else if (c.path.startsWith("content/")) names.add(c.path.slice(8, -5));
    else if (c.path.startsWith("media/")) names.add("images");
  }
  return `update ${[...names].join(", ") || "site"}`;
}

async function publish() {
  if (S.busy) return;
  const ok = await confirmDlg("Publish to the live website?", "Everything in your draft will go live on gearshiftrobotics.com in about a minute.", "Publish");
  if (!ok) return;
  if (S.dirty && !(await saveDraft({ quiet: true }))) return;
  if (!S.draftExists) { toast("Nothing new to publish."); return; }
  S.busy = "Publishing…"; setStatus();
  try {
    const mainRef = await gh("GET", `${REPO}/git/ref/heads/${MAIN}`);
    const mainCommit = await gh("GET", `${REPO}/git/commits/${mainRef.object.sha}`);
    const cmp = await gh("GET", `${REPO}/compare/${MAIN}...${DRAFT}`);
    const entries = [];
    for (const f of cmp.files || []) {
      if (f.status === "removed") entries.push({ path: f.filename, mode: "100644", type: "blob", sha: null });
      else {
        if (f.status === "renamed" && f.previous_filename) entries.push({ path: f.previous_filename, mode: "100644", type: "blob", sha: null });
        entries.push({ path: f.filename, mode: "100644", type: "blob", sha: f.sha });
      }
    }
    if (entries.length) {
      const tree = await gh("POST", `${REPO}/git/trees`, { base_tree: mainCommit.tree.sha, tree: entries });
      const commit = await gh("POST", `${REPO}/git/commits`, { message: "Publish website changes from the site editor", tree: tree.sha, parents: [mainRef.object.sha] });
      await gh("PATCH", `${REPO}/git/refs/heads/${MAIN}`, { sha: commit.sha, force: false });
      watchDeploy(commit.sha);
    }
    await gh("DELETE", `${REPO}/git/refs/heads/${DRAFT}`).catch(() => {});
    S.busy = false;
    await reloadKeepingView();
    toast("Published! The live site updates in about a minute.", "ok", 6000);
  } catch (e) {
    S.busy = false; setStatus();
    toast(`Couldn't publish: ${e.message}`, "error", 8000);
  }
}

async function discardDraft() {
  if (!S.draftExists && !S.dirty) { toast("There's no draft to discard."); return; }
  const ok = await confirmDlg("Discard the draft?", "This throws away all saved and unsaved changes that haven't been published. The live site stays as it is. This can't be undone.", "Discard draft", true);
  if (!ok) return;
  S.busy = "Discarding…"; setStatus();
  try {
    if (S.draftExists) await gh("DELETE", `${REPO}/git/refs/heads/${DRAFT}`);
    store.del(AUTOSAVE_KEY);
    S.dirty = false; S.busy = false;
    await reloadKeepingView();
    toast("Draft discarded.");
  } catch (e) { S.busy = false; setStatus(); toast(`Couldn't discard: ${e.message}`, "error"); }
}

async function reloadKeepingView() {
  const view = S.view;
  await loadContent();
  if (view.kind === "post" && !S.data.news.some((p) => p.slug === view.slug)) S.view = { kind: "page", key: "news" };
  await openView(S.view.kind === "dashboard" ? { kind: "dashboard" } : S.view);
}

let deployTimer = null;
function watchDeploy(sha) {
  clearInterval(deployTimer);
  let tries = 0;
  deployTimer = setInterval(async () => {
    tries++;
    try {
      const runs = await gh("GET", `${REPO}/actions/runs?head_sha=${sha}&per_page=5`);
      const run = runs.workflow_runs?.[0];
      if (run && run.status === "completed") {
        clearInterval(deployTimer);
        if (run.conclusion === "success") toast("✓ The live site is updated.", "ok", 6000);
        else toast("The site build failed. Open the repository's Actions tab to see why.", "error", 10000);
      }
    } catch { clearInterval(deployTimer); } // token may not have Actions permission; that's fine
    if (tries > 24) clearInterval(deployTimer);
  }, 10000);
}

// ---------------------------------------------------------------------------
// Images: upload, resize, library
// ---------------------------------------------------------------------------
async function resizeImage(file, max = 1600, forceType = null) {
  const type = forceType || (file.type === "image/png" ? "image/png" : file.type === "image/webp" ? "image/webp" : "image/jpeg");
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.type === type && file.size < 900_000) return { blob: file, type };
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext("2d");
  if (type === "image/jpeg") { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, type, 0.86));
  return { blob, type };
}
const extFor = (type) => ({ "image/png": "png", "image/webp": "webp", "image/jpeg": "jpg" })[type] || "jpg";

function pickFile() {
  return new Promise((resolve) => {
    const input = $("#file-input");
    input.value = "";
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}

async function uploadImage(file, folder = "media/general", replacePath = null) {
  if (!file) return null;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast("Please choose a PNG, JPG, or WebP image.", "error"); return null; }
  if (file.size > 25 * 1024 * 1024) { toast("That image is too large (25 MB max).", "error"); return null; }
  S.busy = "Uploading image…"; setStatus();
  try {
    const forced = replacePath ? mimeFor(replacePath) : null;
    const { blob, type } = await resizeImage(file, 1600, forced && forced !== "image/svg+xml" ? forced : null);
    const path = replacePath || `${folder.replace(/\/$/, "")}/${slugify(file.name.replace(/\.[^.]+$/, "")) || "image"}-${Math.random().toString(36).slice(2, 6)}.${extFor(type)}`;
    const { sha } = await gh("POST", `${REPO}/git/blobs`, { content: await blobToB64(blob), encoding: "base64" });
    S.pendingMedia[path] = { sha, size: blob.size };
    const existing = S.media.find((m) => m.path === path);
    if (existing) Object.assign(existing, { sha, size: blob.size, pending: true });
    else S.media.unshift({ path, sha, size: blob.size, pending: true });
    if (S.mediaURLs["/" + path]) URL.revokeObjectURL(S.mediaURLs["/" + path]);
    S.mediaURLs["/" + path] = URL.createObjectURL(blob);
    S.deleted.delete(path);
    return "/" + path;
  } catch (e) {
    toast(`Upload failed: ${e.message}`, "error", 6000);
    return null;
  } finally { S.busy = false; setStatus(); }
}

function allContentStrings() {
  const out = [];
  const walk = (v, where) => {
    if (typeof v === "string") out.push([v, where]);
    else if (Array.isArray(v)) v.forEach((x) => walk(x, where));
    else if (v && typeof v === "object") Object.values(v).forEach((x) => walk(x, where));
  };
  walk(S.data.site, "Site settings");
  for (const [k, p] of Object.entries(S.data.pages)) walk(p, PAGE_NAMES[k]);
  for (const p of S.data.news) walk(p, `News: ${p.title || "Untitled"}`);
  return out;
}
const usesOf = (path) => [...new Set(allContentStrings().filter(([s]) => s === "/" + path || s.includes(`"/${path}"`)).map(([, w]) => w))];

async function openLibrary({ pick = false, folder = "media/general" } = {}) {
  await ensureMediaURLs();
  return new Promise((resolve) => {
    let chosen = null;
    const body = h("div");
    const grid = mediaBrowser(body, { pick, folder, onPick: (p) => { chosen = p; $("#dialog")._close?.(true); } });
    dialog({
      title: pick ? "Choose an image" : "Media library", body, wide: true,
      actions: [{ label: pick ? "Cancel" : "Close", value: false }],
    }).then(() => resolve(chosen));
    void grid;
  });
}

function mediaBrowser(root, { pick = false, folder = "media/general", onPick, wide = true } = {}) {
  let filter = "all", q = "", selected = null;
  const folders = ["all", ...new Set(S.media.map((m) => m.path.split("/")[1]).filter(Boolean))];
  const search = h("input", { type: "search", placeholder: "Search images…", oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } });
  const up = h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: async () => {
    const f = await pickFile(); const p = await uploadImage(f, folder);
    if (p) { markDirty({ preview: false }); if (pick) onPick(p); else draw(); }
  } }, "Upload");
  const chips = h("div", { class: "chips" });
  const grid = h("div", { class: `media-grid${wide ? " wide" : ""}` });
  const detail = h("div");
  root.append(h("div", { class: "media-tools" }, search, up), chips, grid, detail);
  function draw() {
    chips.innerHTML = "";
    for (const f of folders) chips.append(h("button", { type: "button", class: f === filter ? "on" : "", onclick: () => { filter = f; draw(); } }, f === "all" ? "All" : f));
    grid.innerHTML = "";
    const list = S.media.filter((m) => !S.deleted.has(m.path) && (filter === "all" || m.path.split("/")[1] === filter) && (!q || m.path.toLowerCase().includes(q)));
    if (!list.length) grid.append(h("p", { class: "empty-note" }, "No images yet. Click Upload to add one."));
    for (const m of list) {
      const src = mediaSrc("/" + m.path);
      grid.append(h("button", { type: "button", class: `m-item${selected === m.path ? " on" : ""}`, title: m.path, onclick: () => {
        if (pick) onPick("/" + m.path); else { selected = m.path; draw(); }
      } }, h("div", { class: "m-img", style: `background-image:url("${src}")` }), h("div", { class: "m-name" }, (m.pending ? "● " : "") + m.path.split("/").pop())));
    }
    detail.innerHTML = "";
    if (selected && !pick) {
      const m = S.media.find((x) => x.path === selected);
      if (!m) return;
      const uses = usesOf(m.path);
      detail.append(h("div", { class: "m-detail" },
        h("img", { src: mediaSrc("/" + m.path), alt: "" }),
        h("div", {}, h("code", {}, "/" + m.path), " ", h("span", { class: "muted" }, `${Math.round((m.size || 0) / 1024)} KB`), m.pending ? h("span", { class: "badge" }, " not saved") : null),
        h("p", { class: "f-desc" }, uses.length ? `Used in: ${uses.join(", ")}` : "Not used anywhere."),
        h("div", { class: "img-actions" },
          h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: async () => {
            const f = await pickFile(); if (!f) return;
            const p = await uploadImage(f, "", m.path);
            if (p) { markDirty(); toast("Image replaced. Every page that uses it shows the new one."); draw(); }
          } }, "Replace image…"),
          h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: async () => {
            if (uses.length) { toast(`This image is still used in: ${uses.join(", ")}. Remove it there first.`, "error", 6000); return; }
            if (!(await confirmDlg("Delete this image?", `${m.path.split("/").pop()} will be removed from the site when you save and publish.`, "Delete", true))) return;
            if (m.pending) { delete S.pendingMedia[m.path]; S.media = S.media.filter((x) => x.path !== m.path); }
            else S.deleted.add(m.path);
            selected = null; markDirty({ preview: false }); draw();
          } }, "Delete")),
      ));
    }
  }
  draw();
  return { draw };
}

// ---------------------------------------------------------------------------
// Rich text sanitizing (keeps simple formatting only)
// ---------------------------------------------------------------------------
const ALLOWED = { P: [], BR: [], STRONG: [], EM: [], A: ["href"], UL: [], OL: [], LI: [], H2: [], H3: [], H4: [], BLOCKQUOTE: [], IMG: ["src", "alt"] };
const RENAME = { B: "STRONG", I: "EM", DIV: "P" };
function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const clean = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) continue;
      if (child.nodeType !== 1) { child.remove(); continue; }
      let el = child;
      if (RENAME[el.tagName]) {
        const n = doc.createElement(RENAME[el.tagName]);
        while (el.firstChild) n.append(el.firstChild);
        el.replaceWith(n); el = n;
      }
      if (["SCRIPT", "STYLE", "IFRAME", "OBJECT"].includes(el.tagName)) { el.remove(); continue; }
      clean(el);
      if (!ALLOWED[el.tagName]) { el.replaceWith(...el.childNodes); continue; }
      for (const a of [...el.attributes]) if (!ALLOWED[el.tagName].includes(a.name)) el.removeAttribute(a.name);
      if (el.tagName === "A") {
        let href = el.getAttribute("href") || "";
        if (href.startsWith("../")) { href = href.slice(2); el.setAttribute("href", href); } // preview-relative → site path
        if (/^\s*javascript:/i.test(href)) el.removeAttribute("href");
        if (/^https?:/i.test(href)) { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener"); }
      }
      if (el.tagName === "IMG") {
        // preview URLs (blob:) can't be saved; map them back to their /media path
        const src = el.getAttribute("src") || "";
        const back = Object.entries(S.mediaURLs).find(([, u]) => u === src);
        if (back) el.setAttribute("src", back[0]);
        else el.setAttribute("src", src.replace(/^https?:\/\/[^/]+(?=\/media\/)/, "").replace(/^\.\.\//, "/"));
      }
    }
  };
  clean(doc.body);
  // wrap stray top-level text in paragraphs
  const out = [];
  let buf = "";
  for (const n of [...doc.body.childNodes]) {
    const inline = n.nodeType === 3 || ["STRONG", "EM", "A", "BR", "IMG"].includes(n.tagName);
    if (inline) buf += n.nodeType === 3 ? esc(n.textContent) : n.outerHTML;
    else { if (buf.trim()) out.push(`<p>${buf.trim()}</p>`); buf = ""; out.push(n.outerHTML); }
  }
  if (buf.replace(/<br>/g, "").trim()) out.push(`<p>${buf.trim()}</p>`);
  return out.join("").replace(/<p>(\s|<br>)*<\/p>/g, "");
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------
function currentDoc() {
  const v = S.view;
  if (v.kind === "page") return v.key === "news" ? null : S.data.pages[v.key];
  if (v.kind === "post") return S.data.news.find((p) => p.slug === v.slug);
  if (v.kind === "site") return S.data.site;
  return null;
}

async function openView(view) {
  S.view = view;
  S.selected = null;
  const isDash = view.kind === "dashboard";
  $("#dashboard").hidden = !isDash;
  $("#canvas").hidden = isDash;
  $("#panel").hidden = isDash;
  $("#device-controls").style.visibility = isDash ? "hidden" : "";
  $("#panel-toggle").hidden = isDash || !matchMedia("(max-width: 1000px)").matches;
  $("#tb-title").textContent = isDash ? "Dashboard" : view.kind === "post" ? `News: ${currentDoc()?.title || "New post"}` : view.kind === "site" ? "Site settings" : PAGE_NAMES[view.key];
  if (isDash) { renderDashboard(); return; }
  S.tab = view.kind === "page" && view.key !== "news" ? S.tab : "edit";
  if (view.kind !== "page" && S.tab === "sections") S.tab = "edit";
  await ensureMediaURLs();
  renderPanel();
  renderPreview({ keepScroll: false });
  requestAnimationFrame(fitFrame);
}

// ---------------- dashboard ----------------
async function renderDashboard() {
  const root = $("#dashboard");
  const drafts = S.data.news.filter((p) => p.draft);
  const statusKind = S.dirty ? "dirty" : S.draftExists ? "draft" : "";
  const statusText = S.dirty ? "You have unsaved changes." : S.draftExists ? "A saved draft is waiting to be published." : "Everything is published. The live site is up to date.";
  root.innerHTML = "";
  root.append(
    h("div", { class: "dash-head" },
      h("div", {}, h("h1", {}, `Hi${S.user?.login ? ", " + S.user.login : ""}!`), h("p", { class: "muted" }, "Pick a page to edit. Changes stay in a draft until you publish.")),
      h("a", { class: "btn btn-ghost", href: CFG.siteUrl || "/", target: "_blank", rel: "noopener" }, "View live site ↗")),
    h("div", { class: "dash-grid" },
      h("section", { class: "card c-8" }, h("h2", {}, "Edit a page"),
        h("div", { class: "tiles" },
          ...PAGE_KEYS.map((k) => h("button", { class: "tile", type: "button", onclick: () => openView({ kind: "page", key: k }) }, h("b", {}, PAGE_NAMES[k]), h("span", {}, PAGE_PATHS[k]))),
          h("button", { class: "tile", type: "button", onclick: () => openView({ kind: "site" }) }, h("b", {}, "Site settings"), h("span", {}, "Name, logo, email, contact form")))),
      h("section", { class: "card c-4" }, h("h2", {}, "Status"),
        h("div", { class: "big-status" }, h("span", { class: `dot ${statusKind}` }), h("p", { style: "margin:0" }, statusText)),
        h("div", { class: "img-actions", style: "margin-top:1rem" },
          S.dirty ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => saveDraft() }, "Save draft") : null,
          S.dirty || S.draftExists ? h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: publish }, "Publish now") : null)),
      h("section", { class: "card c-6" }, h("h2", {}, "News", h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: newPost }, "+ New post")),
        h("div", { class: "rows" },
          ...(S.data.news.length ? [...S.data.news].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6).map((p) =>
            h("div", {}, h("button", { class: "link", type: "button", onclick: () => openView({ kind: "post", slug: p.slug }) }, p.title || "Untitled post"),
              h("span", { class: "muted" }, p.draft ? h("span", { class: "badge" }, "Draft") : fmtDate(p.date)))) : [h("p", { class: "empty-note" }, "No posts yet.")])),
        drafts.length ? h("p", { class: "f-desc", style: "margin-top:.6rem" }, `${drafts.length} draft post${drafts.length > 1 ? "s" : ""} hidden from the site.`) : null),
      h("section", { class: "card c-6" }, h("h2", {}, "Recent updates"), h("div", { class: "rows", id: "recent" }, h("p", { class: "empty-note" }, "Loading…"))),
      h("section", { class: "card c-12" }, h("h2", {}, "Media library", h("span", { class: "muted", style: "font-size:.85rem;font-weight:400" }, `${S.media.length} images`)), h("div", { id: "dash-media" })),
    ),
  );
  await ensureMediaURLs();
  mediaBrowser($("#dash-media"), {});
  try {
    const commits = await gh("GET", `${REPO}/commits?sha=${S.branch}&per_page=6`);
    const box = $("#recent"); if (!box) return;
    box.innerHTML = "";
    for (const c of commits) {
      const msg = c.commit.message.split("\n")[0];
      box.append(h("div", {}, h("span", {}, msg.length > 60 ? msg.slice(0, 57) + "…" : msg), h("span", { class: "muted" }, `${c.commit.author?.name || ""} · ${new Date(c.commit.author?.date).toLocaleDateString()}`)));
    }
  } catch { const box = $("#recent"); if (box) box.innerHTML = '<p class="empty-note">Couldn\'t load recent updates.</p>'; }
}

// ---------------- preview ----------------
let previewTimer = null;
function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(() => renderPreview({ keepScroll: true }), 350); }

function previewHTML() {
  const mediaMap = {};
  for (const [p, u] of Object.entries(S.mediaURLs)) mediaMap[p] = u;
  const v = S.view;
  const editor = v.kind !== "site";
  const r = createRenderer(S.data, { base: "..", editor, mediaMap });
  // base ".." makes /assets/... resolve to the live site's files from /admin/
  if (v.kind === "post") return r.renderPost(currentDoc());
  if (v.kind === "site") return r.renderPage("home");
  return r.renderPage(v.key);
}

function sectionLabels() {
  const doc = currentDoc();
  if (S.view.kind !== "page" || !doc?.sections) return {};
  const out = {};
  doc.sections.forEach((s, i) => { out[i] = blockSchema(S.view.key, s._block)?.label || s._block; });
  return out;
}

function renderPreview({ keepScroll = true } = {}) {
  const frame = $("#frame");
  let y = 0;
  try { y = keepScroll ? frame.contentWindow.scrollY : 0; } catch {}
  const html = previewHTML();
  const inject = `<style>${EDITOR_CSS}</style><script>window.__GS=${JSON.stringify({ labels: sectionLabels(), selected: S.selected, dark: S.previewDark })};<\/script><script>${BRIDGE_JS}<\/script>`;
  frame.onload = () => {
    try {
      frame.contentDocument.documentElement.setAttribute("data-theme", S.previewDark ? "dark" : "light");
      frame.contentWindow.scrollTo(0, y);
    } catch {}
  };
  frame.srcdoc = html.replace("</body>", `${inject}</body>`);
}

const EDITOR_CSS = `
html{scroll-behavior:auto!important}
.js .reveal{opacity:1!important;transform:none!important}
.gs-sec{position:relative;outline:2px solid transparent;outline-offset:-2px;transition:outline-color .15s;cursor:pointer}
.gs-sec:hover{outline-color:rgba(255,122,61,.6)}
.gs-sec.gs-selected{outline:3px solid #ff7a3d}
.gs-sec>.gs-tag{position:absolute;top:10px;left:10px;z-index:30;background:#ff7a3d;color:#1d0d03;font:600 12px/1 Inter,system-ui,sans-serif;padding:6px 9px;border-radius:7px;opacity:0;pointer-events:none;transition:opacity .15s;text-transform:capitalize}
.gs-sec:hover>.gs-tag,.gs-sec.gs-selected>.gs-tag{opacity:1}
.gs-hidden>*:not(.gs-tag){opacity:.38}
.gs-hidden>.gs-tag{opacity:1;background:#56717a;color:#fff}
[data-gs-section=page]{cursor:pointer}
[data-gs-field]{border-radius:4px;cursor:text;outline:1px dashed transparent;outline-offset:3px;transition:outline-color .15s}
[data-gs-field]:hover{outline-color:rgba(0,73,83,.55)}
[data-theme=dark] [data-gs-field]:hover{outline-color:rgba(164,221,237,.6)}
[data-gs-field]:focus{outline:2px solid #ff7a3d;outline-offset:3px}
.gs-isempty::before{content:attr(data-gs-ph);color:#8aa3aa;font-style:italic;pointer-events:none}
[data-gs-image]{cursor:pointer;transition:outline-color .15s;outline:3px solid transparent;outline-offset:-3px}
[data-gs-image]:hover{outline-color:#ff7a3d}
.gs-empty-sec{padding:2.5rem 0;color:#7c959c;font-style:italic;text-transform:capitalize}
.gs-note{color:#7c959c;font-style:italic;padding:0 1.25rem}
.gs-badge{background:#ffe2b8;color:#7a4300;padding:2px 8px;border-radius:999px;font-size:.75rem}
.gs-rtbar{position:absolute;z-index:1000;display:flex;gap:2px;background:#0d2f35;padding:4px;border-radius:9px;box-shadow:0 6px 18px rgba(0,0,0,.25)}
.gs-rtbar button{border:0;background:none;color:#fff;font:600 13px/1 Inter,system-ui,sans-serif;min-width:30px;height:28px;border-radius:6px;cursor:pointer}
.gs-rtbar button:hover{background:rgba(255,255,255,.15)}
`;

// Runs inside the preview iframe.
const BRIDGE_JS = `(function(){
var send=function(m){m.gs=1;parent.postMessage(m,"*")};
var G=window.__GS||{};
document.querySelectorAll("[data-gs-section]").forEach(function(s){
  var i=s.getAttribute("data-gs-section");
  if(s.classList.contains("gs-sec")){var t=document.createElement("span");t.className="gs-tag";t.textContent=(s.classList.contains("gs-hidden")?"Hidden · ":"")+(G.labels&&G.labels[i]||s.getAttribute("data-gs-block")||"section");s.prepend(t)}
});
function mark(i){document.querySelectorAll(".gs-selected").forEach(function(x){x.classList.remove("gs-selected")});if(i==null)return;var el=document.querySelector('.gs-sec[data-gs-section="'+i+'"]');if(el)el.classList.add("gs-selected")}
mark(G.selected);
function emptyState(el){el.classList.toggle("gs-isempty",!el.textContent.trim()&&!el.querySelector("img"))}
var rich=null,bar=null,savedRange=null;
function hideBar(){if(bar){bar.remove();bar=null}}
function showBar(el){hideBar();bar=document.createElement("div");bar.className="gs-rtbar";
  [["B","bold"],["I","italic"],["Link","link"],["• List","insertUnorderedList"],["1. List","insertOrderedList"],["H3","h3"],["¶","p"]].forEach(function(b){
    var btn=document.createElement("button");btn.type="button";btn.textContent=b[0];
    btn.addEventListener("mousedown",function(e){e.preventDefault()});
    btn.addEventListener("click",function(){
      if(b[1]==="link"){var sel=getSelection();savedRange=sel.rangeCount?sel.getRangeAt(0).cloneRange():null;send({type:"askLink"});return}
      if(b[1]==="h3"||b[1]==="p"){document.execCommand("formatBlock",false,b[1])}else{document.execCommand(b[1])}
      el.dispatchEvent(new Event("input",{bubbles:true}));
    });bar.appendChild(btn)});
  document.body.appendChild(bar);var r=el.getBoundingClientRect();bar.style.top=(scrollY+r.top-42)+"px";bar.style.left=(scrollX+r.left)+"px"}
document.querySelectorAll("[data-gs-field]").forEach(function(el){
  var kind=el.getAttribute("data-gs-kind");
  try{el.contentEditable=kind==="rich"?"true":"plaintext-only";if(el.contentEditable!=="plaintext-only"&&kind!=="rich")el.contentEditable="true"}catch(e){el.contentEditable="true"}
  el.spellcheck=true;emptyState(el);
  el.addEventListener("input",function(){emptyState(el);
    var v=kind==="rich"?el.innerHTML:el.innerText.replace(/\\s*\\n\\s*/g," ").replace(/\\u00a0/g," ");
    send({type:"field",path:el.getAttribute("data-gs-field"),kind:kind,value:kind==="rich"?v:v.trim()})});
  el.addEventListener("keydown",function(e){if(kind!=="rich"&&e.key==="Enter"){e.preventDefault();el.blur()}});
  el.addEventListener("paste",function(e){e.preventDefault();var t=(e.clipboardData||window.clipboardData).getData("text/plain");document.execCommand("insertText",false,t)});
  el.addEventListener("focus",function(){var s=el.closest("[data-gs-section]");if(s){send({type:"select",section:s.getAttribute("data-gs-section"),quiet:true});mark(s.getAttribute("data-gs-section"))}if(kind==="rich"){rich=el;showBar(el)}});
  el.addEventListener("blur",function(){setTimeout(function(){if(document.activeElement!==el&&!(bar&&bar.contains(document.activeElement)))hideBar()},150);send({type:"blur"})});
});
window.addEventListener("message",function(e){var d=e.data||{};
  if(d.type==="link"&&rich){rich.focus();if(savedRange){var s=getSelection();s.removeAllRanges();s.addRange(savedRange)}if(d.url)document.execCommand("createLink",false,d.url);rich.dispatchEvent(new Event("input",{bubbles:true}))}
  if(d.type==="mark")mark(d.section);
  if(d.type==="scrollTo"){var el=document.querySelector('[data-gs-section="'+d.section+'"]');if(el)el.scrollIntoView({behavior:"smooth",block:"start"});mark(d.section)}
});
document.addEventListener("click",function(e){
  var img=e.target.closest("[data-gs-image]");
  if(img){e.preventDefault();e.stopImmediatePropagation();var s=img.closest("[data-gs-section]");send({type:"image",path:img.getAttribute("data-gs-image"),section:s&&s.getAttribute("data-gs-section")});return}
  var field=e.target.closest("[data-gs-field]");
  var a=e.target.closest("a");
  if(a){e.preventDefault();if(!field){var href=a.getAttribute("href")||"";if(href.charAt(0)==="#"){var t=document.getElementById(href.slice(1));if(t)t.scrollIntoView({behavior:"smooth"})}else send({type:"nav",href:href})}}
  if(e.target.closest(".gallery-btn"))e.stopImmediatePropagation();
  if(field)return;
  var sec=e.target.closest("[data-gs-section]");
  if(sec){send({type:"select",section:sec.getAttribute("data-gs-section")});mark(sec.getAttribute("data-gs-section"))}
},true);
document.addEventListener("submit",function(e){e.preventDefault();e.stopImmediatePropagation()},true);
})();`;

window.addEventListener("message", async (e) => {
  const frame = $("#frame");
  if (!frame || e.source !== frame.contentWindow || !e.data?.gs) return;
  const d = e.data;
  if (d.type === "field") {
    const doc = currentDoc();
    if (!doc) return;
    const value = d.kind === "rich" ? sanitize(d.value) : d.value;
    setPath(doc, d.path, value);
    markDirty({ preview: false });
    const input = $(`#panel-body [data-path="${CSS.escape(d.path)}"]`);
    if (input && document.activeElement !== input) {
      if (input.classList.contains("rt-area")) input.innerHTML = value; else input.value = value;
    }
    if (S.view.kind === "post" && d.path === "title") $("#tb-title").textContent = `News: ${value || "New post"}`;
  } else if (d.type === "select") {
    const sel = d.section === "page" ? "page" : Number(d.section);
    if (S.selected !== sel) { S.selected = sel; if (S.tab !== "edit" && !d.quiet) S.tab = "edit"; renderPanel(); }
    else if (!d.quiet && S.tab !== "edit") { S.tab = "edit"; renderPanel(); }
    openDrawer(!d.quiet);
  } else if (d.type === "image") {
    if (d.section != null) { S.selected = d.section === "page" ? "page" : Number(d.section); }
    await chooseImageFor(d.path);
  } else if (d.type === "nav") {
    const href = String(d.href).replace(/^\.\./, "");
    const key = Object.entries(PAGE_PATHS).find(([, p]) => p === href)?.[0];
    const post = href.match(/^\/news\/([^/]+)\/$/);
    if (key) openView({ kind: "page", key });
    else if (post && S.data.news.some((p) => p.slug === post[1])) openView({ kind: "post", slug: post[1] });
    else if (/^https?:/.test(href)) toast("Links to other websites open normally on the live site.");
  } else if (d.type === "askLink") {
    const input = h("input", { type: "url", placeholder: "https://…", style: "width:100%;font:inherit;padding:.55rem;border:1.5px solid #d6e5ea;border-radius:8px" });
    setTimeout(() => input.focus(), 50);
    const ok = await dialog({ title: "Add a link", body: h("div", { class: "f" }, h("label", {}, "Web address"), input), actions: [{ label: "Cancel", value: false }, { label: "Add link", value: true, kind: "primary" }] });
    frame.contentWindow.postMessage({ type: "link", url: ok ? input.value.trim() : "" }, "*");
  }
});

// Find the field schema for a path inside the current doc and open the image chooser.
async function chooseImageFor(path) {
  const doc = currentDoc();
  if (!doc) return;
  const field = fieldForPath(path);
  const folder = field?.options?.path || "media/general";
  const choice = await imageChoice(folder, !!getPath(doc, path));
  if (choice === undefined) return;
  setPath(doc, path, choice);
  markDirty({ panel: true });
  if (choice) toast("Photo updated. Tip: add an image description (alt text) in the Edit panel.");
}

async function imageChoice(folder, hasImage) {
  const choice = await dialog({
    title: "Photo",
    body: h("p", {}, "Upload a new photo or pick one you've already added."),
    actions: [
      ...(hasImage ? [{ label: "Remove photo", value: "remove", kind: "danger" }] : []),
      { label: "Cancel", value: null },
      { label: "Media library", value: "library" },
      { label: "Upload new", value: "upload", kind: "primary" },
    ],
  });
  if (choice === "remove") return "";
  if (choice === "upload") { const f = await pickFile(); const p = await uploadImage(f, folder); return p || undefined; }
  if (choice === "library") { const p = await openLibrary({ pick: true, folder }); return p || undefined; }
  return undefined;
}

function fieldForPath(path) {
  const v = S.view;
  const parts = path.split(".");
  let fields;
  if (v.kind === "post") fields = newsSchema().fields;
  else if (v.kind === "site") fields = siteSchema().fields;
  else fields = pageSchema(v.key)?.fields || [];
  let f = null;
  for (let i = 0; i < parts.length; i++) {
    const k = parts[i];
    if (/^\d+$/.test(k)) continue;
    if (k === "sections" && v.kind === "page") {
      const idx = parts[i + 1];
      const sec = currentDoc().sections[idx];
      fields = blockSchema(v.key, sec?._block)?.fields || [];
      i++; continue;
    }
    f = (fields || []).find((x) => x.name === k);
    if (!f) return null;
    fields = f.fields;
  }
  return f;
}

// ---------------- side panel ----------------
function openDrawer(open = true) { if (matchMedia("(max-width: 1000px)").matches) $("#panel").classList.toggle("open", open); }

function renderPanel() {
  $$(".tabs button").forEach((b) => {
    b.classList.toggle("on", b.dataset.tab === S.tab);
    b.hidden = b.dataset.tab === "sections" && !(S.view.kind === "page" && S.view.key !== "news");
  });
  const body = $("#panel-body");
  const scroll = body.scrollTop;
  body.innerHTML = "";
  if (S.tab === "pages") body.append(pagesTab());
  else if (S.tab === "media") { const box = h("div"); body.append(h("div", { class: "p-head" }, h("h2", {}, "Media library")), box); mediaBrowser(box, { wide: false }); }
  else if (S.tab === "sections") body.append(sectionsTab());
  else body.append(editTab());
  body.scrollTop = scroll;
}

function pagesTab() {
  return h("div", {},
    h("div", { class: "p-head" }, h("h2", {}, "Pages")),
    h("p", { class: "p-sub", style: "margin-bottom:.8rem" }, "The website has seven fixed pages. Choose one to edit."),
    h("div", { class: "nav-list" },
      ...PAGE_KEYS.map((k) => h("button", { type: "button", class: S.view.kind === "page" && S.view.key === k ? "on" : "", onclick: () => openView({ kind: "page", key: k }) }, PAGE_NAMES[k], h("span", {}, PAGE_PATHS[k]))),
      h("button", { type: "button", class: S.view.kind === "site" ? "on" : "", onclick: () => openView({ kind: "site" }) }, "Site settings", h("span", {}, "logo, email, form")),
    ));
}

function sectionsTab() {
  const key = S.view.key;
  const doc = currentDoc();
  const secs = doc.sections || (doc.sections = []);
  const wrap = h("div");
  wrap.append(h("div", { class: "p-head" }, h("div", {}, h("h2", {}, "Sections"), h("p", { class: "p-sub" }, "Drag to reorder, or use the arrows. The eye shows or hides a section."))));
  const list = h("div", { class: "list sec-list" });
  secs.forEach((s, i) => {
    const label = blockSchema(key, s._block)?.label || s._block;
    const item = h("div", { class: `item collapsed${S.selected === i ? " selected" : ""}${s.visible === false ? " is-hidden" : ""}`, draggable: "true" },
      h("div", { class: "item-head" },
        h("button", { class: "handle", type: "button", "aria-label": "Drag to reorder", html: ICON.grip }),
        h("button", { class: "item-title", type: "button", onclick: () => { S.selected = i; S.tab = "edit"; renderPanel(); postToFrame({ type: "scrollTo", section: i }); } }, label, s.heading ? h("small", {}, s.heading) : null),
        h("button", { class: `icon-btn eye${s.visible === false ? " off" : ""}`, type: "button", title: s.visible === false ? "Show section" : "Hide section", "aria-label": s.visible === false ? "Show section" : "Hide section", html: s.visible === false ? ICON.eyeOff : ICON.eye, onclick: () => { s.visible = s.visible === false; markDirty({ panel: true }); } }),
        h("button", { class: "icon-btn", type: "button", title: "Move up", "aria-label": "Move up", disabled: i === 0, html: ICON.up, onclick: () => moveItem(secs, i, i - 1, true) }),
        h("button", { class: "icon-btn", type: "button", title: "Move down", "aria-label": "Move down", disabled: i === secs.length - 1, html: ICON.down, onclick: () => moveItem(secs, i, i + 1, true) }),
        h("button", { class: "icon-btn", type: "button", title: "Delete section", "aria-label": "Delete section", html: ICON.del, onclick: async () => {
          if (!(await confirmDlg("Delete this section?", `"${label}" and its content will be removed from the page. Tip: hiding it (the eye button) keeps the content.`, "Delete", true))) return;
          secs.splice(i, 1); S.selected = null; markDirty({ panel: true });
        } }),
      ));
    enableDrag(item, list, i, (from, to) => moveItem(secs, from, to, true));
    list.append(item);
  });
  wrap.append(list);
  const types = blockSchemas(key);
  const sel = h("select", {}, h("option", { value: "" }, "+ Add a section…"), ...types.map((b) => h("option", { value: b.name }, b.label)));
  sel.addEventListener("change", () => {
    if (!sel.value) return;
    const b = blockSchema(key, sel.value);
    const ns = { _block: b.name, visible: true };
    for (const f of b.fields) if (f.name !== "visible") ns[f.name] = defaultFor(f);
    if ("heading" in ns && !ns.heading) ns.heading = b.label;
    const at = typeof S.selected === "number" ? S.selected + 1 : secs.length;
    secs.splice(at, 0, ns);
    S.selected = at; S.tab = "edit";
    markDirty({ panel: true });
    setTimeout(() => postToFrame({ type: "scrollTo", section: at }), 500);
  });
  wrap.append(h("div", { class: "f add-row" }, sel));
  return wrap;
}

function defaultFor(f) {
  if (f.default !== undefined) return f.default;
  if (f.list) return [];
  if (f.type === "boolean") return false;
  if (f.type === "number") return 0;
  if (f.type === "object") return {};
  return "";
}

function moveItem(arr, from, to, isSections = false) {
  if (to < 0 || to >= arr.length || from === to) return;
  const [x] = arr.splice(from, 1);
  arr.splice(to, 0, x);
  if (isSections && typeof S.selected === "number") {
    if (S.selected === from) S.selected = to;
    else if (from < S.selected && to >= S.selected) S.selected--;
    else if (from > S.selected && to <= S.selected) S.selected++;
  }
  markDirty({ panel: true });
}

// HTML5 drag-and-drop for list items (desktop); arrows cover touch screens.
let dragFrom = null, dragList = null;
function enableDrag(item, list, index, onMove) {
  item.addEventListener("dragstart", (e) => {
    if (!e.target.closest || e.target !== item) return;
    dragFrom = index; dragList = list; item.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/plain", String(index)); } catch {}
  });
  item.addEventListener("dragend", () => { item.classList.remove("dragging"); $$(".drop-before,.drop-after").forEach((x) => x.classList.remove("drop-before", "drop-after")); });
  item.addEventListener("dragover", (e) => {
    if (dragList !== list) return;
    e.preventDefault();
    const r = item.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    $$(".drop-before,.drop-after", list).forEach((x) => x.classList.remove("drop-before", "drop-after"));
    item.classList.add(after ? "drop-after" : "drop-before");
  });
  item.addEventListener("drop", (e) => {
    if (dragList !== list || dragFrom == null) return;
    e.preventDefault();
    const r = item.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    let to = index + (after ? 1 : 0);
    if (dragFrom < to) to--;
    const from = dragFrom; dragFrom = null;
    onMove(from, to);
  });
  // only start dragging from the handle
  item.addEventListener("mousedown", (e) => { item.draggable = !!e.target.closest(".handle"); });
}

// Desktop preview: lay the page out at 1280px wide (like a laptop) and scale it to fit.
function fitFrame() {
  const wrap = $("#frame-wrap"), frame = $("#frame");
  if (!wrap || !frame) return;
  if (S.device === "desktop") {
    const W = 1280, cw = wrap.clientWidth, ch = wrap.clientHeight;
    const scale = Math.min(1, cw / W);
    frame.style.width = `${cw / scale}px`;
    frame.style.height = `${ch / scale}px`;
    frame.style.transform = scale < 1 ? `scale(${scale})` : "";
  } else {
    frame.style.width = frame.style.height = frame.style.transform = "";
  }
}

function postToFrame(msg) { try { $("#frame").contentWindow.postMessage(msg, "*"); } catch {} }

// ---------------- edit tab ----------------
function editTab() {
  const v = S.view;
  const wrap = h("div");
  if (v.kind === "site") {
    wrap.append(h("div", { class: "p-head" }, h("div", {}, h("h2", {}, "Site settings"), h("p", { class: "p-sub" }, "Used on every page."))));
    wrap.append(...siteSchema().fields.map((f) => fieldControl(f, S.data.site, f.name)));
    return wrap;
  }
  if (v.kind === "post") return postEditor();
  if (v.key === "news") return newsList();

  const key = v.key, doc = currentDoc(), ps = pageSchema(key);
  if (S.selected == null) {
    wrap.append(h("div", { class: "p-head" }, h("div", {}, h("h2", {}, PAGE_NAMES[key]), h("p", { class: "p-sub" }, "Click anything on the page to edit it."))),
      h("p", { class: "p-hint" }, "✏️ Click text on the page to type over it. 🖼 Click a photo to replace it. Use the Sections tab to reorder, hide, or add sections."));
    const pageFields = ps.fields.filter((f) => ["seo_title", "page_heading", "page_intro"].includes(f.name));
    wrap.append(h("div", { class: "p-group" }, h("h3", {}, "Page settings"), ...pageFields.map((f) => fieldControl(f, doc, f.name))));
    return wrap;
  }
  if (S.selected === "page") {
    wrap.append(h("div", { class: "p-head" }, h("h2", {}, "Page heading"), backBtn()));
    const pageFields = ps.fields.filter((f) => ["page_heading", "page_intro", "seo_title"].includes(f.name));
    wrap.append(...pageFields.map((f) => fieldControl(f, doc, f.name)));
    return wrap;
  }
  const i = S.selected, s = doc.sections[i];
  if (!s) { S.selected = null; return editTab(); }
  const bs = blockSchema(key, s._block);
  wrap.append(h("div", { class: "p-head" },
    h("div", {}, h("h2", {}, bs?.label || s._block), h("p", { class: "p-sub" }, `Section ${i + 1} of ${doc.sections.length}`)),
    backBtn()));
  const showField = bs.fields.find((f) => f.name === "visible");
  if (showField) wrap.append(fieldControl({ ...showField, label: "Show this section on the website", description: "" }, s, `sections.${i}.visible`));
  for (const f of bs.fields) if (f.name !== "visible") wrap.append(fieldControl(f, s, `sections.${i}.${f.name}`));
  for (const listName of SECTION_LISTS[key]?.[s._block] || []) {
    const f = ps.fields.find((x) => x.name === listName);
    if (f) wrap.append(h("div", { class: "p-group" }, fieldControl(f, doc, listName)));
  }
  return wrap;
}
const backBtn = () => h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => { S.selected = null; renderPanel(); postToFrame({ type: "mark", section: null }); } }, "Done");

function newsList() {
  const wrap = h("div", {}, h("div", { class: "p-head" }, h("div", {}, h("h2", {}, "News posts"), h("p", { class: "p-sub" }, "Draft posts are hidden from the site.")),
    h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: newPost }, "+ New post")));
  const rows = h("div", { class: "nav-list" });
  const list = [...S.data.news].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!list.length) rows.append(h("p", { class: "empty-note" }, "No posts yet."));
  for (const p of list) rows.append(h("button", { type: "button", onclick: () => openView({ kind: "post", slug: p.slug }) }, p.title || "Untitled post", h("span", {}, p.draft ? "Draft" : fmtDate(p.date))));
  wrap.append(rows);
  return wrap;
}

function newPost() {
  const slug = `new-${Date.now().toString(36)}`;
  S.data.news.push({ title: "", date: today(), draft: true, description: "", image: "", image_alt: "", body: "", slug, _new: true });
  markDirty({ preview: false });
  openView({ kind: "post", slug });
}

function postEditor() {
  const p = currentDoc();
  const ns = newsSchema();
  const wrap = h("div", {}, h("div", { class: "p-head" }, h("div", {}, h("h2", {}, "News post"), h("p", { class: "p-sub" }, p.draft ? "Draft: hidden from the website" : "Visible on the website")),
    h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => openView({ kind: "page", key: "news" }) }, "All posts")));
  for (const f of ns.fields) {
    if (f.name === "draft") {
      wrap.append(fieldControl({ ...f, label: "Show this post on the website", description: "Turn on, then Publish, to make the post public." }, p, "draft", { invert: true }));
    } else wrap.append(fieldControl(f, p, f.name));
  }
  wrap.append(h("div", { class: "p-group" }, h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: async () => {
    if (!(await confirmDlg("Delete this post?", "It will be removed from the website when you publish.", "Delete post", true))) return;
    if (p._path) S.deleted.add(p._path);
    S.data.news = S.data.news.filter((x) => x !== p);
    markDirty({ preview: false });
    openView({ kind: "page", key: "news" });
  } }, "Delete post")));
  return wrap;
}

// ---------------- field controls (schema-driven) ----------------
function fieldControl(f, parentObj, path, opts = {}) {
  const doc = currentDoc();
  const val = getPath(doc, path);
  const set = (v, o = {}) => { setPath(doc, path, v); markDirty(o); };
  const label = h("label", { class: "f-label", for: `f-${path}` }, f.label || f.name);
  const desc = f.description ? h("p", { class: "f-desc" }, f.description) : null;

  if (f.list && f.type === "object") return objectList(f, path);
  if (f.list && f.type === "string") return stringList(f, path);
  if (f.type === "block") return h("div");

  if (f.type === "boolean") {
    const input = h("input", { type: "checkbox", id: `f-${path}`, "data-path": path });
    input.checked = opts.invert ? !val : val !== false && !!(val ?? f.default);
    input.addEventListener("change", () => { set(opts.invert ? !input.checked : input.checked, { panel: path.endsWith("visible") || opts.invert }); });
    return h("div", { class: "f" }, h("label", { class: "switch" }, input, h("span", { class: "track" }), h("span", {}, f.label || f.name)), desc);
  }
  if (f.type === "rich-text") {
    const area = h("div", { class: "rt-area", contenteditable: "true", id: `f-${path}`, "data-path": path, "data-ph": "Write here…", html: val || "" });
    const cmd = (c, arg) => { area.focus(); document.execCommand(c, false, arg); area.dispatchEvent(new Event("input")); };
    const bar = h("div", { class: "rt-bar" },
      ...[["B", () => cmd("bold")], ["I", () => cmd("italic")], ["Link", async () => {
        const sel = getSelection(); const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
        const input = h("input", { type: "url", placeholder: "https://…", style: "width:100%;font:inherit;padding:.55rem;border:1.5px solid #d6e5ea;border-radius:8px" });
        setTimeout(() => input.focus(), 50);
        const ok = await dialog({ title: "Add a link", body: input, actions: [{ label: "Cancel", value: false }, { label: "Add link", value: true, kind: "primary" }] });
        if (ok && input.value.trim()) { area.focus(); if (range) { sel.removeAllRanges(); sel.addRange(range); } cmd("createLink", input.value.trim()); }
      }], ["• List", () => cmd("insertUnorderedList")], ["1. List", () => cmd("insertOrderedList")], ["H3", () => cmd("formatBlock", "h3")], ["¶", () => cmd("formatBlock", "p")]]
        .map(([t, fn]) => h("button", { type: "button", onmousedown: (e) => e.preventDefault(), onclick: fn }, t)));
    area.addEventListener("input", () => set(sanitize(area.innerHTML)));
    area.addEventListener("paste", (e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); });
    return h("div", { class: "f" }, label, desc, h("div", { class: "rt" }, bar, area));
  }
  if (f.type === "image") {
    const thumb = h("div", { class: "img-thumb", style: val ? `background-image:url("${mediaSrc(val)}")` : "" }, val ? "" : "No photo");
    return h("div", { class: "f" }, label, desc, h("div", { class: "img-field" }, thumb, h("div", { class: "img-actions" },
      h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: async () => { const fl = await pickFile(); const p = await uploadImage(fl, f.options?.path || "media/general"); if (p) set(p, { panel: true }); } }, "Upload"),
      h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: async () => { const p = await openLibrary({ pick: true, folder: f.options?.path }); if (p) set(p, { panel: true }); } }, "Library"),
      val ? h("button", { class: "btn btn-danger btn-sm", type: "button", onclick: () => set("", { panel: true }) }, "Remove") : null)));
  }
  let input;
  if (f.type === "text") {
    input = h("textarea", { id: `f-${path}`, rows: 3, "data-path": path });
    input.value = val ?? "";
  } else if (f.type === "select") {
    input = h("select", { id: `f-${path}`, "data-path": path }, ...(f.options?.values || []).map((o) => {
      const value = typeof o === "object" ? o.value : o, text = typeof o === "object" ? o.label : o;
      return h("option", { value, selected: value === val }, text);
    }));
  } else {
    const type = f.type === "number" ? "number" : f.type === "date" ? "date" : "text";
    input = h("input", { type, id: `f-${path}`, "data-path": path });
    input.value = val ?? "";
  }
  const evt = f.type === "select" || f.type === "date" ? "change" : "input";
  input.addEventListener(evt, () => {
    let v = input.value;
    if (f.type === "number") v = v === "" ? 0 : Number(v);
    set(v, { panel: f.type === "select" });
  });
  return h("div", { class: "f" }, label, desc, input);
}

function stringList(f, path) {
  const doc = currentDoc();
  let arr = getPath(doc, path);
  if (!Array.isArray(arr)) { arr = []; setPath(doc, path, arr); }
  const box = h("div", { class: "str-list" });
  arr.forEach((v, i) => {
    const input = h("input", { type: "text", value: v, "data-path": `${path}.${i}`, oninput: (e) => { arr[i] = e.target.value; markDirty(); } });
    box.append(h("div", { class: "str-row" }, input,
      h("button", { class: "icon-btn", type: "button", "aria-label": "Move up", disabled: i === 0, html: ICON.up, onclick: () => moveItem(arr, i, i - 1) }),
      h("button", { class: "icon-btn", type: "button", "aria-label": "Remove", html: ICON.del, onclick: () => { arr.splice(i, 1); markDirty({ panel: true }); } })));
  });
  return h("div", { class: "f" }, h("span", { class: "f-label" }, f.label || f.name), f.description ? h("p", { class: "f-desc" }, f.description) : null, box,
    h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => { arr.push(""); markDirty({ panel: true }); } }, "+ Add"));
}

const openItems = new Set();
function summaryFor(f, item, i) {
  const tpl = f.list?.collapsible?.summary || "{index}";
  const text = tpl.replace(/\{(\w+)\}/g, (_, k) => (k === "index" ? String(i + 1) : item?.[k] ?? "")).replace(/\s+—\s*$/, "").trim();
  return text && text !== "—" ? text : `Item ${i + 1}`;
}

function objectList(f, path) {
  const doc = currentDoc();
  let arr = getPath(doc, path);
  if (!Array.isArray(arr)) { arr = []; setPath(doc, path, arr); }
  const list = h("div", { class: "list" });
  arr.forEach((item, i) => {
    const key = `${S.view.key || S.view.slug}:${path}.${i}`;
    const open = openItems.has(key);
    const hiddenItem = item && item.visible === false;
    const el = h("div", { class: `item${open ? "" : " collapsed"}`, draggable: "true" },
      h("div", { class: "item-head" },
        h("button", { class: "handle", type: "button", "aria-label": "Drag to reorder", html: ICON.grip }),
        h("button", { class: "item-title", type: "button", "aria-expanded": String(open), onclick: () => { open ? openItems.delete(key) : openItems.add(key); renderPanel(); } },
          summaryFor(f, item, i), hiddenItem ? h("small", {}, "hidden") : null),
        h("button", { class: "icon-btn", type: "button", title: "Move up", "aria-label": "Move up", disabled: i === 0, html: ICON.up, onclick: () => moveItem(arr, i, i - 1) }),
        h("button", { class: "icon-btn", type: "button", title: "Move down", "aria-label": "Move down", disabled: i === arr.length - 1, html: ICON.down, onclick: () => moveItem(arr, i, i + 1) }),
        h("button", { class: "icon-btn", type: "button", title: "Remove", "aria-label": "Remove", html: ICON.del, onclick: async () => {
          if (!(await confirmDlg("Remove this item?", `"${summaryFor(f, item, i)}" will be removed.`, "Remove", true))) return;
          arr.splice(i, 1); markDirty({ panel: true });
        } })),
      open ? h("div", { class: "item-body" }, ...f.fields.map((sf) => fieldControl(sf, item, `${path}.${i}.${sf.name}`))) : null);
    enableDrag(el, list, i, (from, to) => moveItem(arr, from, to));
    list.append(el);
  });
  const add = h("button", { class: "btn btn-ghost btn-sm add-row", type: "button", onclick: () => {
    const o = {};
    for (const sf of f.fields) o[sf.name] = sf.type === "boolean" && sf.name === "visible" ? true : defaultFor(sf);
    arr.push(o);
    openItems.add(`${S.view.key || S.view.slug}:${path}.${arr.length - 1}`);
    markDirty({ panel: true });
  } }, `+ Add ${singular(f.label || "item")}`);
  return h("div", { class: "f" }, h("span", { class: "f-label" }, f.label || f.name), f.description ? h("p", { class: "f-desc" }, f.description) : null, list, add);
}
const singular = (s) => s.toLowerCase().replace(/ies$/, "y").replace(/s$/, "").replace(/\(.*\)/, "").trim();

// ---------------------------------------------------------------------------
// App wiring
// ---------------------------------------------------------------------------
function wireApp() {
  $("#go-dashboard").onclick = () => openView({ kind: "dashboard" });
  $("#btn-save").onclick = () => saveDraft();
  $("#btn-publish").onclick = publish;
  $$(".tabs button").forEach((b) => (b.onclick = () => { S.tab = b.dataset.tab; renderPanel(); }));
  $$("[data-device]").forEach((b) => (b.onclick = () => {
    S.device = b.dataset.device;
    $$("[data-device]").forEach((x) => x.classList.toggle("on", x === b));
    $("#frame-wrap").className = `frame-wrap ${S.device}`;
    fitFrame();
  }));
  new ResizeObserver(fitFrame).observe($("#frame-wrap"));
  $("#frame-wrap").className = `frame-wrap ${S.device}`;
  $("#preview-theme").onclick = () => {
    S.previewDark = !S.previewDark;
    $("#preview-theme").classList.toggle("on", S.previewDark);
    try { $("#frame").contentDocument.documentElement.setAttribute("data-theme", S.previewDark ? "dark" : "light"); } catch {}
  };
  const menu = $("#menu"), mbtn = $("#btn-menu");
  mbtn.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; mbtn.setAttribute("aria-expanded", String(!menu.hidden)); };
  document.addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target)) { menu.hidden = true; mbtn.setAttribute("aria-expanded", "false"); } });
  menu.onclick = async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    menu.hidden = true;
    if (act === "dashboard") openView({ kind: "dashboard" });
    if (act === "discard") discardDraft();
    if (act === "signout") {
      if (S.dirty && !(await confirmDlg("Sign out?", "You have unsaved changes. They're kept on this device and you can restore them next time.", "Sign out"))) return;
      autosave(); signOut();
    }
  };
  $("#menu-live").href = CFG.siteUrl || "/";
  $("#panel-toggle").onclick = () => $("#panel").classList.toggle("open");
  matchMedia("(max-width: 1000px)").addEventListener("change", (m) => { $("#panel-toggle").hidden = !m.matches || S.view.kind === "dashboard"; });
  window.addEventListener("beforeunload", (e) => { if (S.dirty) { autosave(); e.preventDefault(); e.returnValue = ""; } });
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveDraft(); }
  });
}

async function startApp() {
  $("#login").hidden = true;
  $("#app").hidden = false;
  $("#dashboard").hidden = false;
  $("#dashboard").innerHTML = '<div class="spinner" aria-label="Loading"></div>';
  $("#menu-user").textContent = S.user?.login ? `Signed in as ${S.user.login}` : "Signed in";
  if (S.user?.avatar_url) $("#avatar-img").src = S.user.avatar_url;
  try {
    await loadContent();
  } catch (e) {
    toast(`Couldn't load the website content: ${e.message}`, "error", 10000);
    if (e.status === 401) { store.del(TOKEN_KEY); showLogin("Your token expired or was revoked. Please sign in again."); }
    return;
  }
  await openView({ kind: "dashboard" });
}

// boot
wireApp();
const saved = store.get(TOKEN_KEY);
if (saved) {
  TOKEN = saved;
  gh("GET", "/user").then((u) => { S.user = u; }).catch(() => {}).finally(() => startApp().catch(() => showLogin()));
} else showLogin();
