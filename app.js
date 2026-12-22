import { PROGRAMS, WEEKDAYS, calendar, calledOff, clock, day, group, nyWall, parse, pins, schedule, upcoming } from "./groups.js";

const DATA = "https://data.cityofnewyork.us/resource/w3wp-dpdi.json?$limit=10000&$order=starttime";
const TITLE = "NYC park groups";
const main = document.getElementById("main");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = (iso, o) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(new Date(iso + "Z"));
const date = iso => fmt(iso, { weekday: "short", month: "short", day: "numeric" });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const where = g => g.borough && !new RegExp(`\\b${g.borough}\\b`).test(g.place) ? `${g.place}, ${g.borough}` : g.place;
let groups = [];

async function load() {
  const [rows, shapes] = await Promise.all([DATA, "boroughs.json"].map(async (url, i) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} ${r.status}`);
    const updated = i === 0 && Date.parse(r.headers.get("last-modified"));
    if (updated) document.getElementById("updated").textContent = `City data last updated ${date(nyWall(updated))}, ${clock(nyWall(updated))}.`;
    return r.json();
  }));
  const now = nyWall(Date.now());
  groups = group(rows.filter(r => r.title && r.starttime).map(r => parse(r, shapes)))
    .map(g => ({ ...g, dates: upcoming(g, now) })).filter(g => g.dates.length)
    .map(g => ({ ...g, next: g.dates.find(e => !e.cancelled) }))
    .sort(byNext);
}

// ---------- followed groups ----------
// { group id: { name, place, days } }, where days is "all" or a list of weekday numbers. Kept in this browser only.
const KEY = "nyparks-follows";
const follows = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
function follow(g, day, on) {
  const all = follows(), old = all[g.id]?.days;
  const days = day === null ? (on ? "all" : []) : (Array.isArray(old) ? old : []).filter(d => d !== day).concat(on ? day : []);
  if (days.length) all[g.id] = { name: g.name, place: g.place, days }; else delete all[g.id];
  try { localStorage.setItem(KEY, JSON.stringify(all)); return true; } catch { return false; }
}
const following = (g, day) => { const d = follows()[g.id]?.days; return d === "all" || (day !== null && !!d?.includes(day)); };

// ---------- cards ----------
const short = d => WEEKDAYS[d].slice(0, 3);
const groupUrl = (id, day) => `?group=${encodeURIComponent(id)}${day == null ? "" : `&day=${day}`}`;
const byNext = (a, b) => !a.next - !b.next || (a.next ?? a.dates[0]).start.localeCompare((b.next ?? b.dates[0]).start) || a.name.localeCompare(b.name);
const tile = g => g.days.length > 3 ? "Most days" : g.days.map(short).join("<br>");
const warning = g => {
  const [off, ...more] = calledOff(g.dates);
  if (!off) return "";
  // Name the time too when the next one is later the same day.
  const time = g.next?.start.slice(0, 10) === off.start.slice(0, 10) ? `, ${clock(off.start)}` : "";
  return `<b class="off">${date(off.start)}${time} ${more.length ? `and ${more.length} more are` : "is"} cancelled</b>`;
};
const nextLine = (g, n = g.dates.filter(e => !e.cancelled).length) => [warning(g), g.next && `Next: ${date(g.next.start)}, ${clock(g.next.start)}${n > 1 ? ` · ${n} dates` : ""}`].filter(Boolean).join("<br>");
const box = (url, tag, name, lines, next) => `<li><a class="card" href="${esc(url)}" data-link><span class="day" aria-hidden="true">${tag}</span><span class="body"><strong>${esc(name)}</strong>
    ${lines.map((l, i) => `<span${i ? "" : ' class="when"'}>${esc(l)}</span>`).join("")}<span class="muted">${next}</span></span></a></li>`;
const card = g => box(groupUrl(g.id), tile(g), g.name, [g.schedule, where(g)], nextLine(g));
// The same group, showing only some weekdays.
function only(g, days) {
  const dates = g.dates.filter(e => days.includes(day(e.start)));
  return { ...g, dates, days: g.days.filter(d => days.includes(d)), next: dates.find(e => !e.cancelled), schedule: schedule(g.events.filter(e => days.includes(day(e.start))), g.ongoing) };
}
function followed([id, f]) {
  const g = groups.find(x => x.id === id), one = f.days !== "all" && f.days.length === 1 ? f.days[0] : null;
  const v = g && (f.days === "all" ? g : only(g, f.days));
  if (v?.dates.length) return { v, html: box(groupUrl(id, one), tile(v), v.name, [v.schedule, where(v)], nextLine(v)) };
  return { html: box(groupUrl(id), "–", f.name, [f.days === "all" ? "No dates listed right now" : `No ${f.days.map(d => WEEKDAYS[d]).join(" or ")} dates listed right now`, f.place], "Nothing in the next two weeks") };
}

// ---------- map ----------
// Leaflet is fetched only when someone opens the map, so the list stays quick.
const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/leaflet";
let leaflet, map, lastView;
const tag = (name, props) => new Promise((ok, no) => document.head.append(Object.assign(document.createElement(name), props, { crossOrigin: "", onload: ok, onerror: no })));
const loadLeaflet = () => leaflet ??= Promise.all([
  tag("link", { rel: "stylesheet", href: `${LEAFLET}.css`, integrity: "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" }),
  tag("script", { src: `${LEAFLET}.js`, integrity: "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" }),
]).catch(e => { leaflet = null; throw e; });
function closeMap() { map?.remove(); map = null; }

function drawMap(el, found, mine, key) {
  if (!map) {
    map = L.map(el).setView([40.71, -73.95], 10);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
    map.pinLayer = L.layerGroup().addTo(map);
    map.on("moveend", () => { lastView = { key: map.key, center: map.getCenter(), zoom: map.getZoom() }; });
  }
  map.invalidateSize({ animate: false, pan: false });
  const back = lastView?.key === key ? lastView : null;
  map.key = key;
  map.pinLayer.clearLayers();
  for (const p of found) {
    const n = p.groups.length, title = n > 1 ? `${p.name}: ${n} groups` : `${p.groups[0].name}, ${p.name}`;
    L.marker(p.point, { title, alt: title, riseOnHover: true, icon: L.divIcon({ className: `pin${p.groups.some(g => mine[g.id]) ? " yours" : ""}`, html: n > 1 ? n : "", iconSize: [26, 26] }) })
      .bindPopup(`<strong>${esc(p.name)}</strong><ul>${p.groups.map(g => `<li><a href="${esc(groupUrl(g.id))}" data-link>${esc(g.name)}</a><br>${esc(g.schedule)}<br><span class="muted">${nextLine(g, 1)}</span></li>`).join("")}</ul>`, { maxHeight: 260, minWidth: 210 })
      .addTo(map.pinLayer);
  }
  // Coming back from a group keeps the spot they had zoomed to. New filters move the map to fit the results.
  if (back) map.setView(back.center, back.zoom, { animate: false });
  else if (found.length) map.fitBounds(found.map(p => p.point), { padding: [36, 36], maxZoom: 14, animate: false });
}

// ---------- pages ----------
function home() {
  document.title = TITLE;
  const p = new URLSearchParams(location.search), mine = follows();
  const options = (list, chosen) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === chosen ? " selected" : ""}>${esc(t)}</option>`).join("");
  const values = pick => [...new Set(groups.flatMap(pick))].filter(Boolean).sort().map(v => [v, v]);
  const cards = Object.entries(mine).map(followed).sort((a, b) => !a.v - !b.v || (a.v ? byNext(a.v, b.v) : 0));
  main.innerHTML = `${cards.length ? `<h1>Your groups</h1><ul class="grid mine">${cards.map(c => c.html).join("")}</ul><h2 class="find">Find more groups</h2>`
    : `<h1>Find a group in your park</h1><p class="lead">Regular classes, runs and activities. Follow one and it stays at the top of this page.</p>`}
    <form class="filters" role="search">
      <label>Search <input type="search" name="q" value="${esc(p.get("q"))}" placeholder="Yoga, birding, a park name"></label>
      <label>Borough <select name="borough"><option value="">All boroughs</option>${options(values(g => g.borough), p.get("borough"))}</select></label>
      <label>Day <select name="day"><option value="">Any day</option>${options([1, 2, 3, 4, 5, 6, 0].map(i => [i, WEEKDAYS[i]]), p.get("day"))}</select></label>
      <label>Activity <select name="activity"><option value="">Any activity</option>${options(values(g => g.activities), p.get("activity"))}</select></label>
      <fieldset><legend>Also show</legend>
        <label><input type="checkbox" name="once" value="1"${p.get("once") ? " checked" : ""}> Events without a regular day</label>
        <label><input type="checkbox" name="exhibits" value="1"${p.get("exhibits") ? " checked" : ""}> Exhibits and shows</label></fieldset>
    </form>
    <div class="bar"><p class="muted" id="count" role="status"></p>
      <div class="days" role="group" aria-label="Show results as"><button data-view="list">List</button><button data-view="map">Map</button></div></div>
    <div id="map" hidden></div>
    <ul class="grid" id="grid"></ul><button class="btn more" id="more" hidden>Show more groups</button>`;
  const $ = s => main.querySelector(s), form = $("form"), more = $("#more");
  let shown = 60, view = p.get("view") === "map" ? "map" : "list";
  const draw = () => {
    const f = Object.fromEntries(new FormData(form)), words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = f.q.trim() || f.borough || f.day || f.activity;
    const hits = groups.filter(g => (g.ongoing ? f.exhibits : g.repeats || f.once) && (!f.borough || g.borough === f.borough)
      // Followed groups are already at the top, so they only appear here in a search.
      && (view === "map" || filtered || g.program || !mine[g.id]) && (!f.day || g.dates.some(e => day(e.start) === +f.day)) && (!f.activity || g.activities.includes(f.activity))
      && words.every(w => [g.name, g.place, g.borough, ...g.dates.flatMap(e => [e.title, e.location]), ...g.activities].join(" ").toLowerCase().includes(w)));
    const asMap = view === "map";
    main.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === view));
    $("#map").hidden = !asMap; $("#grid").hidden = asMap;
    const q = new URLSearchParams(Object.entries({ ...f, view: asMap ? "map" : "" }).filter(([, v]) => v));
    history.replaceState(history.state, "", q.size ? `?${q}` : "./");
    if (asMap) {
      more.hidden = true;
      const { pins: found, unplaced } = pins(hits, e => !f.day || day(e.start) === +f.day);
      $("#count").textContent = !hits.length ? "Nothing matches. Try fewer filters."
        : `${plural(hits.length - unplaced.length, "group")} at ${plural(found.length, "spot")}${unplaced.length ? `. ${unplaced.length} more without a map location ${unplaced.length === 1 ? "is" : "are"} in the list.` : ""}`;
      const el = $("#map"), latest = el.latest = {};
      loadLeaflet().then(() => { if (el.isConnected && !el.hidden && el.latest === latest) { drawMap(el, found, mine, q.toString()); } })
        .catch(e => { console.error(e); if (el.isConnected) el.innerHTML = "<p>The map couldn't load. Try again, or use the list.</p>"; });
      return;
    }
    const list = [...Map.groupBy(hits, g => g.program ?? g.id).values()].map(places => {
      const [g] = places;
      if (places.length === 1) return { g, html: card(g) };
      const boroughs = [...new Set(places.map(x => x.borough).filter(Boolean))];
      return { g, html: box(`?program=${g.program}`, `${places.length}<br>places`, g.name, ["Pick a place to see its times", boroughs.length > 2 ? "Across the city" : boroughs.join(" and ")], `Next: ${date((g.next ?? g.dates[0]).start)}, ${clock((g.next ?? g.dates[0]).start)}`) };
    });
    $("#count").textContent = list.length ? plural(list.length, f.once || f.exhibits ? "result" : "group") : "Nothing matches. Try fewer filters.";
    $("#grid").innerHTML = list.slice(0, shown).map(x => x.html).join("");
    more.hidden = list.length <= shown;
  };
  form.addEventListener("input", () => { shown = 60; draw(); });
  form.addEventListener("submit", e => e.preventDefault());
  main.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => { view = b.dataset.view; draw(); }));
  more.addEventListener("click", () => { shown += 60; draw(); });
  draw();
}

function program(p) {
  document.title = `${p.name} · ${TITLE}`;
  const places = groups.filter(g => g.program === p.id).sort((a, b) => a.place.localeCompare(b.place));
  const boroughs = Map.groupBy(places, g => g.borough ?? "Other places");
  main.innerHTML = `<a class="back" href="./" data-link data-back="home">All groups</a><h1>${esc(p.name)}</h1><p class="lead">${places.length ? `Choose from ${plural(places.length, "place")}.` : "No dates listed in the next two weeks."}</p>
    ${[...boroughs].sort(([a], [b]) => a.localeCompare(b)).map(([b, list]) => `<h2 class="find">${esc(b)}</h2><ul class="grid">${list.map(g => box(groupUrl(g.id), tile(g), g.place, [g.schedule], nextLine(g))).join("")}</ul>`).join("")}`;
}

function row(e, g) {
  const spot = e.location && e.location !== g.place ? `${esc(e.location)} · ` : "";
  return `<li${e.cancelled ? ' class="cancelled"' : ""}><div class="tile">${fmt(e.start, { month: "short" })}<b>${fmt(e.start, { day: "numeric" })}</b></div><div>
    <p class="t">${e.cancelled ? '<span class="off">Cancelled</span> ' : ""}${fmt(e.start, { weekday: "long" })}, ${clock(e.start)}${e.end ? ` – ${clock(e.end)}` : ""}</p>
    ${e.ages ? `<p>Ages ${esc(e.ages)}</p>` : ""}${e.instructor ? `<p>With ${esc(e.instructor)}</p>` : ""}
    <p class="muted">${spot}${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">NYC Parks page</a>` : ""}${e.register && !e.cancelled ? ` · <a href="${esc(e.register)}" target="_blank" rel="noopener">Register</a>` : ""}</p>
    ${e.note && !e.cancelled ? `<p class="muted">${esc(e.note)}</p>` : ""}</div></li>`;
}

function page(all) {
  const asked = new URLSearchParams(location.search).get("day"), chosen = all.days.find(d => String(d) === asked) ?? null;
  const g = chosen === null ? all : only(all, [chosen]);
  document.title = `${g.name} · ${g.place}`;
  const e = g.next ?? g.dates[0], on = g.dates.filter(x => !x.cancelled), image = g.dates.find(x => x.image)?.image;
  const spots = [...new Map(g.dates.map(x => [x.location, x])).values()], p = PROGRAMS.find(x => x.id === g.program);
  const days = follows()[g.id]?.days, isOn = following(g, chosen), label = chosen === null ? "" : ` ${WEEKDAYS[chosen]}s`;
  main.innerHTML = `${p ? `<a class="back" href="?program=${p.id}" data-link data-back="program">All ${esc(p.name)} places</a>` : `<a class="back" href="./" data-link data-back="home">All groups</a>`}
    <div class="hero${image ? "" : " plain"}"><div><h1>${esc(g.name)}</h1><p><strong>${esc(g.schedule)}</strong></p><p>${esc(where(g))}</p>
      ${g.activities.length ? `<p class="muted">${esc(g.activities.join(", "))}</p>` : ""}
      ${all.days.length > 1 && !all.ongoing ? `<div class="days" role="group" aria-label="Show dates on">${[null, ...all.days].map(d => `<button data-day="${d ?? ""}" aria-pressed="${d === chosen}">${d === null ? "All days" : WEEKDAYS[d]}</button>`).join("")}</div>` : ""}
      <p><button class="btn${isOn ? " on" : ""}" id="follow">${isOn ? `Following${days === "all" && all.days.length > 1 ? " all days" : label} – Unfollow` : `Follow${label}`}</button></p>
      <p class="muted small" id="saved">${isOn ? "It's at the top of your home page, in this browser only." : "Keeps this group at the top of your home page, in this browser only."}</p></div>${image ? `<img class="pic" src="${esc(image)}" alt="">` : ""}</div>
    <div class="cols"><div><h2>${on.length ? plural(on.length, "date") : "No dates going ahead"} in the next two weeks</h2>
        <ol class="dates">${g.dates.map(x => row(x, g)).join("")}</ol>
        <section class="about"><h2>About</h2>${e.about.map(t => `<p>${esc(t)}</p>`).join("")}</section></div>
      <aside class="side"><section><h2>Where</h2>${spots.map(x => `<p><strong>${esc(x.location || g.place)}</strong></p>
          ${x.point ? `<p><a href="https://www.google.com/maps/search/?api=1&query=${x.point.join(",")}" target="_blank" rel="noopener">Open in Maps</a></p>` : ""}`).join("")}
          ${e.phone ? `<p>Phone: ${esc(e.phone)}</p>` : ""}</section>
        ${on.length ? `<section><h2>Keep the dates</h2><p class="muted">Adds the dates listed here to your calendar. It won't update if they change.</p><button class="btn" id="ics">Download calendar file</button></section>` : ""}</aside></div>`;
  const again = focus => { page(all); main.querySelector(focus)?.focus(); };
  main.querySelectorAll("[data-day]").forEach(b => b.addEventListener("click", () => {
    history.replaceState(history.state, "", groupUrl(g.id, b.dataset.day || null));
    again(`[data-day="${b.dataset.day}"]`);
  }));
  main.querySelector("#follow").addEventListener("click", () => {
    // Someone following all days unfollows the whole group, whichever day is showing.
    const saved = follow(all, isOn && days === "all" ? null : chosen, !isOn);
    if (saved) again("#follow"); else main.querySelector("#saved").textContent = "Your browser is blocking saved data, so this can't be followed.";
  });
  main.querySelector("#ics")?.addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([calendar(g, on)], { type: "text/calendar" }));
    a.download = `${g.id}.ics`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

function missing(id) {
  const f = follows()[id];
  document.title = f?.name ?? TITLE;
  main.innerHTML = `<h1>${f ? esc(f.name) : "No dates listed right now"}</h1><p>${f ? `${esc(f.place)}. ` : ""}This group has nothing in the next two weeks. It may come back later, or NYC Parks may have renamed it. <a href="./" data-link data-back="home">See all groups</a></p>
    ${f ? `<button class="btn" id="follow">Unfollow</button>` : ""}`;
  main.querySelector("#follow")?.addEventListener("click", () => { follow({ id }, null, false); missing(id); });
}

function route() {
  closeMap();
  const q = new URLSearchParams(location.search), id = q.get("group"), p = PROGRAMS.find(x => x.id === q.get("program"));
  if (p) return program(p);
  if (!id) return home();
  const g = groups.find(x => x.id === id);
  if (g) page(g); else missing(id);
}

const pageKind = () => { const q = new URLSearchParams(location.search); return q.has("group") ? "group" : q.has("program") ? "program" : "home"; };
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-link]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  // Going back to the page they came from keeps its filters.
  if (a.dataset.back && history.state?.from === a.dataset.back) return history.back();
  history.pushState({ from: pageKind() }, "", a.href);
  scrollTo(0, 0); route();
});
document.addEventListener("error", e => { if (e.target.matches?.("img.pic")) e.target.remove(); }, true);
addEventListener("popstate", route);
load().then(route).catch(e => {
  console.error(e);
  main.innerHTML = `<h1>Couldn't load events</h1><p>The city's data service didn't respond. Reload to try again, or see <a href="https://www.nycgovparks.org/events">NYC Parks events</a>.</p>`;
});
