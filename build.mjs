// Gearshift Robotics static site builder.
// Reads the JSON files in /content (edited through Pages CMS) and writes plain HTML to /_site.
// No dependencies: run with `node build.mjs`. GitHub Actions runs this on every push.

import fs from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(ROOT, "_site");
const BASE = (process.env.BASE_PATH || "").replace(/\/$/, "");
const BUILD_ID = Date.now().toString(36);

// ---------- helpers ----------
const readJSON = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const has = (s) => typeof s === "string" ? s.replace(/<[^>]*>/g, "").trim() !== "" || /<img/i.test(s) : s != null && s !== "";
const url = (p) => {
  if (!p) return "";
  if (/^(https?:|mailto:|tel:|#)/.test(p)) return p;
  return BASE + (p.startsWith("/") ? p : "/" + p);
};
// Rich text from the CMS may contain root-relative image paths; prefix them with the base path.
const rich = (html) => (html || "").replace(/(src|href)="\/(?!\/)/g, `$1="${BASE}/`);
const blockOn = (page, name) => (page.sections || []).some((s) => s && s._block === name && s.visible !== false);
const visible = (sections) => (sections || []).filter((s) => s && s.visible !== false);
const fmtDate = (d) => {
  if (!d) return "";
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const date = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : new Date(d);
  if (isNaN(date)) return esc(d);
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
};
const byDateDesc = (a, b) => String(b.date || "").localeCompare(String(a.date || ""));

const GEAR = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.4 2.5-1c.5.4 1.1.8 1.7 1l.4 2.7h4l.4-2.7c.6-.2 1.2-.6 1.7-1l2.5 1 2-3.4L19.4 13ZM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" transform="translate(-1 0)"/></svg>`;

function img(src, alt, { cls = "", label = "Photo coming soon", eager = false } = {}) {
  if (src) {
    return `<img class="${cls}" src="${esc(url(src))}" alt="${esc(alt || "")}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
  }
  return `<div class="ph ${cls}" role="img" aria-label="${esc(label)}">${GEAR}<span>${esc(label)}</span></div>`;
}

const absUrl = (p) => (site.site_url ? site.site_url.replace(/\/$/, "") + p : url(p));
const button = (href, label, kind = "primary") =>
  label ? `<a class="btn btn-${kind}" href="${esc(url(href))}">${esc(label)}</a>` : "";
const textLink = (href, label) =>
  label ? `<a class="text-link" href="${esc(url(href))}">${esc(label)} <span aria-hidden="true">→</span></a>` : "";
const empty = (msg) => `<p class="empty">${esc(msg)}</p>`;

// ---------- content ----------
const site = readJSON("content/site.json");
const pages = {
  home: readJSON("content/home.json"),
  about: readJSON("content/about.json"),
  team: readJSON("content/team.json"),
  biobuzz: readJSON("content/biobuzz.json"),
  outreach: readJSON("content/outreach.json"),
  contact: readJSON("content/contact.json"),
};
const newsDir = path.join(ROOT, "content/news");
const news = fs.existsSync(newsDir)
  ? fs.readdirSync(newsDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => ({ ...readJSON(`content/news/${f}`), slug: f.replace(/\.json$/, "") }))
      .filter((p) => p.draft !== true) // drafts never reach the public site
      .sort(byDateDesc)
  : [];
const outreachEvents = [...(pages.outreach.events || [])].filter((e) => e.visible !== false);
const members = (pages.team.members || []).filter((m) => m.visible !== false);

const DEPARTMENTS = [
  ["leadership", "Leadership"],
  ["project", "Project Management"],
  ["hardware", "Hardware Team"],
  ["software", "Software Team"],
  ["mechanical", "Mechanical Engineering"],
  ["programming", "Programming"],
  ["cad", "CAD and Design"],
  ["electrical", "Electrical"],
  ["documentation", "Documentation"],
  ["outreach", "Outreach"],
  ["business", "Business and Sponsorship"],
  ["unassigned", "More team members"],
];

const NAV = [
  ["home", "/", "Home"],
  ["about", "/about/", "About Us"],
  ["team", "/team/", "Our Team"],
  ["biobuzz", "/biobuzz/", "BIOBUZZ 2027"],
  ["outreach", "/outreach/", "Outreach"],
  ["news", "/news/", "News"],
  ["contact", "/contact/", "Contact"],
];
const JOIN_HREF = "/contact/#join";

// ---------- layout ----------
function layout({ key, title, description, body, pathName, head = "", noindex = false }) {
  const desc = description || site.description;
  const canonical = site.site_url ? site.site_url.replace(/\/$/, "") + pathName : "";
  const nav = NAV.map(
    ([k, href, label]) =>
      `<li><a href="${url(href)}"${k === key ? ' aria-current="page"' : ""}>${esc(label)}</a></li>`
  ).join("");
  const social = (site.social || [])
    .filter((s) => s.url)
    .map((s) => `<li><a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.platform || s.url)}</a></li>`)
    .join("");
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ""}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">` : ""}
<meta property="og:image" content="${esc(absUrl("/assets/img/social-preview.png"))}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
${noindex ? '<meta name="robots" content="noindex">' : ""}
${site.site_url && news.length ? `<link rel="alternate" type="application/rss+xml" title="${esc(site.team_name)} news" href="${url("/news/feed.xml")}">` : ""}
${head}
<meta name="theme-color" content="#004953">
<link rel="icon" href="${url("/assets/img/favicon.png")}" type="image/png">
<script>(function(){var t;try{t=localStorage.getItem("gs-theme")}catch(e){}if(t!=="light"&&t!=="dark"){t=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-theme",t)})();</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&display=swap">
<link rel="stylesheet" href="${url("/assets/css/style.css")}?v=${BUILD_ID}">
<script src="${url("/assets/js/main.js")}?v=${BUILD_ID}" defer></script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="container header-inner">
    <a class="brand" href="${url("/")}">
      <img src="${esc(url(site.logo))}" alt="" width="46" height="40">
      <span class="brand-text"><span class="brand-name">${esc(site.team_name)}</span><span class="brand-num">FTC ${esc(site.team_number)}</span></span>
    </a>
    <nav class="site-nav" id="site-nav" aria-label="Main">
      <ul>${nav}</ul>
      <a class="btn btn-primary btn-sm nav-join" href="${url(JOIN_HREF)}">${esc(site.recruit_label || "Join the team")}</a>
    </nav>
    <div class="header-actions">
      <button class="icon-btn theme-toggle" type="button" aria-label="Switch to dark mode">
        <svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.7 14.6A8.5 8.5 0 0 1 9.4 3.3a8.5 8.5 0 1 0 11.3 11.3Z"/></svg>
        <svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></g></svg>
      </button>
      <button class="icon-btn nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav" aria-label="Open menu">
        <span class="bars" aria-hidden="true"><span></span><span></span><span></span></span>
      </button>
    </div>
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="site-footer">
  <div class="container footer-grid">
    <div class="footer-brand">
      <a class="brand" href="${url("/")}">
        <img src="${esc(url(site.logo))}" alt="" width="46" height="40">
        <span class="brand-text"><span class="brand-name">${esc(site.team_name)}</span><span class="brand-num">FTC Team ${esc(site.team_number)}</span></span>
      </a>
      <p>${esc(site.school)}<br>${esc(site.location)}</p>
      ${site.email ? `<p><a href="mailto:${esc(site.email)}">${esc(site.email)}</a></p>` : ""}
    </div>
    <div>
      <h2 class="footer-h">Explore</h2>
      <ul class="footer-links">${NAV.map(([, href, label]) => `<li><a href="${url(href)}">${esc(label)}</a></li>`).join("")}</ul>
    </div>
    <div>
      <h2 class="footer-h">Follow us</h2>
      ${social ? `<ul class="footer-links">${social}</ul>` : `<p class="muted">Social links coming soon.</p>`}
      <a class="btn btn-primary btn-sm" href="${url(JOIN_HREF)}">${esc(site.recruit_label || "Join the team")}</a>
    </div>
  </div>
  <div class="container footer-bottom">
    <p>© ${year} ${esc(site.team_name)} · FTC Team ${esc(site.team_number)}</p>
    ${site.copyright_note ? `<p class="muted">${esc(site.copyright_note)}</p>` : ""}
  </div>
</footer>
${lightboxMarkup()}
</body>
</html>
`;
}

function lightboxMarkup() {
  return `<dialog class="lightbox" aria-label="Image viewer">
  <button class="icon-btn lightbox-close" type="button" aria-label="Close">✕</button>
  <figure><img alt=""><figcaption></figcaption></figure>
</dialog>`;
}

const pageHero = (page, eyebrow) => `
<section class="page-hero">
  <div class="container">
    ${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p>` : ""}
    <h1>${esc(page.page_heading)}</h1>
    ${page.page_intro ? `<p class="lead">${esc(page.page_intro)}</p>` : ""}
  </div>
</section>`;

const sectionWrap = (inner, { id = "", tone = "", cls = "" } = {}) =>
  `<section class="section ${tone ? "tone-" + tone : ""} ${cls}"${id ? ` id="${id}"` : ""}><div class="container reveal">${inner}</div></section>`;

const sectionHead = (heading, intro) =>
  `<div class="section-head"><h2>${esc(heading)}</h2>${intro ? `<p class="section-intro">${esc(intro)}</p>` : ""}</div>`;

// ---------- shared components ----------
function memberCard(m, { compact = false } = {}) {
  const name = m.name || "Team member";
  return `<article class="card member${m.name ? "" : " is-placeholder"}">
    ${m.photo
      ? img(m.photo, m.photo_alt || `Photo of ${m.name}`, { cls: "member-photo" })
      : `<div class="member-avatar" aria-hidden="true"><span>${esc((m.name || "?").trim()[0] || "?")}</span></div>`}
    <div class="card-body">
      <h3 class="card-title">${esc(name)}</h3>
      <p class="member-role">${esc(m.role || "Role coming soon")}</p>
      ${!compact && m.description ? `<p class="member-desc">${esc(m.description)}</p>` : ""}
    </div>
  </article>`;
}

function newsCard(p) {
  return `<article class="card news-card">
    ${p.image ? `<a class="card-media" href="${url(`/news/${p.slug}/`)}" tabindex="-1" aria-hidden="true">${img(p.image, "")}</a>` : ""}
    <div class="card-body">
      <p class="meta"><time datetime="${esc(p.date)}">${fmtDate(p.date)}</time></p>
      <h3 class="card-title"><a href="${url(`/news/${p.slug}/`)}">${esc(p.title)}</a></h3>
      ${p.description ? `<p>${esc(p.description)}</p>` : ""}
      ${textLink(`/news/${p.slug}/`, "Read more")}
    </div>
  </article>`;
}

function eventCard(e) {
  return `<article class="card event-card">
    ${img(e.image, e.image_alt, { cls: "card-img", label: "Photo coming soon" })}
    <div class="card-body">
      <p class="meta">${e.date ? `<time datetime="${esc(e.date)}">${fmtDate(e.date)}</time>` : ""}${e.date && e.location ? " · " : ""}${esc(e.location || "")}</p>
      <h3 class="card-title">${esc(e.title || "Outreach event")}</h3>
      ${has(e.description) ? `<div class="prose">${rich(e.description)}</div>` : ""}
    </div>
  </article>`;
}

function gallery(items, name) {
  const list = (items || []).filter((g) => g.image);
  if (!list.length) return "";
  return `<ul class="gallery" data-gallery="${esc(name)}">${list
    .map(
      (g) => `<li><figure>
      <button class="gallery-btn" type="button" data-full="${esc(url(g.image))}" data-caption="${esc(g.caption || "")}" aria-label="View larger: ${esc(g.alt || g.caption || "photo")}">
        ${img(g.image, g.alt)}
      </button>
      ${g.caption ? `<figcaption>${esc(g.caption)}</figcaption>` : ""}
    </figure></li>`
    )
    .join("")}</ul>`;
}

function recruitBand(s) {
  return `<section class="section recruit-band"><div class="container reveal recruit-inner">
    <div><h2>${esc(s.heading)}</h2>${has(s.body) ? `<div class="prose">${rich(s.body)}</div>` : ""}</div>
    ${button(JOIN_HREF, s.button_label || "Learn about joining")}
  </div></section>`;
}

// ---------- page renderers ----------
const HOME = {
  hero: (s) => `
<section class="hero">
  <div class="container hero-grid">
    <div class="hero-copy">
      <img class="hero-logo" src="${esc(url(site.logo))}" alt="${esc(site.logo_alt)}" width="84" height="73">
      ${s.eyebrow ? `<p class="eyebrow">${esc(s.eyebrow)}</p>` : ""}
      <h1>${esc(s.heading || site.team_name)}</h1>
      ${site.tagline ? `<p class="tagline">${esc(site.tagline)}</p>` : ""}
      ${s.intro ? `<p class="lead">${esc(s.intro)}</p>` : ""}
      <div class="btn-row">${button("/about/", s.primary_label, "primary")}${button("/biobuzz/", s.secondary_label, "secondary")}</div>
    </div>
    <div class="hero-media">${img(s.image, s.image_alt, { cls: "hero-img", label: "Team photo coming soon", eager: true })}</div>
  </div>
</section>`,
  facts: (s) => {
    const items = (s.items || []).filter((f) => f.value);
    if (!items.length) return "";
    return `<section class="facts" aria-label="${esc(s.heading || "At a glance")}"><div class="container">
      <dl class="facts-grid">${items.map((f) => `<div class="fact"><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join("")}</dl>
    </div></section>`;
  },
  about: (s) =>
    sectionWrap(`<div class="split">
      <div><p class="eyebrow">About</p><h2>${esc(s.heading)}</h2></div>
      <div><div class="prose">${rich(s.body)}</div>${textLink("/about/", s.link_label)}</div>
    </div>`),
  season: (s) =>
    sectionWrap(
      `<div class="split split-media">
      <div>
        <p class="eyebrow">${esc(site.season_years)} season</p>
        <h2>${esc(s.heading)}</h2>
        <div class="prose">${rich(s.body)}</div>
        ${has(s.engineering_intro) ? `<div class="prose">${rich(s.engineering_intro)}</div>` : ""}
        ${button("/biobuzz/", s.link_label, "secondary")}
      </div>
      ${img(s.image, s.image_alt, { cls: "media-img", label: "Robot photo coming soon" })}
    </div>`,
      { tone: "primary" }
    ),
  team_preview: (s) => {
    const named = members.filter((m) => m.name).slice(0, s.count || 4);
    return sectionWrap(
      `${sectionHead(s.heading, s.intro)}
      ${named.length ? `<div class="grid grid-4">${named.map((m) => memberCard(m, { compact: true })).join("")}</div>` : empty("Team profiles are coming soon.")}
      ${textLink("/team/", s.link_label)}`
    );
  },
  engineering: (s) =>
    sectionWrap(
      `${sectionHead(s.heading, s.intro)}
      <div class="grid grid-4">${(s.items || [])
        .map(
          (it, i) => `<article class="card eng-card">
          ${img(it.image, it.image_alt, { cls: "card-img", label: "Photo coming soon" })}
          <div class="card-body"><p class="eng-num">0${i + 1}</p><h3 class="card-title">${esc(it.title)}</h3><p>${esc(it.body)}</p></div>
        </article>`
        )
        .join("")}</div>`,
      { tone: "subtle" }
    ),
  outreach_preview: (s) => {
    const list = [...outreachEvents].sort(byDateDesc).slice(0, s.count || 3);
    return sectionWrap(
      `${sectionHead(s.heading, s.intro)}
      ${list.length ? `<div class="grid grid-3">${list.map(eventCard).join("")}</div>` : empty("Our outreach events will be posted here.")}
      ${textLink("/outreach/", s.link_label)}`
    );
  },
  news_preview: (s) => {
    const list = news.slice(0, s.count || 3);
    return sectionWrap(
      `${sectionHead(s.heading)}
      ${list.length ? `<div class="grid grid-3">${list.map(newsCard).join("")}</div>` : empty("No announcements yet. Check back soon.")}
      ${textLink("/news/", s.link_label)}`,
      { tone: "subtle" }
    );
  },
  recruit: recruitBand,
};

const ABOUT = {
  story: (s) =>
    has(s.body)
      ? sectionWrap(`<div class="split ${s.image ? "split-media" : ""}">
        <div><h2>${esc(s.heading)}</h2><div class="prose">${rich(s.body)}</div></div>
        ${s.image ? img(s.image, s.image_alt, { cls: "media-img" }) : ""}
      </div>`)
      : "", // stays hidden until the team writes its story
  mission: (s) =>
    sectionWrap(
      `<p class="eyebrow">${esc(s.heading)}</p>
      <p class="mission">${esc(s.statement)}</p>
      ${s.supporting ? `<p class="lead mission-sub">${esc(s.supporting)}</p>` : ""}`,
      { tone: "primary", cls: "mission-section" }
    ),
  values: (s) =>
    sectionWrap(
      `${sectionHead(s.heading)}
      <div class="grid grid-3 values">${(s.items || [])
        .map((v) => `<article class="value"><h3>${esc(v.title)}</h3>${v.description ? `<p>${esc(v.description)}</p>` : ""}</article>`)
        .join("")}</div>`
    ),
  ftc: (s) =>
    sectionWrap(
      `<div class="split">
        <div><p class="eyebrow">The program</p><h2>${esc(s.heading)}</h2></div>
        <div><div class="prose">${rich(s.body)}</div>${s.link_url ? `<a class="text-link" href="${esc(s.link_url)}" rel="noopener" target="_blank">${esc(s.link_label || "Learn more")} <span aria-hidden="true">↗</span></a>` : ""}</div>
      </div>`,
      { tone: "subtle" }
    ),
  recruit: recruitBand,
};

const TEAM = {
  members: (s) => {
    const groups = DEPARTMENTS.map(([id, label]) => [label, members.filter((m) => (m.department || "unassigned") === id)]).filter(
      ([, list]) => list.length
    );
    const showGroupHeads = !(groups.length === 1 && groups[0][0] === "More team members");
    return sectionWrap(
      `${sectionHead(s.heading, s.intro)}
      ${
        groups.length
          ? groups
              .map(
                ([label, list]) => `<div class="dept">
            ${showGroupHeads ? `<h3 class="dept-h">${esc(label)}</h3>` : ""}
            <div class="grid grid-4">${list.map((m) => memberCard(m)).join("")}</div>
          </div>`
              )
              .join("")
          : empty("Team profiles are coming soon.")
      }`
    );
  },
  mentors: (s) => {
    const list = (pages.team.mentors || []).filter((m) => m.visible !== false);
    return sectionWrap(
      `${sectionHead(s.heading, s.intro)}
      ${
        list.length
          ? `<div class="grid grid-4">${list
              .map((m) => memberCard({ ...m, name: m.name || "Name coming soon" }))
              .join("")}</div>`
          : empty("Coach and mentor profiles are coming soon.")
      }`,
      { tone: "subtle" }
    );
  },
  recruit: recruitBand,
};

const BIOBUZZ = {
  intro: (s) =>
    sectionWrap(
      `<div class="split split-media">
        <div>
          <h2>${esc(s.heading)}</h2>
          ${has(s.overview) ? `<div class="prose">${rich(s.overview)}</div>` : empty("Our season overview is coming soon.")}
          ${(s.objectives || []).length ? `<h3 class="sub-h">Team objectives</h3><ul class="check-list">${s.objectives.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}
        </div>
        ${img(s.image, s.image_alt, { cls: "media-img", label: "Season graphic coming soon" })}
      </div>`
    ),
  robot: (s) => {
    const specs = [
      ["Drivetrain", s.drivetrain],
      ["Main mechanisms", (s.mechanisms || []).map((m) => m.name).filter(Boolean).join(", ")],
    ].filter(([, v]) => v);
    const photos = (s.photos || []).filter((p) => p.image);
    return sectionWrap(
      `<div class="split split-media">
        <div>
          <p class="eyebrow">${esc(s.heading)}</p>
          <h2>${esc(s.robot_name || "Robot name coming soon")}</h2>
          ${has(s.description) ? `<div class="prose">${rich(s.description)}</div>` : empty("We'll share more about our robot as it comes together.")}
          ${specs.length ? `<dl class="specs">${specs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
        </div>
        ${photos.length ? img(photos[0].image, photos[0].alt, { cls: "media-img" }) : img("", "", { cls: "media-img", label: "Robot photo coming soon" })}
      </div>
      ${(s.mechanisms || []).some((m) => m.name) ? `<h3 class="sub-h">Mechanisms</h3><div class="grid grid-3">${s.mechanisms
        .filter((m) => m.name)
        .map((m) => `<article class="value"><h4>${esc(m.name)}</h4>${has(m.description) ? `<div class="prose">${rich(m.description)}</div>` : ""}</article>`)
        .join("")}</div>` : ""}
      ${(s.design_objectives || []).length ? `<h3 class="sub-h">Design objectives</h3><ul class="check-list">${s.design_objectives.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}
      ${photos.length > 1 ? `<h3 class="sub-h">Robot photos</h3>${gallery(photos.slice(1), "robot")}` : ""}`,
      { tone: "primary" }
    );
  },
  engineering: (s) => {
    const groups = s.groups || [];
    const slug = (t) => "eng-" + String(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return sectionWrap(
      `${sectionHead(s.heading, s.intro)}
      <nav class="chip-nav" aria-label="Engineering topics">${groups.map((g) => `<a class="chip" href="#${slug(g.title)}">${esc(g.title)}</a>`).join("")}</nav>
      ${groups
        .map(
          (g) => `<article class="eng-group" id="${slug(g.title)}">
          <h3>${esc(g.title)}</h3>
          ${has(g.intro) ? `<div class="prose">${rich(g.intro)}</div>` : ""}
          <div class="topics">${(g.topics || [])
            .map(
              (t) => `<section class="topic">
              <h4>${esc(t.title)}</h4>
              ${has(t.body) ? `<div class="prose">${rich(t.body)}</div>` : `<p class="empty small">Documentation coming soon.</p>`}
              ${gallery(t.images, slug(g.title + "-" + t.title))}
            </section>`
            )
            .join("")}</div>
        </article>`
        )
        .join("")}`
    );
  },
  competition: (s) => {
    const list = [...(s.entries || [])].sort(byDateDesc);
    return sectionWrap(
      `${sectionHead(s.heading, s.intro)}
      ${
        list.length
          ? `<div class="stack">${list
              .map(
                (e) => `<article class="card comp-card"><div class="card-body">
              <p class="meta">${e.date ? `<time datetime="${esc(e.date)}">${fmtDate(e.date)}</time>` : ""}</p>
              <h3 class="card-title">${esc(e.title)}</h3>
              ${has(e.summary) ? `<div class="prose">${rich(e.summary)}</div>` : ""}
              ${e.video_url ? `<p>${textLink(e.video_url, "Watch the video")}</p>` : ""}
              ${gallery(e.photos, "comp")}
            </div></article>`
              )
              .join("")}</div>`
          : empty("We'll share our competition experiences here after our first event.")
      }`,
      { tone: "subtle" }
    );
  },
};

const OUTREACH = {
  events: (s) => {
    const list = [...outreachEvents].sort(byDateDesc);
    return sectionWrap(
      `${sectionHead(s.heading, s.intro)}
      ${list.length ? `<div class="grid grid-3">${list.map(eventCard).join("")}</div>` : empty("Our outreach events will be posted here soon.")}`
    );
  },
  gallery: (s) => {
    const g = gallery(pages.outreach.gallery, "outreach");
    return sectionWrap(`${sectionHead(s.heading, s.intro)}${g || empty("Photos coming soon.")}`, { tone: "subtle" });
  },
  recruit: recruitBand,
};

const CONTACT = {
  form: (s) =>
    sectionWrap(`<div class="split contact-split">
      <div>
        <h2>${esc(s.heading)}</h2>
        <form class="contact-form" novalidate data-endpoint="${esc(site.contact_form_endpoint || "")}" data-success="${esc(s.success_message || "Thanks! Your message was sent.")}">
          <div class="field"><label for="cf-name">Name</label><input id="cf-name" name="name" autocomplete="name" required maxlength="100"><p class="field-error" id="cf-name-err"></p></div>
          <div class="field"><label for="cf-email">Email</label><input id="cf-email" name="email" type="email" autocomplete="email" required maxlength="200"><p class="field-error" id="cf-email-err"></p></div>
          <div class="field"><label for="cf-subject">Subject</label><input id="cf-subject" name="subject" required maxlength="150"><p class="field-error" id="cf-subject-err"></p></div>
          <div class="field"><label for="cf-message">Message</label><textarea id="cf-message" name="message" rows="6" required maxlength="5000"></textarea><p class="field-error" id="cf-message-err"></p></div>
          <div class="hp" aria-hidden="true"><label for="cf-company">Leave this empty</label><input id="cf-company" name="_honey" tabindex="-1" autocomplete="off"></div>
          <button class="btn btn-primary" type="submit">Send message</button>
          <p class="form-status" role="status" aria-live="polite"></p>
        </form>
      </div>
      ${blockOn(pages.contact, "info") ? `<aside class="card info-card">${CONTACT_INFO()}</aside>` : ""}
    </div>`),
  // Shown beside the form; only gets its own section if the form is hidden.
  info: () => (blockOn(pages.contact, "form") ? "" : sectionWrap(`<div class="card info-card narrow-card">${CONTACT_INFO()}</div>`)),
  support: (s) => {
    const sponsors = (pages.contact.sponsors || []).filter((x) => x.name && x.visible !== false);
    return sectionWrap(
      `<div class="split">
        <div><p class="eyebrow">Sponsorship</p><h2>${esc(s.heading)}</h2></div>
        <div>
          ${has(s.body) ? `<div class="prose">${rich(s.body)}</div>` : ""}
          <a class="btn btn-secondary" href="#cf-name" data-prefill-subject="Sponsoring Gearshift Robotics">${esc(s.button_label || "Ask about sponsoring")}</a>
        </div>
      </div>
      ${sponsors.length ? `<h3 class="sub-h">${esc(s.sponsors_heading || "Thank you to our sponsors")}</h3>
      <ul class="sponsors">${sponsors.map((sp) => {
        const inner = sp.logo ? img(sp.logo, sp.name) : `<span>${esc(sp.name)}</span>`;
        return `<li>${sp.url ? `<a href="${esc(sp.url)}" rel="noopener" target="_blank">${inner}</a>` : inner}</li>`;
      }).join("")}</ul>` : ""}`,
      { id: "support" }
    );
  },
  recruit: (s) =>
    sectionWrap(
      `<div class="split">
        <div><p class="eyebrow">Recruitment</p><h2>${esc(s.heading)}</h2></div>
        <div>
          ${has(s.body) ? `<div class="prose">${rich(s.body)}</div>` : ""}
          ${has(s.details) ? `<div class="prose">${rich(s.details)}</div>` : ""}
          <a class="btn btn-primary" href="#cf-name" data-prefill-subject="Interested in joining Gearshift Robotics">${esc(s.button_label || "Ask about joining")}</a>
        </div>
      </div>`,
      { id: "join", tone: "primary" }
    ),
};

function CONTACT_INFO() {
  const info = visible(pages.contact.sections).find((s) => s._block === "info");
  const social = (site.social || []).filter((s) => s.url);
  return `<div class="card-body">
    <h2 class="info-h">${esc(info?.heading || "Find us")}</h2>
    <dl class="info-list">
      ${site.email ? `<div><dt>Email</dt><dd><a href="mailto:${esc(site.email)}">${esc(site.email)}</a></dd></div>` : ""}
      <div><dt>School</dt><dd>${esc(site.school)}</dd></div>
      <div><dt>Location</dt><dd>${esc(site.location)}</dd></div>
      <div><dt>Social media</dt><dd>${social.length ? social.map((s) => `<a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.platform || s.url)}</a>`).join("<br>") : "Coming soon"}</dd></div>
    </dl>
  </div>`;
}

function renderSections(sections, renderers) {
  return visible(sections)
    .map((s) => (renderers[s._block] ? renderers[s._block](s) : ""))
    .join("\n");
}

// ---------- write ----------
function write(rel, html) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}
function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.cpSync(src, dest, { recursive: true, filter: (p) => !p.endsWith(".gitkeep") });
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
copyDir(path.join(ROOT, "assets"), path.join(OUT, "assets"));
copyDir(path.join(ROOT, "media"), path.join(OUT, "media"));
fs.writeFileSync(path.join(OUT, ".nojekyll"), "");

const T = (p, fallback) => p.seo_title || fallback;
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SportsTeam",
  name: site.team_name,
  alternateName: `FTC Team ${site.team_number}`,
  sport: "Robotics",
  description: site.description,
  ...(site.site_url ? { url: site.site_url } : {}),
  ...(site.email && /\.[a-z]{2,}$/i.test(site.email) ? { email: site.email } : {}),
  location: { "@type": "Place", name: site.location },
  memberOf: { "@type": "SportsOrganization", name: "FIRST Tech Challenge" },
  sameAs: (site.social || []).map((x) => x.url).filter(Boolean),
};
write("index.html", layout({ key: "home", title: T(pages.home, `${site.team_name} | FTC Team ${site.team_number}`), body: renderSections(pages.home.sections, HOME), pathName: "/",
  head: `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>` }));
write("about/index.html", layout({ key: "about", title: T(pages.about, "About Us"), description: pages.about.page_intro, body: pageHero(pages.about, "About us") + renderSections(pages.about.sections, ABOUT), pathName: "/about/" }));
write("team/index.html", layout({ key: "team", title: T(pages.team, "Our Team"), description: pages.team.page_intro, body: pageHero(pages.team, `FTC Team ${site.team_number}`) + renderSections(pages.team.sections, TEAM), pathName: "/team/" }));
write("biobuzz/index.html", layout({ key: "biobuzz", title: T(pages.biobuzz, "BIOBUZZ 2027"), description: pages.biobuzz.page_intro, body: pageHero(pages.biobuzz, `${site.season_years} season`) + renderSections(pages.biobuzz.sections, BIOBUZZ), pathName: "/biobuzz/" }));
write("outreach/index.html", layout({ key: "outreach", title: T(pages.outreach, "Outreach"), description: pages.outreach.page_intro, body: pageHero(pages.outreach, "Community") + renderSections(pages.outreach.sections, OUTREACH), pathName: "/outreach/" }));
write("contact/index.html", layout({ key: "contact", title: T(pages.contact, "Contact"), description: pages.contact.page_intro, body: pageHero(pages.contact, "Get in touch") + renderSections(pages.contact.sections, CONTACT), pathName: "/contact/" }));

write(
  "news/index.html",
  layout({
    key: "news",
    title: `News | ${site.team_name}`,
    description: `News and announcements from ${site.team_name}.`,
    pathName: "/news/",
    body:
      pageHero({ page_heading: "News", page_intro: "Announcements and updates from our team." }, "Announcements") +
      sectionWrap(news.length ? `<div class="grid grid-3">${news.map(newsCard).join("")}</div>` : empty("No announcements yet. Check back soon.")),
  })
);
for (const p of news) {
  write(
    `news/${p.slug}/index.html`,
    layout({
      key: "news",
      title: `${p.title} | ${site.team_name}`,
      description: p.description,
      pathName: `/news/${p.slug}/`,
      body: `<article class="article">
        <header class="page-hero"><div class="container narrow">
          <p class="eyebrow"><a href="${url("/news/")}">News</a> · <time datetime="${esc(p.date)}">${fmtDate(p.date)}</time></p>
          <h1>${esc(p.title)}</h1>
          ${p.description ? `<p class="lead">${esc(p.description)}</p>` : ""}
        </div></header>
        <div class="section"><div class="container narrow">
          ${p.image ? `<figure class="article-figure">${img(p.image, p.image_alt, { eager: true })}</figure>` : ""}
          <div class="prose">${rich(p.body)}</div>
          <p>${textLink("/news/", "Back to all news")}</p>
        </div></div>
      </article>`,
    })
  );
}

write(
  "404.html",
  layout({
    key: "",
    title: `Page not found | ${site.team_name}`,
    pathName: "/404.html",
    body: `<section class="page-hero"><div class="container"><p class="eyebrow">Error 404</p><h1>We couldn't find that page.</h1><p class="lead">It may have moved. Try the home page instead.</p><div class="btn-row">${button("/", "Go home")}</div></div></section>`,
  })
);

// Private shortcut for admins: yoursite/admin/ opens the Pages CMS dashboard. Not linked anywhere.
write("admin/index.html", `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Admin | ${esc(site.team_name)}</title>
<meta http-equiv="refresh" content="0; url=https://app.pagescms.org"></head>
<body style="font-family:system-ui,sans-serif;padding:2rem"><p>Opening the admin dashboard… <a href="https://app.pagescms.org">Continue to Pages CMS</a></p></body></html>`);

if (site.site_url && news.length) {
  const base = site.site_url.replace(/\/$/, "");
  const x = (v) => esc(v);
  write("news/feed.xml", `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${x(site.team_name)} news</title><link>${base}/news/</link><description>${x(`News from ${site.team_name}, FTC Team ${site.team_number}`)}</description>
${news.slice(0, 20).map((p) => `<item><title>${x(p.title)}</title><link>${base}/news/${p.slug}/</link><guid>${base}/news/${p.slug}/</guid>${p.date ? `<pubDate>${new Date(String(p.date).slice(0, 10) + "T12:00:00Z").toUTCString()}</pubDate>` : ""}<description>${x(p.description || "")}</description></item>`).join("\n")}
</channel></rss>
`);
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
      else if (fs.statSync(file).size > 1.5 * 1024 * 1024) warnings.push(`Large image (${(fs.statSync(file).size / 1048576).toFixed(1)} MB), resize it to load faster: ${val}`);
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
fs.readdirSync(newsDir).filter((f) => f.endsWith(".json")).forEach((f) => walk(readJSON(`content/news/${f}`), `news/${f}`));
if (site.email && !/@[^@\s]+\.[a-z]{2,}$/i.test(site.email)) warnings.push(`Contact email "${site.email}" looks incomplete (missing .org, .com, …)`);
if (!site.contact_form_endpoint) warnings.push("Contact form isn't connected yet (Site settings → Contact form endpoint)");
for (const w of warnings) console.log(process.env.GITHUB_ACTIONS ? `::warning::${w}` : `⚠ ${w}`);

if (site.site_url) {
  const base = site.site_url.replace(/\/$/, "");
  const urls = ["/", "/about/", "/team/", "/biobuzz/", "/outreach/", "/news/", "/contact/", ...news.map((p) => `/news/${p.slug}/`)];
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${base}${u}</loc></url>`).join("\n")}\n</urlset>\n`);
  write("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);
}

console.log(`Built ${7 + news.length} pages into _site/ (base path: "${BASE || "/"}")`);
