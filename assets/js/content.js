// Small vanilla JS content loader. No build step, no framework, no 3rd-party runtime calls.
// Every page fetches /site.json for shared chrome (nav brand, footer, default support email),
// plus its own JSON where relevant (apps/manifest.json for the homepage, ./content.json for an
// app/legal page). Feature/Why card icons are real uploaded images (see the WHMSYCODE Mac app),
// not a fixed keyword set — rendered as a plain <img> sized via object-fit:contain in CSS.

function iconMarkup(path) {
  if (!path) return "";
  // onerror removes a broken image (e.g. deleted from the repo but still
  // referenced) instead of leaving a broken-image glyph in the icon box —
  // same pattern badgip's own site uses for its social/logo icons.
  return `<img src="${escapeHTML(path)}" alt="" onerror="this.remove()">`;
}

// Content here comes from content.json/apps/manifest.json (edited by hand or
// via the WHMSYCODE Mac app), not visitor input — but it's still arbitrary
// text getting inserted via innerHTML below, so an app description or title
// containing "&", "<", or ">" needs escaping or it silently breaks the
// markup (or worse, injects unintended elements) instead of just displaying
// those characters. Also escapes quotes: iconMarkup() below embeds an
// escaped value inside a src="..." attribute, not just text-node content,
// and a bare textContent/innerHTML round-trip (the previous implementation)
// doesn't escape quote characters — only safe for text nodes, not
// attribute values.
function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function fetchJSON(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load ${path}: ${res.status}`);
  return res.json();
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el != null && value != null) el.textContent = value;
}

function setHref(id, value) {
  const el = document.getElementById(id);
  if (el != null && value != null) el.setAttribute("href", value);
}

function setSrc(id, value, alt) {
  const el = document.getElementById(id);
  if (el == null || value == null) return;
  el.setAttribute("src", value);
  if (alt != null) el.setAttribute("alt", alt);
}

// A store/download link counts as "present" only when it's a real URL —
// an empty string or the "#" placeholder (what a freshly scaffolded app
// page carries) means "not on this store yet", so its CTA is omitted.
function hasLink(url) {
  return typeof url === "string" && url.trim() !== "" && url.trim() !== "#";
}

// Links in content come from the admin app / content.json (trusted authoring,
// not visitor input), but we still only let through schemes that make sense
// for a page link so a typo'd/odd value can't become e.g. a javascript: URL.
function safeHref(url) {
  const value = String(url ?? "").trim();
  if (/^(https?:|mailto:)/i.test(value)) return value;
  if (value.startsWith("/") || value.startsWith("#")) return value;
  return "";
}

// Creates the <script type="application/ld+json"> tag on first use if the
// page didn't already declare one, rather than requiring every app-page
// template to pre-declare a placeholder — keeps this self-contained here.
function setJSONLD(id, data) {
  let el = document.getElementById(id);
  if (el == null) {
    el = document.createElement("script");
    el.type = "application/ld+json";
    el.id = id;
    document.head.appendChild(el);
  }
  el.textContent = JSON.stringify(data);
}

function applySupportEmail(email) {
  if (!email) return;
  document.querySelectorAll("[data-support-email]").forEach((el) => {
    el.setAttribute("href", `mailto:${email}`);
    // A couple of links (the legal pages' "Contact us at <email>" line) show
    // the address itself as the link text, not a generic label like
    // "Support" — those opt in via this second attribute so their visible
    // text stays in sync with the href instead of going stale.
    if (el.hasAttribute("data-support-email-text")) {
      el.textContent = email;
    }
  });
}

// Cached so multiple render* calls on the same page (e.g. renderApp also
// needing site chrome) only fetch site.json once.
let siteSettingsPromise = null;
function fetchSiteSettings() {
  if (siteSettingsPromise == null) {
    siteSettingsPromise = fetchJSON("/site.json").catch((err) => {
      console.error(err);
      return null;
    });
  }
  return siteSettingsPromise;
}

/**
 * Shared chrome every page has: nav brand text, footer copyright text, and
 * the site-wide default support email. Called internally by every page-level
 * render function below before their own page-specific logic runs, so a
 * page-specific override (an app's own supportEmail) always applies after
 * — and wins over — this default.
 */
export async function renderSiteChrome() {
  const site = await fetchSiteSettings();
  if (site == null) return null;
  document.querySelectorAll("[data-nav-brand]").forEach((el) => { el.textContent = site.navBrand; });
  document.querySelectorAll("[data-footer-copyright]").forEach((el) => { el.textContent = site.footerCopyright; });
  applySupportEmail(site.supportEmail);
  return site;
}

/** Homepage: site.json for the hero, /apps/manifest.json for the app-card grid. */
export async function renderHome() {
  const site = await renderSiteChrome();
  if (site != null) {
    setText("hero-eyebrow", site.hero?.eyebrow);
    setText("hero-title-line1", site.hero?.headlineLine1);
    setText("hero-title-line2", site.hero?.headlineLine2);
    setText("hero-subtitle", site.hero?.subtitle);
    setSrc("hero-image", site.heroImage, "WHMSYCODE");
    setText("why-us-title", site.whyUsTitle);
    setText("why-us-intro", site.whyUsIntro);
    setText("apps-intro", site.appsIntro);

    const whyUsSection = document.getElementById("why-us-section");
    const whyUsGrid = document.getElementById("why-us-grid");
    if (whyUsGrid != null && Array.isArray(site.whyUs)) {
      // An admin deleting every Why-card is a real, supported state (not an
      // error) — hide the whole section rather than leaving a heading with
      // a blank, oddly-empty grid underneath it.
      if (whyUsSection != null) {
        whyUsSection.style.display = site.whyUs.length ? "" : "none";
      }
      whyUsGrid.innerHTML = site.whyUs
        .map(
          (item) => `
          <div class="app-card feature-card reveal">
            <div class="feature-icon" aria-hidden="true">${iconMarkup(item.icon)}</div>
            <h3 class="app-card-title">${escapeHTML(item.title)}</h3>
            <p class="app-card-desc">${escapeHTML(item.description)}</p>
          </div>`
        )
        .join("");
    }
  }

  const grid = document.getElementById("apps-grid");
  if (grid == null) return;
  let apps;
  try {
    apps = await fetchJSON("/apps/manifest.json");
  } catch (err) {
    grid.innerHTML = `<p class="app-grid-error">Couldn't load the apps list right now.</p>`;
    console.error(err);
    return;
  }
  if (apps.length === 0) {
    grid.innerHTML = `<p class="app-grid-error">No apps published yet — check back soon.</p>`;
    return;
  }
  grid.innerHTML = apps
    .map((app) => {
      const slug = encodeURIComponent(app.slug || "");
      // An icon value that looks like an image path renders as an <img> (same
      // as the feature/why-card icons); anything else is short text/initials.
      const isImage = typeof app.icon === "string" && /\.(png|jpe?g|svg|webp|gif)$/i.test(app.icon);
      const icon = isImage
        ? iconMarkup(app.icon)
        : escapeHTML(app.icon || (app.title || "").slice(0, 2).toUpperCase());
      const meta = app.meta ? `<span class="app-card-meta">${escapeHTML(app.meta)}</span>` : "";
      return `
      <a class="app-card app-card--app reveal" href="/${slug}">
        <div class="app-card-head">
          <div class="app-card-icon${isImage ? " app-card-icon--image" : ""}" aria-hidden="true">${icon}</div>
          ${meta}
        </div>
        <h3 class="app-card-title">${escapeHTML(app.title)}</h3>
        <p class="app-card-desc">${escapeHTML(app.tagline)}</p>
        <span class="app-card-cta">View app
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
        </span>
      </a>`;
    })
    .join("");

  // Hero rotator: with 2+ app banners, crossfade through them in the hero frame.
  // (With 0 or 1 banner, the static site.heroImage set above is left as-is.)
  const banners = apps.map((a) => a.banner).filter(Boolean);
  if (banners.length >= 2) buildHeroRotator(banners);
}

/** Crossfade the homepage hero through a set of app banners. Guarded by
 *  prefers-reduced-motion (shows the first banner statically when reduced). */
function buildHeroRotator(banners) {
  const img = document.getElementById("hero-image");
  const frame = img == null ? null : img.parentElement;
  if (frame == null) return;
  frame.classList.add("hero-rotator");
  frame.innerHTML = banners
    .map(
      (src, i) =>
        `<img class="hero-rotator-img${i === 0 ? " is-active" : ""}" src="${escapeHTML(src)}" alt="" ${i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'}>`
    )
    .join("");
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const slides = frame.querySelectorAll(".hero-rotator-img");
  let i = 0;
  setInterval(() => {
    slides[i].classList.remove("is-active");
    i = (i + 1) % slides.length;
    slides[i].classList.add("is-active");
  }, 4500);
}

/** App page (hero + features): fetch ./content.json relative to the current page. */
export async function renderApp() {
  const root = document.body;
  if (root.dataset.page !== "app") return;
  await renderSiteChrome();

  let content;
  try {
    content = await fetchJSON("./content.json");
  } catch (err) {
    console.error(err);
    return;
  }

  // Optional app logo above the eyebrow — kept hidden (its HTML carries the
  // `hidden` attribute) unless this app sets one, so a logo-less app shows no
  // empty box.
  const heroLogo = document.getElementById("hero-logo");
  if (heroLogo != null) {
    if (content.logo) {
      heroLogo.setAttribute("src", content.logo);
      heroLogo.setAttribute("alt", `${content.title} logo`);
      heroLogo.hidden = false;
    } else {
      heroLogo.hidden = true;
    }
  }

  setText("hero-eyebrow", content.eyebrow);
  setText("hero-title-line1", content.heroTitleLine1);
  setText("hero-title-line2", content.heroTitleLine2);
  setText("hero-subtitle", content.subtitle);
  // Download CTAs are fully data-driven: an official App Store / Google Play
  // badge for each store the app is actually on, plus a "View on GitHub" pill
  // when a repo link is given. A store with no real URL (empty or the "#"
  // placeholder a scaffolded page carries) contributes no CTA — so a not-yet-
  // released app simply shows nothing here rather than a dead link or badge.
  const storeBadges = document.getElementById("store-badges");
  if (storeBadges != null) {
    const ctas = [];
    if (hasLink(content.appStoreUrl)) {
      ctas.push(
        `<a class="store-badge" href="${escapeHTML(safeHref(content.appStoreUrl))}" aria-label="Download on the App Store"><img src="/assets/img/badge-appstore.svg" alt="Download on the App Store" width="135" height="40"></a>`
      );
    }
    if (hasLink(content.googlePlayUrl)) {
      ctas.push(
        `<a class="store-badge" href="${escapeHTML(safeHref(content.googlePlayUrl))}" aria-label="Get it on Google Play"><img src="/assets/img/badge-googleplay.svg" alt="Get it on Google Play" width="135" height="40"></a>`
      );
    }
    if (hasLink(content.githubUrl)) {
      ctas.push(
        `<a class="btn-github" href="${escapeHTML(safeHref(content.githubUrl))}" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.37.5 0 5.78 0 12.29c0 5.2 3.44 9.6 8.21 11.16.6.11.82-.25.82-.56 0-.28-.01-1.02-.02-2-3.34.71-4.04-1.58-4.04-1.58-.55-1.37-1.33-1.74-1.33-1.74-1.09-.73.08-.72.08-.72 1.2.08 1.84 1.22 1.84 1.22 1.07 1.8 2.81 1.28 3.5.98.11-.76.42-1.28.76-1.57-2.67-.3-5.47-1.31-5.47-5.83 0-1.29.47-2.34 1.23-3.17-.12-.3-.53-1.52.12-3.16 0 0 1-.32 3.3 1.21a11.6 11.6 0 0 1 6 0c2.28-1.53 3.29-1.21 3.29-1.21.65 1.64.24 2.86.12 3.16.77.83 1.23 1.88 1.23 3.17 0 4.53-2.81 5.53-5.49 5.82.43.37.81 1.1.81 2.22 0 1.6-.01 2.89-.01 3.29 0 .31.21.68.82.56A12.01 12.01 0 0 0 24 12.29C24 5.78 18.63.5 12 .5z"/></svg>View on GitHub</a>`
      );
    }
    storeBadges.innerHTML = ctas.join("");
  }

  setupHowItWorks(content.howItWorksUrl);
  renderCredits(content.credits);

  setSrc("hero-phone-img", content.heroImage, `${content.title} app mockup`);
  setSrc("hero-16x9-img", content.sixteenNineImage, `${content.title} screenshot`);

  // Only overrides the site-wide default (already applied by
  // renderSiteChrome above) when this app genuinely sets its own.
  applySupportEmail(content.supportEmail);

  setJSONLD("app-jsonld", {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: content.title,
    description: content.subtitle,
    applicationCategory: "MobileApplication",
    operatingSystem: "iOS, Android",
    url: window.location.href,
  });

  const featuresSection = document.getElementById("features-section");
  const featureGrid = document.getElementById("features-grid");
  if (featureGrid != null && Array.isArray(content.features)) {
    // Same reasoning as the homepage's Why-section: zero features is a
    // real, supported state, not an error — hide the section instead of
    // leaving "What it does" with a blank grid underneath it.
    if (featuresSection != null) {
      featuresSection.style.display = content.features.length ? "" : "none";
    }
    featureGrid.innerHTML = content.features
      .map(
        (f) => `
        <div class="app-card feature-card reveal">
          <div class="feature-icon" aria-hidden="true">${iconMarkup(f.icon)}</div>
          <h3 class="app-card-title">${escapeHTML(f.title)}</h3>
          <p class="app-card-desc">${escapeHTML(f.description)}</p>
        </div>`
      )
      .join("");
  }

  // Screenshot strip — data-driven so the app page's HTML stays a pure, reusable
  // template (every app differs only by its content.json).
  const strip = document.getElementById("screenshot-strip");
  if (strip != null && Array.isArray(content.screenshots)) {
    strip.innerHTML = content.screenshots
      .map((s) => {
        // Items may be a plain path string or a { src, alt } object.
        const src = typeof s === "string" ? s : s.src;
        const alt = typeof s === "string" ? content.title : (s.alt || content.title);
        return `<img class="reveal" src="${escapeHTML(src)}" alt="${escapeHTML(alt)}" loading="lazy" onerror="this.remove()">`;
      })
      .join("");
  }

  // Link the app's own privacy policy (e.g. /<slug>/privacy) where the page asks for it.
  if (content.privacyUrl != null) setHref("app-privacy-link", content.privacyUrl);
}

/**
 * "How it works": an optional, collapsible section whose body is a Markdown
 * file uploaded per app (content.howItWorksUrl, e.g. /<slug>/how-it-works.md).
 * The toggle stays hidden unless a file is set; the Markdown is fetched lazily
 * on first expand (one request, cached in `loaded`) so pages without the
 * section pay nothing. The section's open/closed state is a single `is-open`
 * class — the smooth height animation is pure CSS (see styles.css).
 */
function setupHowItWorks(url) {
  const toggle = document.getElementById("how-it-works-toggle");
  const section = document.getElementById("how-it-works");
  const body = document.getElementById("how-it-works-content");
  if (toggle == null || section == null || body == null) return;
  if (!url) return; // leave the toggle hidden; section stays collapsed/empty

  toggle.hidden = false;
  let loaded = false;
  toggle.addEventListener("click", async () => {
    const open = section.classList.toggle("is-open");
    toggle.setAttribute("aria-expanded", String(open));
    section.setAttribute("aria-hidden", String(!open));
    if (!open || loaded) return;
    loaded = true;
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
      body.innerHTML = renderMarkdown(await res.text());
    } catch (err) {
      console.error(err);
      body.innerHTML = `<p>Couldn't load this section right now.</p>`;
      loaded = false; // allow a retry on the next open
    }
  });
}

/**
 * Credits: an optional list of "<prefix> <linked name>" lines (e.g.
 * "Logo by: Person A"). Like the Features/Why sections, an empty list is a
 * supported state — hide the whole section rather than show an empty heading.
 */
function renderCredits(credits) {
  const section = document.getElementById("credits-section");
  const list = document.getElementById("credits-list");
  if (list == null) return;
  const items = Array.isArray(credits) ? credits.filter((c) => c && (c.name || c.prefix)) : [];
  if (section != null) section.style.display = items.length ? "" : "none";
  list.innerHTML = items
    .map((c) => {
      const prefix = c.prefix ? `<span class="credit-prefix">${escapeHTML(c.prefix)}</span> ` : "";
      const href = safeHref(c.href);
      const name = href
        ? `<a class="credit-link" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">${escapeHTML(c.name)}</a>`
        : `<span class="credit-name">${escapeHTML(c.name)}</span>`;
      return `<li class="credit">${prefix}${name}</li>`;
    })
    .join("");
}

/**
 * Tiny, zero-dependency Markdown → HTML renderer for the "How it works"
 * section. Deliberately small and conservative: fenced code blocks are pulled
 * out first (so their contents are never treated as Markdown), everything is
 * HTML-escaped via escapeHTML(), then a fixed set of block/inline rules runs
 * and only ever emits a known, safe set of tags. image src / link href are
 * passed through safeHref() so only sane schemes get through. This is not a
 * full CommonMark implementation — just headings, bold/italic, lists, links,
 * images, inline + fenced code, rules, and paragraphs, which is all the
 * admin-authored docs need.
 */
export function renderMarkdown(md) {
  const source = String(md ?? "").replace(/\r\n?/g, "\n");

  // 1. Extract fenced code blocks first, leaving a placeholder behind so the
  //    inline/block passes below never touch code contents.
  const codeBlocks = [];
  const withoutCode = source.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, code) => {
    codeBlocks.push(code.replace(/\n$/, ""));
    return ` CODE${codeBlocks.length - 1} `;
  });

  const inline = (text) =>
    escapeHTML(text)
      // images before links (both use the (...) syntax)
      .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => {
        const safe = safeHref(src);
        return safe ? `<img src="${safe}" alt="${alt}" loading="lazy">` : alt;
      })
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => {
        const safe = safeHref(href);
        return safe
          ? `<a href="${safe}" target="_blank" rel="noopener noreferrer">${label}</a>`
          : label;
      })
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
      .replace(/_([^_]+)_/g, "<em>$1</em>");

  const lines = withoutCode.split("\n");
  const html = [];
  let listType = null; // "ul" | "ol" | null
  let para = [];

  const flushPara = () => {
    if (para.length) {
      html.push(`<p>${inline(para.join(" "))}</p>`);
      para = [];
    }
  };
  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();

    const codeMatch = line.match(/^ CODE(\d+) $/);
    if (codeMatch) {
      flushPara();
      closeList();
      html.push(`<pre><code>${escapeHTML(codeBlocks[Number(codeMatch[1])])}</code></pre>`);
      continue;
    }

    if (line.trim() === "") {
      flushPara();
      closeList();
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushPara();
      closeList();
      const level = heading[1].length;
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      flushPara();
      closeList();
      html.push("<hr>");
      continue;
    }

    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    if (ul || ol) {
      flushPara();
      const wanted = ul ? "ul" : "ol";
      if (listType !== wanted) {
        closeList();
        html.push(`<${wanted}>`);
        listType = wanted;
      }
      html.push(`<li>${inline((ul || ol)[1])}</li>`);
      continue;
    }

    closeList();
    para.push(line.trim());
  }
  flushPara();
  closeList();
  return html.join("\n");
}

/** Legal pages (terms/privacy): fetch ./content.json and render the matching section. */
export async function renderLegal(kind) {
  await renderSiteChrome();

  const container = document.getElementById("legal-sections");
  if (container == null) return;
  let content;
  try {
    content = await fetchJSON("./content.json");
  } catch (err) {
    container.innerHTML = `<p>Couldn't load this page's content right now.</p>`;
    console.error(err);
    return;
  }
  const data = content[kind];
  if (data != null) {
    setText("legal-updated", `Last updated: ${data.updated}`);
    container.innerHTML = (data.sections || [])
      .map((s) => `<h2>${escapeHTML(s.heading)}</h2><p>${escapeHTML(s.body)}</p>`)
      .join("");
  }

  applySupportEmail(content.supportEmail);
}
