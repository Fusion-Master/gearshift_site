// Gearshift Robotics static site builder.
// Reads the JSON files in /content (edited with the visual editor at /admin or Pages CMS)
// and writes plain HTML to /_site. No dependencies: run with `node build.mjs`.
// GitHub Actions runs this on every push to main.

import fs from "node:fs";
import path from "node:path";
import { createRenderer } from "./lib/render.mjs";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(ROOT, "_site");
const BASE = (process.env.BASE_PATH || "").replace(/\/$/, "");
const BUILD_ID = Date.now().toString(36);

const readJSON = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

// ---------- content ----------
const site = readJSON("content/site.json");
const pages = {};
for (const k of ["home", "about", "team", "biobuzz", "outreach", "contact"]) pages[k] = readJSON(`content/${k}.json`);
const newsDir = path.join(ROOT, "content/news");
const allNews = fs.existsSync(newsDir)
  ? fs.readdirSync(newsDir).filter((f) => f.endsWith(".json")).map((f) => ({ ...readJSON(`content/news/${f}`), slug: f.replace(/\.json$/, "") }))
  : [];

// ---------- render ----------
const renderer = createRenderer({ site, pages, news: allNews }, { base: BASE, buildId: BUILD_ID });
const files = renderer.renderAll();

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const copyDir = (src, dest) => {
  if (fs.existsSync(src)) fs.cpSync(src, dest, { recursive: true, filter: (p) => !p.endsWith(".gitkeep") });
};
copyDir(path.join(ROOT, "assets"), path.join(OUT, "assets"));
copyDir(path.join(ROOT, "media"), path.join(OUT, "media"));
copyDir(path.join(ROOT, "admin"), path.join(OUT, "admin")); // the visual editor
copyDir(path.join(ROOT, "lib"), path.join(OUT, "admin", "lib")); // renderer, shared with the editor
fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
for (const [rel, html] of Object.entries(files)) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}

// ---------- content checks (shown in the GitHub Actions log; they never stop the build) ----------
const warnings = [];
function walk(v, where) {
  if (Array.isArray(v)) return v.forEach((item, i) => walk(item, `${where}[${i}]`));
  if (!v || typeof v !== "object") return;
  for (const [k, val] of Object.entries(v)) {
    const here = `${where}.${k}`;
    if (typeof val === "string" && /^\/(media|assets)\//.test(val)) {
      const file = path.join(ROOT, decodeURI(val));
      if (!fs.existsSync(file)) warnings.push(`Missing image: ${val} (used in ${here})`);
      else if (fs.statSync(file).size > 1.5 * 1024 * 1024)
        warnings.push(`Large image (${(fs.statSync(file).size / 1048576).toFixed(1)} MB), resize it to load faster: ${val}`);
      const altKey = ["image_alt", "photo_alt", "alt", "logo_alt"].find((a) => a in v);
      if (altKey && !v[altKey]) warnings.push(`Missing image description (alt text): ${here}`);
    } else if (typeof val === "string" && /src="\/(media|assets)\//.test(val)) {
      for (const m of val.matchAll(/src="(\/(?:media|assets)\/[^"]+)"/g))
        if (!fs.existsSync(path.join(ROOT, decodeURI(m[1])))) warnings.push(`Missing image in text: ${m[1]} (used in ${here})`);
    } else walk(val, here);
  }
}
walk(site, "Site settings");
for (const [k, p] of Object.entries(pages)) walk(p, k);
allNews.forEach((p) => walk(p, `news/${p.slug}`));
if (site.email && !/@[^@\s]+\.[a-z]{2,}$/i.test(site.email)) warnings.push(`Contact email "${site.email}" looks incomplete (missing .org, .com, …)`);
if (!site.web3forms_key && !site.contact_form_endpoint) warnings.push("Contact form isn't connected yet (Site settings → Web3Forms access key)");
for (const w of warnings) console.log(process.env.GITHUB_ACTIONS ? `::warning::${w}` : `⚠ ${w}`);

console.log(`Built ${Object.keys(files).filter((f) => f.endsWith(".html")).length} pages into _site/ (base path: "${BASE || "/"}")`);
