// Turns the city's flat list of park events into groups. No page code here, so tests.html can check it.

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const BOROUGH = { B: "Brooklyn", M: "Manhattan", Q: "Queens", R: "Staten Island", X: "Bronx" };
const NAMED = { amp: "&", nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">" };

// ---------- text ----------
export const decode = s => String(s ?? "")
  .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n))
  .replace(/&(amp|nbsp|quot|apos|lt|gt);/g, (m, n) => NAMED[n])
  .replace(/[\s\u00a0]+/g, " ").trim();

export const slug = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/['’®™]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Paragraph breaks were lost when the city removed the HTML: "...Saturdays!This class...".
export const paragraphs = s => decode(s).replace(/([a-z0-9)][.!?:]["”]?)(?=[A-Z][a-z]*[ ,'’])/g, "$1\n").split("\n");

const link = u => { const v = typeof u === "object" ? u?.url : u; return /^https?:\/\//i.test(v ?? "") ? v.replace(/^http:/i, "https:") : null; };

// ---------- times ----------
// The data holds New York wall-clock times with no offset. Date.UTC is used only as a neutral calendar.
export const day = iso => new Date(iso.slice(0, 10) + "T00:00:00Z").getUTCDay();
const daysBetween = (a, b) => (Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5;
export const nyWall = ms => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "medium" })
  .format(ms).replace(" ", "T");
export const toUtc = wall => { const t = Date.parse(wall + "Z"), guess = t + 5 * 36e5; return guess - (Date.parse(nyWall(guess) + "Z") - t); };
export const clock = iso => { const h = +iso.slice(11, 13); return `${h % 12 || 12}:${iso.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };

// ---------- places ----------
const inside = ([x, y], ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
export const boroughAt = (point, shapes) => point
  && Object.keys(shapes).find(name => shapes[name].some(ring => inside([point[1], point[0]], ring))) || null;

// ---------- events ----------
export function parse(row, shapes) {
  const raw = decode(row.title), title = raw.replace(/^cancell?ed\b[\s:–-]*/i, "");
  const at = /(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/.exec(row.coordinates ?? "");
  const ages = /\bages?\b[:\s]*(\d[^)]*)/i.exec(title)?.[1].replace(/\s*(?:to|-|–)\s*/, "–").replace(/[.\s]+$/, "") ?? null;
  const point = at ? [+at[1], +at[2]] : null;
  const park = decode(row.parknames), location = decode(row.location);
  const start = row.starttime.slice(0, 19), end = row.endtime?.slice(0, 19);
  return {
    id: String(row.guid), title: title || raw, cancelled: title !== raw, ages, start, end: end > start ? end : null,
    place: park || location || "Location to be announced", location, point,
    borough: BOROUGH[row.parkids?.[0]?.toUpperCase()] ?? boroughAt(point, shapes),
    about: paragraphs(row.description), instructor: decode(row.instructor), phone: decode(row.contact_phone),
    activities: decode(row.categories).split("|").map(s => s.trim()).filter(Boolean),
    url: link(row.link), register: link(row.registration_url), note: decode(row.registration_description), image: link(row.image),
  };
}

// ---------- groups ----------
// Programs that run at many places under slightly different titles. Each is one card that opens to its places.
export const PROGRAMS = [
  { id: "jr-knicks", name: "Jr. Knicks Basketball Clinics", match: /^jr\.? knicks\b/i },
  { id: "nyrr-open-run", name: "NYRR Open Run", match: /^nyrr open run\b/i, place: /^nyrr open run:\s*(.+)/i },
];
const ACTIVE = /fitness|sports|exercise|dance|running|yoga/i;
const short = d => WEEKDAYS[d].slice(0, 3);
const mondayFirst = (a, b) => (a + 6) % 7 - (b + 6) % 7;
const daysOf = events => [...new Set(events.map(e => day(e.start)))].sort(mondayFirst);
const datesOf = events => [...new Set(events.map(e => e.start.slice(0, 10)))];
// Dates that share a weekday and start time.
const slots = events => [...Map.groupBy(events, e => `${day(e.start)} ${e.start.slice(11, 16)}`).values()];

// One group per activity and place. Its days and times are listed inside it.
export function group(events) {
  const found = Map.groupBy(events, e => {
    const program = PROGRAMS.find(p => p.match.test(e.title));
    return `${slug(e.place)}-${program?.id ?? slug(e.title)}`;
  });
  return [...found].map(([id, list]) => make(id, list.sort((a, b) => a.start.localeCompare(b.start))));
}

function make(id, events) {
  const e = events.find(x => !x.cancelled) ?? events[0], days = daysOf(events);
  const program = PROGRAMS.find(p => p.match.test(e.title)) ?? null;
  const activities = [...new Set(events.flatMap(x => x.activities))].sort();
  // Exhibits, shows and open hours are places to visit, not groups that meet.
  const ongoing = !program && (/\bexhibit|\bopen hours\b/i.test(e.title) || (days.length >= 4 && !activities.some(a => ACTIVE.test(a))));
  return { id, name: program?.name ?? e.title, program: program?.id ?? null, place: program?.place?.exec(e.title)?.[1] ?? e.place, borough: e.borough, events, days, activities, ongoing,
    schedule: schedule(events, ongoing), repeats: slots(events).some(s => datesOf(s).length > 1) };
}

export function schedule(events, ongoing = false) {
  if (ongoing && daysOf(events).length >= 4) return "Several days a week";
  const regular = slots(events).filter(s => datesOf(s).length > 1);
  if (!regular.length) { const n = datesOf(events).length; return n > 1 ? `${n} dates listed` : "One date listed"; }
  const weekly = s => datesOf(s).some((d, i, all) => i && daysBetween(all[i - 1], d) === 7);
  const suffix = regular.every(weekly) ? "" : ", not every week";
  if (regular.length === 1) return `${WEEKDAYS[day(regular[0][0].start)]}s at ${clock(regular[0][0].start)}${suffix}`;
  // Days with the same times are listed together: "Tue, Thu at 7:30 AM; Sat at 8:30 AM".
  const times = d => regular.filter(s => day(s[0].start) === d).map(s => s[0].start.slice(11, 16)).sort().join();
  const days = daysOf(regular.flat()), together = Map.groupBy(days, times);
  if (together.size > 2 || [...together.keys()].some(t => t.includes(","))) return `${days.map(short).join(", ")} at various times${suffix}`;
  return [...together].map(([t, list]) => `${list.map(short).join(", ")} at ${clock(`0000-00-00T${t}`)}`).join("; ") + suffix;
}

// Dates still to come, or under way. A date with no end time counts until it starts.
export const upcoming = (g, now) => g.events.filter(e => (e.end ?? e.start) >= now);

// Cancelled dates that fall before the next one going ahead, so a card doesn't silently skip them. All of them, if none is.
export const calledOff = dates => { const next = dates.findIndex(e => !e.cancelled); return next < 0 ? dates : dates.slice(0, next); };

// ---------- map ----------
// One pin per spot, with every group that meets there. Spots within about 10 metres share a pin.
export function pins(groups, wanted = () => true) {
  const found = new Map(), unplaced = [];
  for (const g of groups) {
    const dates = g.dates.filter(e => wanted(e) && e.point && e.point[0] > 40.4 && e.point[0] < 41 && e.point[1] > -74.4 && e.point[1] < -73.6);
    if (!dates.length) unplaced.push(g);
    for (const e of dates) {
      const key = e.point.map(n => n.toFixed(4)).join();
      if (!found.has(key)) found.set(key, { point: e.point, name: e.location || g.place, groups: [] });
      const pin = found.get(key);
      if (!pin.groups.includes(g)) pin.groups.push(g);
    }
  }
  return { pins: [...found.values()], unplaced };
}

// ---------- calendar file ----------
export function calendar(g, events, stamp = Date.now()) {
  const utc = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");
  const esc = s => s.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
  const fold = line => { let out = "", n = 0; for (const c of line) { const b = new TextEncoder().encode(c).length; if (n + b > 73) { out += "\r\n "; n = 1; } out += c; n += b; } return out; };
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//nyparks-groups//EN", "METHOD:PUBLISH", "X-WR-CALNAME:" + esc(`${g.name} (${g.place})`)];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.id}@nyparks-groups`, "DTSTAMP:" + utc(stamp), "DTSTART:" + utc(toUtc(e.start)));
    if (e.end) lines.push("DTEND:" + utc(toUtc(e.end)));
    lines.push("SUMMARY:" + esc(e.title), "LOCATION:" + esc([...new Set([e.location, e.place])].filter(Boolean).join(", ")));
    if (e.url) lines.push("URL:" + e.url);
    if (e.cancelled) lines.push("STATUS:CANCELLED");
    lines.push("END:VEVENT");
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
