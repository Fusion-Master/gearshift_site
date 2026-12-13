// Gearshift Robotics page renderer.
// Shared by build.mjs (Node, writes the public site) and the visual editor at /admin (browser, live preview).
// Pure functions only: no file system, no network.

export const NAV = [
  ["home", "/", "Home"],
  ["about", "/about/", "About Us"],
  ["team", "/team/", "Our Team"],
  ["biobuzz", "/biobuzz/", "BIOBUZZ 2027"],
  ["outreach", "/outreach/", "Outreach"],
  ["news", "/news/", "News"],
  ["contact", "/contact/", "Contact"],
];

export const PAGE_PATHS = { home: "/", about: "/about/", team: "/team/", biobuzz: "/biobuzz/", outreach: "/outreach/", news: "/news/", contact: "/contact/" };

export const DEPARTMENTS = [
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

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const has = (s) =>
  typeof s === "string" ? s.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim() !== "" || /<img/i.test(s) : s != null && s !== "";
export const slugify = (t) =>
  String(t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
export const byDateDesc = (a, b) => String(b.date || "").localeCompare(String(a.date || ""));
export const fmtDate = (d) => {
  if (!d) return "";
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const date = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : new Date(d);
  if (isNaN(date)) return esc(d);
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
};

const GEAR = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.4 2.5-1c.5.4 1.1.8 1.7 1l.4 2.7h4l.4-2.7c.6-.2 1.2-.6 1.7-1l2.5 1 2-3.4L19.4 13ZM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" transform="translate(-1 0)"/></svg>`;

/**
 * Create a renderer for one version of the site's content.
 * @param data   { site, pages: {home, about, team, biobuzz, outreach, contact}, news: [{...post, slug}] } (news may include drafts)
 * @param opts   { base: "", buildId: "", editor: false, mediaMap: {"/media/x.jpg": "blob:..."} }
 */
export function createRenderer(data, opts = {}) {
  const site = data.site || {};
  const pages = data.pages || {};
  const BASE = (opts.base || "").replace(/\/$/, "");
  const BUILD_ID = opts.buildId || "";
  const ED = !!opts.editor;
  const mediaMap = opts.mediaMap || {};
  const news = (data.news || []).filter((p) => p.draft !== true).sort(byDateDesc); // drafts never reach the public site

  // ---- editor annotations (only output when ED is true) ----
  let cur = ""; // path prefix of the section being rendered, e.g. "sections.3"
  const P = (rel) => (rel.startsWith("/") ? rel.slice(1) : cur ? `${cur}.${rel}` : rel);
  const F_ = (rel, kind = "text") => (ED ? ` data-gs-field="${esc(P(rel))}" data-gs-kind="${kind}"` : "");
  const I_ = (rel) => (ED && rel ? ` data-gs-image="${esc(P(rel))}"` : "");
  const F = F_, I = I_;
  // Text element that is skipped when empty on the public site but stays editable in the editor.
  const T = (tag, cls, value, rel, placeholder = "Click to add text") =>
    value || ED ? `<${tag}${cls ? ` class="${cls}"` : ""}${F(rel)}${ED ? ` data-gs-ph="${esc(placeholder)}"` : ""}>${esc(value || "")}</${tag}>` : "";
  const R = (cls, html, rel, placeholder = "Click to add text") =>
    has(html) || ED ? `<div class="prose${cls ? " " + cls : ""}"${F(rel, "rich")}${ED ? ` data-gs-ph="${esc(placeholder)}"` : ""}>${rich(html)}</div>` : "";

  // ---- helpers ----
  const url = (p) => {
    if (!p) return "";
    if (mediaMap[p]) return mediaMap[p];
    if (/^(https?:|mailto:|tel:|#|blob:|data:)/.test(p)) return p;
    return BASE + (p.startsWith("/") ? p : "/" + p);
  };
  const absUrl = (p) => (site.site_url ? site.site_url.replace(/\/$/, "") + p : url(p));
  // Rich text may contain root-relative image paths; prefix them with the base path (or a preview URL).
  const rich = (html) =>
    (html || "").replace(/(src|href)="(\/(?!\/)[^"]*)"/g, (m, attr, p) => `${attr}="${mediaMap[p] || BASE + p}"`);
  const blockOn = (page, name) => (page.sections || []).some((s) => s && s._block === name && s.visible !== false);
  const visible = (sections) => (sections || []).filter((s) => s && s.visible !== false);

  function img(src, alt, { cls = "", label = "Photo coming soon", eager = false, field = "" } = {}) {
    if (src) {
      return `<img class="${cls}" src="${esc(url(src))}" alt="${esc(alt || "")}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"${I(field)}>`;
    }
    return `<div class="ph ${cls}" role="img" aria-label="${esc(label)}"${I(field)}>${GEAR}<span>${esc(ED && field ? "Click to add a photo" : label)}</span></div>`;
  }
  const button = (href, label, kind = "primary", rel = "") =>
    label ? `<a class="btn btn-${kind}" href="${esc(url(href))}"${rel && ED ? F(rel) : ""}>${esc(label)}</a>` : "";
  const textLink = (href, label) =>
    label ? `<a class="text-link" href="${esc(url(href))}">${esc(label)} <span aria-hidden="true">→</span></a>` : "";
  const empty = (msg) => `<p class="empty">${esc(msg)}</p>`;

  const members = (pages.team?.members || []).map((m, i) => ({ ...m, _i: i })).filter((m) => m.visible !== false);
  const outreachEvents = (pages.outreach?.events || []).map((e, i) => ({ ...e, _i: i })).filter((e) => e.visible !== false);

  // ---------- layout ----------
  function layout({ key, title, description, body, pathName, head = "", noindex = false }) {
    const desc = description || site.description;
    const canonical = site.site_url ? site.site_url.replace(/\/$/, "") + pathName : "";
    const nav = NAV.map(
      ([k, href, label]) => `<li><a href="${url(href)}"${k === key ? ' aria-current="page"' : ""}>${esc(label)}</a></li>`
    ).join("");
    const social = (site.social || [])
      .filter((s) => s.url)
      .map((s) => `<li><a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.platform || s.url)}</a></li>`)
      .join("");
    const year = new Date().getFullYear();
    const v = BUILD_ID ? `?v=${BUILD_ID}` : "";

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
<link rel="stylesheet" href="${url("/assets/css/style.css")}${v}">
<script src="${url("/assets/js/main.js")}${v}" defer></script>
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
    </div>
  </div>
  <div class="container footer-bottom">
    <p>© ${year} ${esc(site.team_name)} · FTC Team ${esc(site.team_number)}</p>
    ${site.copyright_note ? `<p class="muted">${esc(site.copyright_note)}</p>` : ""}
  </div>
</footer>
<dialog class="lightbox" aria-label="Image viewer">
  <button class="icon-btn lightbox-close" type="button" aria-label="Close">✕</button>
  <figure><img alt=""><figcaption></figcaption></figure>
</dialog>
</body>
</html>
`;
  }

  const pageHero = (page, eyebrow) => `
<section class="page-hero"${ED ? ' data-gs-section="page"' : ""}>
  <div class="container">
    ${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p>` : ""}
    <h1${F("/page_heading")}>${esc(page.page_heading)}</h1>
    ${page.page_intro || ED ? `<p class="lead"${F("/page_intro")}${ED ? ' data-gs-ph="Add a short page introduction"' : ""}>${esc(page.page_intro || "")}</p>` : ""}
  </div>
</section>`;

  const sectionWrap = (inner, { id = "", tone = "", cls = "" } = {}) =>
    `<section class="section ${tone ? "tone-" + tone : ""} ${cls}"${id ? ` id="${id}"` : ""}><div class="container reveal">${inner}</div></section>`;

  const sectionHead = (heading, intro) =>
    `<div class="section-head"><h2${F("heading")}>${esc(heading)}</h2>${T("p", "section-intro", intro, "intro", "Add an introduction (optional)")}</div>`;

  // ---------- shared components ----------
  function memberCard(m, { compact = false, list = "members", editable = true } = {}) {
    const base = `/${list}.${m._i}`;
    const F = (rel, kind) => (editable ? F_(rel, kind) : "");
    const I = (rel) => (editable ? I_(rel) : "");
    return `<article class="card member${m.name ? "" : " is-placeholder"}">
    ${m.photo
      ? img(m.photo, m.photo_alt || `Photo of ${m.name}`, { cls: "member-photo", field: editable ? `${base}.photo` : "" })
      : `<div class="member-avatar"${I(`${base}.photo`)} aria-hidden="true"><span>${esc((m.name || "?").trim()[0] || "?")}</span></div>`}
    <div class="card-body">
      <h3 class="card-title"${F(`${base}.name`)}>${esc(m.name || (ED ? "" : "Name coming soon"))}</h3>
      <p class="member-role"${F(`${base}.role`)}>${esc(m.role || (ED ? "" : "Role coming soon"))}</p>
      ${!compact ? T("p", "member-desc", m.description, `${base}.description`, "Add a short description") : ""}
    </div>
  </article>`;
  }

  const postUrl = (p) => `/news/${p.slug}/`;
  function newsCard(p) {
    return `<article class="card news-card">
    ${p.image ? `<a class="card-media" href="${url(postUrl(p))}" tabindex="-1" aria-hidden="true">${img(p.image, "")}</a>` : ""}
    <div class="card-body">
      <p class="meta"><time datetime="${esc(p.date)}">${fmtDate(p.date)}</time></p>
      <h3 class="card-title"><a href="${url(postUrl(p))}">${esc(p.title)}</a></h3>
      ${p.description ? `<p>${esc(p.description)}</p>` : ""}
      ${textLink(postUrl(p), "Read more")}
    </div>
  </article>`;
  }

  function eventCard(e, editable = false) {
    const b = `/events.${e._i}`;
    const f = (rel, kind) => (editable ? F(`${b}.${rel}`, kind) : "");
    return `<article class="card event-card">
    ${img(e.image, e.image_alt, { cls: "card-img", label: "Photo coming soon", field: editable ? `${b}.image` : "" })}
    <div class="card-body">
      <p class="meta">${e.date ? `<time datetime="${esc(e.date)}">${fmtDate(e.date)}</time>` : ""}${e.date && e.location ? " · " : ""}${esc(e.location || "")}</p>
      <h3 class="card-title"${f("title")}>${esc(e.title || (ED ? "" : "Outreach event"))}</h3>
      ${has(e.description) || (ED && editable) ? `<div class="prose"${f("description", "rich")}${ED ? ' data-gs-ph="Describe the event"' : ""}>${rich(e.description)}</div>` : ""}
    </div>
  </article>`;
  }

  function gallery(items, name, fieldBase = "") {
    const list = (items || []).map((g, i) => ({ ...g, _i: i })).filter((g) => g.image);
    if (!list.length) return "";
    return `<ul class="gallery" data-gallery="${esc(name)}">${list
      .map(
        (g) => `<li><figure>
      <button class="gallery-btn" type="button" data-full="${esc(url(g.image))}" data-caption="${esc(g.caption || "")}" aria-label="View larger: ${esc(g.alt || g.caption || "photo")}">
        ${img(g.image, g.alt, { field: fieldBase ? `${fieldBase}.${g._i}.image` : "" })}
      </button>
      ${g.caption || (ED && fieldBase) ? `<figcaption${fieldBase ? F(`${fieldBase}.${g._i}.caption`) : ""}${ED ? ' data-gs-ph="Add a caption"' : ""}>${esc(g.caption || "")}</figcaption>` : ""}
    </figure></li>`
      )
      .join("")}</ul>`;
  }

  // ---------- page renderers ----------
  const HOME = {
    hero: (s) => `
<section class="hero">
  <div class="container hero-grid">
    <div class="hero-copy">
      <img class="hero-logo" src="${esc(url(site.logo))}" alt="${esc(site.logo_alt)}" width="84" height="73">
      ${T("p", "eyebrow", s.eyebrow, "eyebrow", "Small label")}
      <h1${F("heading")}>${esc(s.heading || site.team_name)}</h1>
      ${site.tagline ? `<p class="tagline">${esc(site.tagline)}</p>` : ""}
      ${T("p", "lead", s.intro, "intro", "Add an introduction")}
      <div class="btn-row">${button("/about/", s.primary_label, "primary", "primary_label")}${button("/biobuzz/", s.secondary_label, "secondary", "secondary_label")}</div>
    </div>
    <div class="hero-media">${img(s.image, s.image_alt, { cls: "hero-img", label: "Team photo coming soon", eager: true, field: "image" })}</div>
  </div>
</section>`,
    facts: (s) => {
      const items = (s.items || []).map((f, i) => ({ ...f, _i: i })).filter((f) => f.value || ED);
      if (!items.length) return "";
      return `<section class="facts" aria-label="${esc(s.heading || "At a glance")}"><div class="container">
      <dl class="facts-grid">${items
        .map((f) => `<div class="fact"><dt${F(`items.${f._i}.label`)}>${esc(f.label)}</dt><dd${F(`items.${f._i}.value`)}>${esc(f.value)}</dd></div>`)
        .join("")}</dl>
    </div></section>`;
    },
    about: (s) =>
      sectionWrap(`<div class="split">
      <div><p class="eyebrow">About</p><h2${F("heading")}>${esc(s.heading)}</h2></div>
      <div>${R("", s.body, "body")}${textLink("/about/", s.link_label)}</div>
    </div>`),
    season: (s) =>
      sectionWrap(
        `<div class="split split-media">
      <div>
        <p class="eyebrow">${esc(site.season_years)} season</p>
        <h2${F("heading")}>${esc(s.heading)}</h2>
        ${R("", s.body, "body")}
        ${R("", s.engineering_intro, "engineering_intro", "Add an engineering introduction")}
        ${button("/biobuzz/", s.link_label, "secondary", "link_label")}
      </div>
      ${img(s.image, s.image_alt, { cls: "media-img", label: "Robot photo coming soon", field: "image" })}
    </div>`,
        { tone: "primary" }
      ),
    team_preview: (s) => {
      const named = members.filter((m) => m.name).slice(0, s.count || 4);
      return sectionWrap(
        `${sectionHead(s.heading, s.intro)}
      ${named.length ? `<div class="grid grid-4">${named.map((m) => memberCard(m, { compact: true, editable: false })).join("")}</div>` : empty("Team profiles are coming soon.")}
      ${textLink("/team/", s.link_label)}`
      );
    },
    engineering: (s) =>
      sectionWrap(
        `${sectionHead(s.heading, s.intro)}
      <div class="grid grid-4">${(s.items || [])
        .map(
          (it, i) => `<article class="card eng-card">
          ${img(it.image, it.image_alt, { cls: "card-img", label: "Photo coming soon", field: `items.${i}.image` })}
          <div class="card-body"><p class="eng-num">0${i + 1}</p><h3 class="card-title"${F(`items.${i}.title`)}>${esc(it.title)}</h3>${T("p", "", it.body, `items.${i}.body`)}</div>
        </article>`
        )
        .join("")}</div>`,
        { tone: "subtle" }
      ),
    outreach_preview: (s) => {
      const list = [...outreachEvents].sort(byDateDesc).slice(0, s.count || 3);
      return sectionWrap(
        `${sectionHead(s.heading, s.intro)}
      ${list.length ? `<div class="grid grid-3">${list.map((e) => eventCard(e)).join("")}</div>` : empty("Our outreach events will be posted here.")}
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
  };

  const ABOUT = {
    story: (s) =>
      has(s.body) || ED
        ? sectionWrap(`<div class="split ${s.image ? "split-media" : ""}">
        <div><h2${F("heading")}>${esc(s.heading)}</h2>${R("", s.body, "body", "Write the team's story here. This section stays hidden on the website until it has text.")}</div>
        ${s.image || ED ? img(s.image, s.image_alt, { cls: "media-img", label: "Photo (optional)", field: "image" }) : ""}
      </div>`)
        : "",
    mission: (s) =>
      sectionWrap(
        `<p class="eyebrow"${F("heading")}>${esc(s.heading)}</p>
      <p class="mission"${F("statement")}>${esc(s.statement)}</p>
      ${T("p", "lead mission-sub", s.supporting, "supporting")}`,
        { tone: "primary", cls: "mission-section" }
      ),
    values: (s) =>
      sectionWrap(
        `${sectionHead(s.heading)}
      <div class="grid grid-3 values">${(s.items || [])
        .map((v, i) => `<article class="value"><h3${F(`items.${i}.title`)}>${esc(v.title)}</h3>${T("p", "", v.description, `items.${i}.description`)}</article>`)
        .join("")}</div>`
      ),
    ftc: (s) =>
      sectionWrap(
        `<div class="split">
        <div><p class="eyebrow">The program</p><h2${F("heading")}>${esc(s.heading)}</h2></div>
        <div>${R("", s.body, "body")}${s.link_url ? `<a class="text-link" href="${esc(s.link_url)}" rel="noopener" target="_blank">${esc(s.link_label || "Learn more")} <span aria-hidden="true">↗</span></a>` : ""}</div>
      </div>`,
        { tone: "subtle" }
      ),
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
      const list = (pages.team.mentors || []).map((m, i) => ({ ...m, _i: i })).filter((m) => m.visible !== false);
      return sectionWrap(
        `${sectionHead(s.heading, s.intro)}
      ${
        list.length
          ? `<div class="grid grid-4">${list.map((m) => memberCard(m, { list: "mentors" })).join("")}</div>`
          : empty("Coach and mentor profiles are coming soon.")
      }`,
        { tone: "subtle" }
      );
    },
  };

  const BIOBUZZ = {
    intro: (s) =>
      sectionWrap(
        `<div class="split split-media">
        <div>
          <h2${F("heading")}>${esc(s.heading)}</h2>
          ${has(s.overview) || ED ? R("", s.overview, "overview", "Write the season overview") : empty("Our season overview is coming soon.")}
          ${(s.objectives || []).length ? `<h3 class="sub-h">Team objectives</h3><ul class="check-list">${s.objectives.map((o, i) => `<li${F(`objectives.${i}`)}>${esc(o)}</li>`).join("")}</ul>` : ""}
        </div>
        ${img(s.image, s.image_alt, { cls: "media-img", label: "Season graphic coming soon", field: "image" })}
      </div>`
      ),
    robot: (s) => {
      const specs = [
        ["Drivetrain", s.drivetrain, "drivetrain"],
        ["Main mechanisms", (s.mechanisms || []).map((m) => m.name).filter(Boolean).join(", "), ""],
      ].filter(([, v]) => v);
      const photos = (s.photos || []).map((p, i) => ({ ...p, _i: i })).filter((p) => p.image);
      return sectionWrap(
        `<div class="split split-media">
        <div>
          <p class="eyebrow"${F("heading")}>${esc(s.heading)}</p>
          <h2${F("robot_name")}${ED ? ' data-gs-ph="Robot name"' : ""}>${esc(s.robot_name || (ED ? "" : "Robot name coming soon"))}</h2>
          ${has(s.description) || ED ? R("", s.description, "description", "Describe the robot") : empty("We'll share more about our robot as it comes together.")}
          ${specs.length ? `<dl class="specs">${specs.map(([k, v, f]) => `<div><dt>${esc(k)}</dt><dd${f ? F(f) : ""}>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
        </div>
        ${photos.length ? img(photos[0].image, photos[0].alt, { cls: "media-img", field: `photos.${photos[0]._i}.image` }) : img("", "", { cls: "media-img", label: "Robot photo coming soon" })}
      </div>
      ${(s.mechanisms || []).some((m) => m.name) ? `<h3 class="sub-h">Mechanisms</h3><div class="grid grid-3">${s.mechanisms
        .map((m, i) => ({ ...m, _i: i }))
        .filter((m) => m.name)
        .map((m) => `<article class="value"><h4${F(`mechanisms.${m._i}.name`)}>${esc(m.name)}</h4>${R("", m.description, `mechanisms.${m._i}.description`)}</article>`)
        .join("")}</div>` : ""}
      ${(s.design_objectives || []).length ? `<h3 class="sub-h">Design objectives</h3><ul class="check-list">${s.design_objectives.map((o, i) => `<li${F(`design_objectives.${i}`)}>${esc(o)}</li>`).join("")}</ul>` : ""}
      ${photos.length > 1 ? `<h3 class="sub-h">Robot photos</h3>${gallery((s.photos || []).map((p, i) => (i === photos[0]._i ? { ...p, image: "" } : p)), "robot", "photos")}` : ""}`,
        { tone: "primary" }
      );
    },
    engineering: (s) => {
      const groups = s.groups || [];
      const slug = (t) => "eng-" + slugify(t);
      return sectionWrap(
        `${sectionHead(s.heading, s.intro)}
      <nav class="chip-nav" aria-label="Engineering topics">${groups.map((g) => `<a class="chip" href="#${slug(g.title)}">${esc(g.title)}</a>`).join("")}</nav>
      ${groups
        .map(
          (g, gi) => `<article class="eng-group" id="${slug(g.title)}">
          <h3${F(`groups.${gi}.title`)}>${esc(g.title)}</h3>
          ${has(g.intro) || ED ? R("", g.intro, `groups.${gi}.intro`, "Add an introduction for this area (optional)") : ""}
          <div class="topics">${(g.topics || [])
            .map(
              (t, ti) => `<section class="topic">
              <h4${F(`groups.${gi}.topics.${ti}.title`)}>${esc(t.title)}</h4>
              ${has(t.body) || ED ? R("", t.body, `groups.${gi}.topics.${ti}.body`, "Documentation coming soon. Click to write it.") : `<p class="empty small">Documentation coming soon.</p>`}
              ${gallery(t.images, slug(g.title + "-" + t.title), `groups.${gi}.topics.${ti}.images`)}
            </section>`
            )
            .join("")}</div>
        </article>`
        )
        .join("")}`
      );
    },
    competition: (s) => {
      const list = (s.entries || []).map((e, i) => ({ ...e, _i: i })).sort(byDateDesc);
      return sectionWrap(
        `${sectionHead(s.heading, s.intro)}
      ${
        list.length
          ? `<div class="stack">${list
              .map(
                (e) => `<article class="card comp-card"><div class="card-body">
              <p class="meta">${e.date ? `<time datetime="${esc(e.date)}">${fmtDate(e.date)}</time>` : ""}</p>
              <h3 class="card-title"${F(`entries.${e._i}.title`)}>${esc(e.title)}</h3>
              ${R("", e.summary, `entries.${e._i}.summary`)}
              ${e.video_url ? `<p>${textLink(e.video_url, "Watch the video")}</p>` : ""}
              ${gallery(e.photos, "comp", `entries.${e._i}.photos`)}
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
      ${list.length ? `<div class="grid grid-3">${list.map((e) => eventCard(e, true)).join("")}</div>` : empty("Our outreach events will be posted here soon.")}`
      );
    },
    gallery: (s) => {
      const g = gallery(pages.outreach.gallery, "outreach", "/gallery");
      return sectionWrap(`${sectionHead(s.heading, s.intro)}${g || empty("Photos coming soon.")}`, { tone: "subtle" });
    },
  };

  function contactInfo() {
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

  const CONTACT = {
    form: (s) =>
      sectionWrap(`<div class="split contact-split">
      <div>
        <h2${F("heading")}>${esc(s.heading)}</h2>
        <form class="contact-form" novalidate
          data-web3forms-key="${esc(site.web3forms_key || "")}"
          data-endpoint="${esc(site.contact_form_endpoint || "")}"
          data-email="${esc(site.email || "")}"
          data-team="${esc(site.team_name || "")}"
          data-success="${esc(s.success_message || "Thanks! Your message was sent.")}">
          <div class="field"><label for="cf-name">Name</label><input id="cf-name" name="name" autocomplete="name" required maxlength="100"><p class="field-error" id="cf-name-err"></p></div>
          <div class="field"><label for="cf-email">Email</label><input id="cf-email" name="email" type="email" autocomplete="email" required maxlength="200"><p class="field-error" id="cf-email-err"></p></div>
          <div class="field"><label for="cf-subject">Subject</label><input id="cf-subject" name="subject" required maxlength="150"><p class="field-error" id="cf-subject-err"></p></div>
          <div class="field"><label for="cf-message">Message</label><textarea id="cf-message" name="message" rows="6" required maxlength="5000"></textarea><p class="field-error" id="cf-message-err"></p></div>
          <div class="hp" aria-hidden="true"><label for="cf-company">Leave this empty</label><input id="cf-company" name="botcheck" tabindex="-1" autocomplete="off"></div>
          <button class="btn btn-primary" type="submit">Send message</button>
          <div class="form-status" role="status" aria-live="polite"></div>
        </form>
      </div>
      ${blockOn(pages.contact, "info") ? `<aside class="card info-card">${contactInfo()}</aside>` : ""}
    </div>`),
    // Shown beside the form; only gets its own section if the form is hidden.
    info: () => (blockOn(pages.contact, "form") ? (ED ? `<p class="gs-note">Contact details are shown beside the form.</p>` : "") : sectionWrap(`<div class="card info-card narrow-card">${contactInfo()}</div>`)),
    support: (s) => {
      const sponsors = (pages.contact.sponsors || []).filter((x) => x.name && x.visible !== false);
      return sectionWrap(
        `<div class="split">
        <div><p class="eyebrow">Sponsorship</p><h2${F("heading")}>${esc(s.heading)}</h2></div>
        <div>
          ${R("", s.body, "body")}
          <a class="btn btn-secondary" href="#cf-name" data-prefill-subject="Sponsoring ${esc(site.team_name)}"${F("button_label")}>${esc(s.button_label || "Ask about sponsoring")}</a>
        </div>
      </div>
      ${sponsors.length ? `<h3 class="sub-h">${esc(s.sponsors_heading || "Thank you to our sponsors")}</h3>
      <ul class="sponsors">${sponsors
        .map((sp) => {
          const inner = sp.logo ? img(sp.logo, sp.name) : `<span>${esc(sp.name)}</span>`;
          return `<li>${sp.url ? `<a href="${esc(sp.url)}" rel="noopener" target="_blank">${inner}</a>` : inner}</li>`;
        })
        .join("")}</ul>` : ""}`,
        { id: "support" }
      );
    },
    recruit: (s) =>
      sectionWrap(
        `<div class="split">
        <div><p class="eyebrow">Recruitment</p><h2${F("heading")}>${esc(s.heading)}</h2></div>
        <div>
          ${R("", s.body, "body")}
          ${R("", s.details, "details", "How to get involved (add confirmed details only)")}
          <a class="btn btn-primary" href="#cf-name" data-prefill-subject="Interested in joining ${esc(site.team_name)}"${F("button_label")}>${esc(s.button_label || "Ask about joining")}</a>
        </div>
      </div>`,
        { id: "join", tone: "primary" }
      ),
  };

  const RENDERERS = { home: HOME, about: ABOUT, team: TEAM, biobuzz: BIOBUZZ, outreach: OUTREACH, contact: CONTACT };

  function renderSections(sections, renderers) {
    return (sections || [])
      .map((s, i) => {
        if (!s) return "";
        const hidden = s.visible === false;
        if (hidden && !ED) return "";
        cur = `sections.${i}`;
        const fn = renderers[s._block];
        let html = fn ? fn(s) : "";
        if (ED) {
          if (!html.trim()) html = `<div class="container gs-empty-sec">${esc(blockLabel(s._block))} (nothing to show yet)</div>`;
          html = `<div class="gs-sec${hidden ? " gs-hidden" : ""}" data-gs-section="${i}" data-gs-block="${esc(s._block)}">${html}</div>`;
        }
        cur = "";
        return html;
      })
      .join("\n");
  }

  const blockLabel = (b) => (b || "section").replace(/_/g, " ");

  // ---------- public API ----------
  const T_ = (p, fallback) => p.seo_title || fallback;
  const heroEyebrow = { about: "About us", team: `FTC Team ${site.team_number}`, biobuzz: `${site.season_years} season`, outreach: "Community", contact: "Get in touch" };

  function renderPage(key) {
    const p = pages[key];
    if (key === "home") {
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
      return layout({
        key, pathName: "/",
        title: T_(p, `${site.team_name} | FTC Team ${site.team_number}`),
        body: renderSections(p.sections, HOME),
        head: `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>`,
      });
    }
    if (key === "news") return renderNewsIndex();
    return layout({
      key, pathName: PAGE_PATHS[key],
      title: T_(p, key), description: p.page_intro,
      body: pageHero(p, heroEyebrow[key]) + renderSections(p.sections, RENDERERS[key]),
    });
  }

  function renderNewsIndex() {
    return layout({
      key: "news", title: `News | ${site.team_name}`, description: `News and announcements from ${site.team_name}.`, pathName: "/news/",
      body:
        `<section class="page-hero"><div class="container"><p class="eyebrow">Announcements</p><h1>News</h1><p class="lead">Announcements and updates from our team.</p></div></section>` +
        sectionWrap(news.length ? `<div class="grid grid-3">${news.map(newsCard).join("")}</div>` : empty("No announcements yet. Check back soon.")),
    });
  }

  function renderPost(p) {
    cur = "";
    return layout({
      key: "news", title: `${p.title || "Untitled post"} | ${site.team_name}`, description: p.description, pathName: postUrl(p),
      body: `<article class="article">
        <header class="page-hero"${ED ? ' data-gs-section="page"' : ""}><div class="container narrow">
          <p class="eyebrow"><a href="${url("/news/")}">News</a> · <time datetime="${esc(p.date)}">${fmtDate(p.date)}</time>${ED && p.draft ? ' · <span class="gs-badge">Draft</span>' : ""}</p>
          <h1${F("/title")}${ED ? ' data-gs-ph="Post title"' : ""}>${esc(p.title || "")}</h1>
          ${p.description || ED ? `<p class="lead"${F("/description")}${ED ? ' data-gs-ph="Short description (shown on the news list)"' : ""}>${esc(p.description || "")}</p>` : ""}
        </div></header>
        <div class="section"><div class="container narrow">
          ${p.image || ED ? `<figure class="article-figure">${img(p.image, p.image_alt, { eager: true, label: "Featured image (optional)", field: "/image" })}</figure>` : ""}
          ${R("", p.body, "/body", "Write the article here")}
          <p>${textLink("/news/", "Back to all news")}</p>
        </div></div>
      </article>`,
    });
  }

  function render404() {
    return layout({
      key: "", title: `Page not found | ${site.team_name}`, pathName: "/404.html",
      body: `<section class="page-hero"><div class="container"><p class="eyebrow">Error 404</p><h1>We couldn't find that page.</h1><p class="lead">It may have moved. Try the home page instead.</p><div class="btn-row">${button("/", "Go home")}</div></div></section>`,
    });
  }

  /** Every public file of the site: { "index.html": "...", "about/index.html": "...", ... } */
  function renderAll() {
    const out = {};
    out["index.html"] = renderPage("home");
    for (const k of ["about", "team", "biobuzz", "outreach", "contact"]) out[`${k}/index.html`] = renderPage(k);
    out["news/index.html"] = renderNewsIndex();
    for (const p of news) out[`news/${p.slug}/index.html`] = renderPost(p);
    out["404.html"] = render404();
    if (site.site_url) {
      const base = site.site_url.replace(/\/$/, "");
      const urls = ["/", "/about/", "/team/", "/biobuzz/", "/outreach/", "/news/", "/contact/", ...news.map(postUrl)];
      out["sitemap.xml"] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${base}${u}</loc></url>`).join("\n")}\n</urlset>\n`;
      out["robots.txt"] = `User-agent: *\nAllow: /\nDisallow: /admin/\nSitemap: ${base}/sitemap.xml\n`;
      if (news.length) {
        out["news/feed.xml"] = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${esc(site.team_name)} news</title><link>${base}/news/</link><description>${esc(`News from ${site.team_name}, FTC Team ${site.team_number}`)}</description>
${news.slice(0, 20).map((p) => `<item><title>${esc(p.title)}</title><link>${base}${postUrl(p)}</link><guid>${base}${postUrl(p)}</guid>${p.date ? `<pubDate>${new Date(String(p.date).slice(0, 10) + "T12:00:00Z").toUTCString()}</pubDate>` : ""}<description>${esc(p.description || "")}</description></item>`).join("\n")}
</channel></rss>
`;
      }
    }
    return out;
  }

  return { renderPage, renderPost, renderNewsIndex, renderAll, news };
}
