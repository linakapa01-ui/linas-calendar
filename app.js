const STORAGE_KEY = "linas-calendar-v1";
const VIEW_KEY = "linas-view";
const LOOK_KEY = "linas-look";
const DEFAULT_LOOK = { color: "#6a35a8", background: "#f4eff8", logo: "" };
const BRAND_COLORS = ["#6a35a8", "#7c3aed", "#a14d78", "#9a3412", "#0f766e", "#1d4ed8", "#111827"];
const PAPER_COLORS = ["#f4eff8", "#ffffff", "#f7f3ee", "#e7f0ea", "#1c1428"];

const BUILTIN = [
  { id: "pilates", label: "Pilates", color: "#7040c8" },
  { id: "doctor", label: "Γιατρός", color: "#a14d78" },
  { id: "personal", label: "Προσωπικό", color: "#4d4a96" },
  { id: "leave", label: "Άδεια", color: "#0f766e" },
  { id: "other", label: "Άλλο", color: "#8d74a8" }
];

const STATUS = {
  waiting: "Αναμονή",
  shipped: "Στο δρόμο",
  delivered: "Ήρθε"
};

const WEEKDAYS = ["Δε", "Τρ", "Τε", "Πε", "Πα", "Σα", "Κυ"];

const state = load();
let look = loadLook();
let view = readView();
let cursor = startOfMonth(new Date());
let selected = todayISO();
let orderFilter = "open";
let orderQuery = "";
let deferredPrompt = null;
let toastTimer = 0;

const longDate = new Intl.DateTimeFormat("el-GR", { weekday: "long", day: "numeric", month: "long" });
const monthTitle = new Intl.DateTimeFormat("el-GR", { month: "long", year: "numeric" });
const shortDate = new Intl.DateTimeFormat("el-GR", { weekday: "short", day: "numeric", month: "short" });
const dayMonth = new Intl.DateTimeFormat("el-GR", { day: "numeric", month: "short" });

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "");
    const categories = Array.isArray(raw.categories) ? raw.categories.map(cleanCategory).filter(Boolean) : [];
    const known = categoryIds(categories);
    return {
      categories,
      events: Array.isArray(raw.events) ? raw.events.map((item) => cleanEvent(item, known)).filter(Boolean) : [],
      orders: Array.isArray(raw.orders) ? raw.orders.map(cleanOrder).filter(Boolean) : []
    };
  } catch {
    return { categories: [], events: [], orders: [] };
  }
}

function readView() {
  const saved = localStorage.getItem(VIEW_KEY);
  return ["today", "calendar", "orders"].includes(saved) ? saved : "today";
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    toast("Δεν χώρεσε στη μνήμη του browser");
  }
}

function commit() {
  persist();
  render();
}

function loadLook() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOOK_KEY) || "");
    return {
      color: safeHex(raw.color, DEFAULT_LOOK.color),
      background: safeHex(raw.background, DEFAULT_LOOK.background),
      logo: validLogo(raw.logo)
    };
  } catch {
    return { ...DEFAULT_LOOK };
  }
}

function validLogo(value) {
  return typeof value === "string" && value.startsWith("data:image/") && value.length < 500000 ? value : "";
}

function safeHex(value, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(String(value || "")) ? String(value) : fallback;
}

function hexToRgb(hex) {
  const n = hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16));
}

function rgbToHex(r, g, b) {
  return `#${[r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("")}`;
}

function mix(a, b, t) {
  const from = hexToRgb(a);
  const to = hexToRgb(b);
  return rgbToHex(
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
    from[2] + (to[2] - from[2]) * t
  );
}

function luminance(hex) {
  const channels = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function setLook(next) {
  const previous = look;
  look = {
    color: safeHex(next.color ?? look.color, DEFAULT_LOOK.color),
    background: safeHex(next.background ?? look.background, DEFAULT_LOOK.background),
    logo: next.logo === undefined ? look.logo : validLogo(next.logo)
  };
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(look));
  } catch {
    look = previous;
    toast("Δεν χώρεσε. Δοκίμασε μικρότερη εικόνα.");
  }
  applyLook();
  syncLookControls();
}

function applyLook() {
  const color = look.color;
  const bg = look.background;
  const dark = luminance(bg) < 0.4;
  const root = document.documentElement;
  root.style.setProperty("--violet", color);
  root.style.setProperty("--violet-deep", dark ? mix(color, "#ffffff", 0.18) : mix(color, "#000000", 0.28));
  root.style.setProperty("--lilac", dark ? mix(color, bg, 0.55) : mix(color, "#ffffff", 0.88));
  root.style.setProperty("--bg", bg);
  root.style.setProperty("--card", dark ? mix(bg, "#ffffff", 0.1) : "#fffcff");
  root.style.setProperty("--ink", dark ? "#f6f1fb" : "#2a1840");
  root.style.setProperty("--muted", dark ? mix(color, "#ffffff", 0.72) : "#6d5a82");
  root.style.setProperty("--line", dark ? "rgba(255,255,255,.16)" : mix(color, "#ffffff", 0.78));
  root.style.setProperty("--wash", mix(color, bg, 0.35));
  root.style.setProperty("--wash-2", mix(color, "#ffffff", 0.62));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? bg : mix(color, "#000000", 0.28));
  paintLogo();
}

function syncLookControls() {
  document.querySelectorAll("[data-action='swatch-color']").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.color.toLowerCase() === look.color.toLowerCase());
  });
  document.querySelectorAll("[data-action='swatch-paper']").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.color.toLowerCase() === look.background.toLowerCase());
  });
  const color = document.querySelector('input[data-look="color"]');
  const paper = document.querySelector('input[data-look="background"]');
  if (color && document.activeElement !== color) color.value = look.color;
  if (paper && document.activeElement !== paper) paper.value = look.background;
}

function paintLogo() {
  ["logo-mark", "logo-mobile", "logo-preview"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.replaceChildren();
    if (look.logo) {
      const img = document.createElement("img");
      img.src = look.logo;
      img.alt = "";
      el.appendChild(img);
    } else {
      el.textContent = "L";
    }
  });
  const icon = document.querySelector('link[rel="icon"]');
  if (icon) icon.href = look.logo || "icons/icon-192.png";
}

function readLogo(file) {
  if (!file || !String(file.type || "").startsWith("image/")) {
    toast("Διάλεξε εικόνα");
    return;
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const scale = Math.max(size / img.width, size / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    URL.revokeObjectURL(url);
    setLook({ logo: canvas.toDataURL("image/jpeg", 0.86) });
    toast("Το logo μπήκε");
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    toast("Η εικόνα δεν διαβάζεται");
  };
  img.src = url;
}

function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function iso(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function todayISO() {
  return iso(new Date());
}

function fromISO(value) {
  const [y, m, d] = String(value).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

const holidayYears = new Map();

function orthodoxEaster(year) {
  const a = year % 19;
  const b = year % 4;
  const c = year % 7;
  const d = (19 * a + 15) % 30;
  const e = (2 * b + 4 * c + 6 * d + 6) % 7;
  const f = d + e;
  const month = f <= 9 ? 3 : 4;
  const day = f <= 9 ? f + 22 : f - 9;
  return addDays(new Date(year, month - 1, day), 13);
}

function holidaysFor(year) {
  if (holidayYears.has(year)) return holidayYears.get(year);
  const easter = orthodoxEaster(year);
  const map = new Map();
  const add = (date, name) => {
    const key = date instanceof Date ? iso(date) : date;
    const prev = map.get(key);
    map.set(key, prev ? `${prev} · ${name}` : name);
  };
  add(`${year}-01-01`, "Πρωτοχρονιά");
  add(`${year}-01-06`, "Θεοφάνεια");
  add(addDays(easter, -48), "Καθαρά Δευτέρα");
  add(`${year}-03-25`, "25η Μαρτίου");
  add(addDays(easter, -2), "Μεγάλη Παρασκευή");
  add(easter, "Πάσχα");
  add(addDays(easter, 1), "Δευτέρα του Πάσχα");
  add(`${year}-05-01`, "Πρωτομαγιά");
  add(addDays(easter, 50), "Αγίου Πνεύματος");
  add(`${year}-08-15`, "Δεκαπενταύγουστος");
  add(`${year}-10-28`, "28η Οκτωβρίου");
  add(`${year}-12-25`, "Χριστούγεννα");
  add(`${year}-12-26`, "Σύναξη της Θεοτόκου");
  holidayYears.set(year, map);
  return map;
}

function holidayOn(dateStr) {
  if (!isISO(dateStr)) return "";
  return holidaysFor(Number(dateStr.slice(0, 4))).get(dateStr) || "";
}

function holidayNote(dateStr) {
  const name = holidayOn(dateStr);
  if (!name) return "";
  return `<p class="holiday-note"><i class="mark holiday-mark"></i><span>${esc(name)}</span></p>`;
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function cap(value) {
  const text = String(value || "");
  return text ? text.charAt(0).toLocaleUpperCase("el") + text.slice(1) : text;
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isISO(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "");
}

function isTime(value) {
  return /^\d{2}:\d{2}$/.test(value || "");
}

function cleanCategory(raw) {
  if (!raw || typeof raw !== "object") return null;
  const label = String(raw.label || "").trim().slice(0, 24);
  const id = /^c_[a-z0-9]{6,16}$/.test(raw.id) ? raw.id : "";
  if (!label || !id || BUILTIN.some((item) => item.id === id)) return null;
  if (BUILTIN.some((item) => item.label.toLocaleLowerCase("el") === label.toLocaleLowerCase("el"))) return null;
  return { id, label, color: safeHex(raw.color, "#8d74a8") };
}

function categoryIds(extra) {
  const ids = new Set(BUILTIN.map((item) => item.id));
  (extra || []).forEach((item) => ids.add(item.id));
  return ids;
}

function allCategories() {
  const extra = (state.categories || []).filter((item) => !BUILTIN.some((built) => built.id === item.id));
  return BUILTIN.concat(extra);
}

function categoryById(id) {
  return allCategories().find((item) => item.id === id) || BUILTIN[BUILTIN.length - 1];
}

function catStyle(id) {
  return `--cat:${categoryById(id).color}`;
}

function cleanEvent(raw, known) {
  if (!raw || typeof raw !== "object") return null;
  const ids = known || categoryIds(state.categories);
  const category = ids.has(raw.category) ? raw.category : "other";
  return {
    id: String(raw.id || uid()),
    title: String(raw.title || "Ραντεβού").slice(0, 120),
    date: isISO(raw.date) ? raw.date : todayISO(),
    time: isTime(String(raw.time || "").slice(0, 5)) ? String(raw.time).slice(0, 5) : "",
    category,
    place: String(raw.place || "").slice(0, 160),
    notes: String(raw.notes || "").slice(0, 1000),
    repeat: raw.repeat === "weekly" ? "weekly" : "none",
    until: isISO(raw.until) ? raw.until : "",
    exceptions: Array.isArray(raw.exceptions) ? raw.exceptions.filter(isISO) : []
  };
}

function cleanOrder(raw) {
  if (!raw || typeof raw !== "object") return null;
  const status = ["waiting", "shipped", "delivered"].includes(raw.status) ? raw.status : "waiting";
  return {
    id: String(raw.id || uid()),
    title: String(raw.title || "Παραγγελία").slice(0, 120),
    tracking: String(raw.tracking || "").slice(0, 40),
    trackUrl: safeUrl(raw.trackUrl),
    orderUrl: safeUrl(raw.orderUrl),
    status,
    orderedAt: isISO(raw.orderedAt) ? raw.orderedAt : "",
    expectedAt: isISO(raw.expectedAt) ? raw.expectedAt : "",
    notes: String(raw.notes || "").slice(0, 1000),
    createdAt: String(raw.createdAt || new Date().toISOString())
  };
}

function safeUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  const withProto = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withProto);
    if (url.protocol === "http:" || url.protocol === "https:") return url.href;
  } catch {
    return "";
  }
  return "";
}

function isRange(event) {
  return event.repeat !== "weekly" && Boolean(event.until) && event.until > event.date;
}

function occursOn(event, dateStr) {
  if (!event || !isISO(dateStr)) return false;
  if ((event.exceptions || []).includes(dateStr)) return false;
  if (event.repeat === "weekly") {
    if (dateStr < event.date) return false;
    if (event.until && dateStr > event.until) return false;
    return fromISO(dateStr).getDay() === fromISO(event.date).getDay();
  }
  if (event.until && event.until >= event.date) return dateStr >= event.date && dateStr <= event.until;
  return event.date === dateStr;
}

function eventsOn(dateStr) {
  return state.events
    .filter((event) => occursOn(event, dateStr))
    .map((event) => ({ ...event, occurrence: dateStr }))
    .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
}

function upcomingEvents() {
  const start = addDays(fromISO(todayISO()), 1);
  const items = [];
  const seen = new Set();
  for (let i = 0; i < 45; i += 1) {
    const date = iso(addDays(start, i));
    eventsOn(date).forEach((event) => {
      if (isRange(event)) {
        if (seen.has(event.id)) return;
        seen.add(event.id);
      }
      items.push(event);
    });
    if (items.length >= 6) break;
  }
  return items.slice(0, 6);
}

function openOrders() {
  return state.orders.filter((order) => order.status !== "delivered");
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Καλημέρα";
  if (hour < 18) return "Καλησπέρα";
  return "Καλό βράδυ";
}

function relDay(dateStr) {
  if (dateStr === todayISO()) return "Σήμερα";
  if (dateStr === iso(addDays(fromISO(todayISO()), 1))) return "Αύριο";
  return cap(shortDate.format(fromISO(dateStr)));
}

function prettyDate(dateStr) {
  if (!dateStr) return "";
  return cap(dayMonth.format(fromISO(dateStr)));
}

function categoryLabel(id) {
  return categoryById(id).label;
}

function eventMeta(event) {
  const category = categoryLabel(event.category);
  const sameAsTitle = category.toLocaleLowerCase("el") === event.title.trim().toLocaleLowerCase("el");
  const range = isRange(event) ? `έως ${prettyDate(event.until)}` : "";
  return [event.place, event.repeat === "weekly" ? "κάθε εβδομάδα" : "", range, sameAsTitle ? "" : category]
    .filter(Boolean)
    .join(" · ");
}

function expectLabel(order) {
  if (order.status === "delivered") return "Ήρθε";
  if (!order.expectedAt) return "Χωρίς ημέρα παράδοσης";
  const rel = relDay(order.expectedAt);
  if (rel === "Σήμερα" || rel === "Αύριο") return `Αναμένεται ${rel.toLocaleLowerCase("el")}`;
  return `Αναμένεται ${rel}`;
}

function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}

function render() {
  const search = document.getElementById("order-search");
  const focusSearch = document.activeElement === search;
  const range = focusSearch ? [search.selectionStart, search.selectionEnd] : null;

  document.getElementById("view-today").innerHTML = view === "today" ? todayHTML() : "";
  document.getElementById("view-calendar").innerHTML = view === "calendar" ? calendarHTML() : "";
  document.getElementById("view-orders").innerHTML = view === "orders" ? ordersHTML() : "";
  document.getElementById("view-today").classList.toggle("is-active", view === "today");
  document.getElementById("view-calendar").classList.toggle("is-active", view === "calendar");
  document.getElementById("view-orders").classList.toggle("is-active", view === "orders");
  updateChrome();

  if (focusSearch && view === "orders") {
    const el = document.getElementById("order-search");
    if (el) {
      el.focus();
      el.setSelectionRange(range[0], range[1]);
    }
  }
}

function updateChrome() {
  const eyebrow = document.getElementById("eyebrow");
  const heading = document.getElementById("heading");
  const onCalendar = view === "calendar";
  document.getElementById("prev-month").hidden = !onCalendar;
  document.getElementById("next-month").hidden = !onCalendar;

  if (view === "today") {
    eyebrow.textContent = greeting();
    heading.textContent = cap(longDate.format(new Date()));
  } else if (onCalendar) {
    eyebrow.textContent = "Ημερολόγιο";
    heading.textContent = cap(monthTitle.format(cursor));
  } else {
    eyebrow.textContent = "Links, email, tracking";
    heading.textContent = "Παραγγελίες";
  }

  document.querySelectorAll(".tab").forEach((tab) => {
    const on = tab.dataset.view === view;
    tab.classList.toggle("is-on", on);
    if (on) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  });

  const badge = document.getElementById("order-badge");
  const count = openOrders().length;
  badge.hidden = count === 0;
  badge.textContent = String(count);
}

function todayHTML() {
  const today = todayISO();
  const note = holidayNote(today);
  if (!state.events.length) {
    return `${note}<section class="hero">
      <h2>Το ημερολόγιό σου.</h2>
      <p>Pilates, γιατρός, άδειες και ό,τι άλλο κλείνεις. Οι παραγγελίες μένουν στο δικό τους tab.</p>
      <div class="hero-actions">
        <button type="button" class="btn" data-action="add-event" data-date="${todayISO()}">Νέο ραντεβού</button>
      </div>
    </section>`;
  }

  const todays = eventsOn(today);
  const next = upcomingEvents();

  return `
    <section class="block" style="margin-top:0">
      <h2>Σήμερα</h2>
      ${note}
      ${todays.length ? `<div class="stack">${todays.map((event) => eventButton(event)).join("")}</div>` : `<p class="empty">${note ? "Κανένα ραντεβού σήμερα." : "Τίποτα προγραμματισμένο για σήμερα."}</p>`}
    </section>
    <section class="block">
      <h2>Επόμενα</h2>
      ${next.length ? `<div class="stack">${next.map((event) => eventButton(event, true)).join("")}</div>` : `<p class="empty">Κανένα ραντεβού τις επόμενες μέρες.</p>`}
    </section>`;
}

function eventButton(event, withDate) {
  const meta = [withDate ? relDay(event.occurrence) : "", eventMeta(event)].filter(Boolean).join(" · ");
  return `<button type="button" class="event" style="${catStyle(event.category)}" data-action="open-event" data-id="${esc(event.id)}" data-date="${esc(event.occurrence || event.date)}">
    <span class="when">${esc(event.time || "Όλη μέρα")}</span>
    <span><strong>${esc(event.title)}</strong><small>${esc(meta)}</small></span>
  </button>`;
}

function calendarHTML() {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const first = new Date(year, month, 1);
  const pad = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < pad; i += 1) cells.push(iso(new Date(year, month, 1 - (pad - i))));
  for (let day = 1; day <= days; day += 1) cells.push(iso(new Date(year, month, day)));
  while (cells.length % 7 !== 0) cells.push(iso(addDays(fromISO(cells[cells.length - 1]), 1)));

  const grid = cells.map((date) => {
    const inMonth = fromISO(date).getMonth() === month;
    const events = eventsOn(date);
    const holiday = holidayOn(date);
    const dots = events.slice(0, 3).map((event) => `<i class="mark" style="${catStyle(event.category)}"></i>`).join("");
    const label = `${cap(longDate.format(fromISO(date)))}${holiday ? `, αργία: ${holiday}` : ""}, ${events.length} ραντεβού`;
    return `<button type="button" class="day${inMonth ? "" : " out"}${holiday ? " holiday" : ""}${date === todayISO() ? " today" : ""}${date === selected ? " selected" : ""}" data-action="pick-day" data-date="${date}" aria-pressed="${date === selected}" aria-label="${esc(label)}">
      <span class="num">${fromISO(date).getDate()}</span>
      <span class="marks">${dots}</span>
    </button>`;
  }).join("");

  return `
    <div class="dow">${WEEKDAYS.map((day) => `<span>${day}</span>`).join("")}</div>
    <div class="cal-grid">${grid}</div>
    <p class="legend">
      <span><i class="mark holiday-mark"></i>Αργία</span>
      ${allCategories().map((item) => `<span><i class="mark" style="${catStyle(item.id)}"></i>${esc(item.label)}</span>`).join("")}
    </p>
    ${agendaHTML(selected)}`;
}

function agendaHTML(dateStr) {
  const events = eventsOn(dateStr);
  const note = holidayNote(dateStr);
  const jump = dateStr === todayISO() ? "" : `<button type="button" class="text-btn" data-action="jump-today">Σήμερα</button>`;
  const body = events.length
    ? `<div class="stack">${events.map(eventButton).join("")}</div>`
    : (note ? "" : `<p class="empty">Τίποτα αυτή την ημέρα.</p>`);
  return `<section class="agenda">
    <div class="agenda-head">
      <h2>${esc(relDay(dateStr))}</h2>
      <div class="inline-actions">
        ${jump}
        <button type="button" class="text-btn" data-action="add-event" data-date="${dateStr}">Ραντεβού</button>
      </div>
    </div>
    ${note}
    ${body}
  </section>`;
}

function ordersHTML() {
  const openCount = openOrders().length;
  const doneCount = state.orders.length - openCount;
  const list = visibleOrders();
  let body;
  if (!state.orders.length) {
    body = `<p class="empty">Εδώ μένουν μόνο οι παραγγελίες: link, email και tracking. Δεν ανακατεύονται με το ημερολόγιο.</p>
      <div class="inline-actions"><button type="button" class="btn btn-primary" data-action="add-order">Νέα παραγγελία</button></div>`;
  } else if (!list.length) {
    body = `<p class="empty">Τίποτα σε αυτή την προβολή.</p>`;
  } else {
    body = `<div class="stack">${list.map(orderCard).join("")}</div>`;
  }

  return `
    <input id="order-search" class="search" type="search" placeholder="Αναζήτηση σε τίτλο, tracking, link" value="${esc(orderQuery)}">
    <div class="chips">
      ${chip("open", `Ανοιχτές ${openCount}`)}
      ${chip("all", `Όλες ${state.orders.length}`)}
      ${chip("delivered", `Ήρθαν ${doneCount}`)}
    </div>
    ${body}`;
}

function chip(id, label) {
  return `<button type="button" class="chip${orderFilter === id ? " is-on" : ""}" data-action="filter" data-filter="${id}">${esc(label)}</button>`;
}

function visibleOrders() {
  const query = orderQuery.trim().toLocaleLowerCase("el");
  return state.orders.filter((order) => {
    if (orderFilter === "open" && order.status === "delivered") return false;
    if (orderFilter === "delivered" && order.status !== "delivered") return false;
    if (!query) return true;
    return [order.title, order.tracking, order.notes, order.trackUrl, order.orderUrl]
      .join(" ")
      .toLocaleLowerCase("el")
      .includes(query);
  }).sort(compareOrders);
}

function compareOrders(a, b) {
  const rank = { waiting: 0, shipped: 1, delivered: 2 };
  const byStatus = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
  if (byStatus) return byStatus;
  const byDate = (a.expectedAt || "9999-99-99").localeCompare(b.expectedAt || "9999-99-99");
  if (byDate) return byDate;
  return String(b.createdAt).localeCompare(String(a.createdAt));
}

function orderCard(order) {
  const tracking = order.tracking
    ? `<div class="track-row"><span>${esc(order.tracking)}</span><button type="button" data-action="copy-tracking" data-text="${esc(order.tracking)}">Αντιγραφή</button></div>`
    : "";
  const links = [
    order.trackUrl ? `<a href="${esc(order.trackUrl)}" target="_blank" rel="noopener noreferrer">Tracking</a>` : "",
    order.orderUrl ? `<a href="${esc(order.orderUrl)}" target="_blank" rel="noopener noreferrer">Παραγγελία</a>` : ""
  ].join("");
  const notes = order.notes ? `<p class="notes-line">${esc(order.notes)}</p>` : "";
  return `<article class="card cat-${order.status === "delivered" ? "other" : "parcel"}">
    <div class="card-top">
      <button type="button" class="title-btn" data-action="open-order" data-id="${esc(order.id)}">${esc(order.title)}</button>
      <button type="button" class="status st-${esc(order.status)}" data-action="cycle-status" data-id="${esc(order.id)}" aria-label="Κατάσταση: ${esc(STATUS[order.status])}. Πάτα για αλλαγή">${esc(STATUS[order.status])}</button>
    </div>
    ${tracking}
    <p class="meta">${esc(expectLabel(order))}</p>
    ${notes}
    ${links ? `<div class="links">${links}</div>` : ""}
  </article>`;
}

function openSheet(html) {
  const sheet = document.getElementById("sheet");
  if (sheet.open) sheet.close();
  sheet.innerHTML = html;
  sheet.showModal();
  const field = sheet.querySelector("input:not([type='hidden']):not([type='radio']):not([type='checkbox']), textarea, select");
  if (field) field.focus();
}

function closeSheet() {
  const sheet = document.getElementById("sheet");
  if (sheet.open) sheet.close();
}

function openEventForm(existing, occurrence) {
  const event = existing || null;
  const date = occurrence || event?.date || selected || todayISO();
  const weekly = event?.repeat === "weekly";
  const ranged = event ? isRange(event) : false;
  const radios = allCategories().map((item) => `
    <label class="pill">
      <input type="radio" name="category" value="${esc(item.id)}" ${(event?.category || "pilates") === item.id ? "checked" : ""}>
      <span>${esc(item.label)}</span>
    </label>`).join("");
  openSheet(`<form class="panel" data-form="event">
    <button type="button" class="close" data-action="close" aria-label="Κλείσιμο">×</button>
    <div class="panel-head"><h2>${event ? "Επεξεργασία" : "Νέο ραντεβού"}</h2></div>
    ${weekly ? `<p class="hint">Η αλλαγή ισχύει για κάθε εβδομάδα. Μπορείς να βγάλεις μόνο μία ημέρα από τη διαγραφή.</p>` : ""}
    <div class="fields">
      <input type="hidden" name="id" value="${esc(event?.id || "")}">
      <input type="hidden" name="occurrence" value="${esc(date)}">
      <label>Τίτλος<input name="title" required maxlength="120" value="${esc(event?.title || "")}" placeholder="Pilates, άδεια, δερματολόγος…"></label>
      <div class="grid2">
        <label>Ημέρα<input type="date" name="date" required value="${esc(event?.date || date)}"></label>
        <label>Ώρα<input type="time" name="time" value="${esc(event?.time || "")}"></label>
      </div>
      <div class="category-field">
        <p class="field-label">Κατηγορία</p>
        <div class="choice">${radios}</div>
      </div>
      <label>Μέρος<input name="place" maxlength="160" value="${esc(event?.place || "")}" placeholder="Στούντιο, ιατρείο…"></label>
      <label>Σημείωση<textarea name="notes" maxlength="1000">${esc(event?.notes || "")}</textarea></label>
      <label class="check"><input type="checkbox" name="repeat" ${weekly ? "checked" : ""}> Κάθε εβδομάδα</label>
      <label class="until-field">Μέχρι, προαιρετικό<input type="date" name="until" value="${esc(weekly ? event?.until || "" : "")}"></label>
      <label class="range-field">Έως<input type="date" name="rangeUntil" value="${esc(ranged ? event.until : "")}"></label>
    </div>
    <div class="form-actions">
      ${event ? `<button type="button" class="btn btn-danger" data-action="ask-delete-event">Διαγραφή</button>` : ""}
      <button type="submit" class="btn btn-primary">Αποθήκευση</button>
    </div>
    <div class="confirm" id="confirm-box" hidden>
      <p>${weekly || ranged ? "Να φύγει μόνο από αυτή την ημέρα ή από όλες;" : "Να διαγραφεί αυτό το ραντεβού;"}</p>
      <div class="confirm-actions">
        ${weekly || ranged ? `<button type="button" class="btn" data-action="skip-event" data-id="${esc(event.id)}" data-date="${esc(date)}">Μόνο αυτή</button>` : ""}
        <button type="button" class="btn btn-danger" data-action="delete-series" data-id="${esc(event?.id || "")}">${weekly || ranged ? "Όλες" : "Διαγραφή"}</button>
      </div>
    </div>
  </form>`);
}

function openOrderForm(existing, expectedDate) {
  const order = existing || null;
  const status = order?.status || "waiting";
  const options = Object.entries(STATUS).map(([id, label]) =>
    `<option value="${id}" ${status === id ? "selected" : ""}>${label}</option>`
  ).join("");
  openSheet(`<form class="panel" data-form="order">
    <button type="button" class="close" data-action="close" aria-label="Κλείσιμο">×</button>
    <div class="panel-head"><h2>${order ? "Επεξεργασία" : "Νέα παραγγελία"}</h2></div>
    <div class="paste-box">
      <label>Επικόλληση από email<textarea id="paste-mail" placeholder="Κάνε επικόλληση το email ή το μήνυμα του courier…"></textarea></label>
      <button type="button" class="btn" data-action="parse-mail">Γέμισε τα πεδία</button>
      <p class="hint">Ψάχνει link και αριθμό tracking μέσα στο κείμενο.</p>
    </div>
    <div class="fields">
      <input type="hidden" name="id" value="${esc(order?.id || "")}">
      <input type="hidden" name="createdAt" value="${esc(order?.createdAt || "")}">
      <label>Τίτλος<input name="title" maxlength="120" value="${esc(order?.title || "")}" placeholder="Κατάστημα ή τι παρήγγειλες"></label>
      <label>Αριθμός tracking<input name="tracking" maxlength="40" spellcheck="false" value="${esc(order?.tracking || "")}" placeholder="1Z… ή κωδικός αποστολής"></label>
      <label>Link tracking<input name="trackUrl" inputmode="url" value="${esc(order?.trackUrl || "")}" placeholder="https://"></label>
      <label>Link παραγγελίας<input name="orderUrl" inputmode="url" value="${esc(order?.orderUrl || "")}" placeholder="σελίδα παραγγελίας ή email"></label>
      <div class="grid2">
        <label>Κατάσταση<select name="status">${options}</select></label>
        <label>Παραγγέλθηκε<input type="date" name="orderedAt" value="${esc(order?.orderedAt || (order ? "" : todayISO()))}"></label>
      </div>
      <label>Αναμενόμενη παράδοση<input type="date" name="expectedAt" value="${esc(order?.expectedAt || expectedDate || "")}"></label>
      <label>Σημείωση<textarea name="notes" maxlength="1000" placeholder="Κομμάτι από το email, χρώμα, μέγεθος…">${esc(order?.notes || "")}</textarea></label>
    </div>
    <div class="form-actions">
      ${order ? `<button type="button" class="btn btn-danger" data-action="ask-delete-order">Διαγραφή</button>` : ""}
      <button type="submit" class="btn btn-primary">Αποθήκευση</button>
    </div>
    <div class="confirm" id="confirm-box" hidden>
      <p>Να διαγραφεί αυτή η παραγγελία;</p>
      <div class="confirm-actions">
        <button type="button" class="btn btn-danger" data-action="delete-order" data-id="${esc(order?.id || "")}">Διαγραφή</button>
      </div>
    </div>
  </form>`);
}

function openSettings() {
  let install = `<p class="hint">Άνοιξέ το μία φορά, μετά «Εγκατάσταση εφαρμογής» ή «Add to Home screen». Από την αρχική ανοίγει αμέσως, και χωρίς ίντερνετ.</p>`;
  if (isStandalone()) install = `<p class="hint">Είναι ήδη στην αρχική. Ανοίγει από το κινητό, και χωρίς ίντερνετ.</p>`;
  else if (isiOS()) install = `<p class="hint">Στο Safari πάτα κοινοποίηση και μετά «Προσθήκη στην Αρχική οθόνη». Μετά ανοίγει αμέσως, και χωρίς ίντερνετ.</p>`;
  else if (deferredPrompt) install = `<button type="button" class="btn btn-primary" data-action="install">Εγκατάσταση</button>`;

  openSheet(`<div class="panel">
    <button type="button" class="close" data-action="close" aria-label="Κλείσιμο">×</button>
    <div class="panel-head"><h2>Ρυθμίσεις</h2></div>
    <div class="look">
      <h3>Logo</h3>
      <div class="logo-row">
        <span class="mark-logo" id="logo-preview" aria-hidden="true">L</span>
        <div class="settings-actions">
          <button type="button" class="btn" data-action="pick-logo">Διάλεξε εικόνα</button>
          <button type="button" class="btn" data-action="clear-logo">Χωρίς logo</button>
        </div>
      </div>
      <input type="file" id="logo-file" accept="image/*" hidden>
      <h3>Χρώμα</h3>
      <div class="swatches">${BRAND_COLORS.map((hex) => swatch("swatch-color", hex, look.color)).join("")}</div>
      <label class="color-field">Δικό σου<input type="color" data-look="color" value="${esc(look.color)}"></label>
      <h3>Φόντο</h3>
      <div class="swatches">${PAPER_COLORS.map((hex) => swatch("swatch-paper", hex, look.background)).join("")}</div>
      <label class="color-field">Δικό σου<input type="color" data-look="background" value="${esc(look.background)}"></label>
      <button type="button" class="btn" data-action="reset-colors">Αρχικά μωβ</button>
      ${categorySettings()}
    </div>
    <p class="hint">Τα ραντεβού και οι παραγγελίες μένουν μόνο σε αυτόν τον browser. Πάρε αντίγραφο πριν αλλάξεις κινητό ή καθαρίσεις τα δεδομένα.</p>
    <div class="settings-actions">
      <button type="button" class="btn" data-action="export">Εξαγωγή αντιγράφου</button>
      <button type="button" class="btn" data-action="import">Εισαγωγή</button>
    </div>
    <div class="settings-actions">${install}</div>
  </div>`);
  paintLogo();
}

function categorySettings() {
  const rows = (state.categories || []).map((item) => `
    <li class="cat-row">
      <i class="mark" style="${catStyle(item.id)}"></i>
      <span>${esc(item.label)}</span>
      <button type="button" class="btn" data-action="delete-category" data-id="${esc(item.id)}">Αφαίρεση</button>
    </li>`).join("");
  return `
    <h3>Κατηγορίες</h3>
    <p class="hint">Pilates, γιατρός, προσωπικό, άδεια και άλλο υπάρχουν πάντα. Εδώ προσθέτεις ό,τι άλλο θέλεις.</p>
    ${rows ? `<ul class="cat-list">${rows}</ul>` : ""}
    <div class="cat-add">
      <input id="new-cat" maxlength="24" placeholder="Νέα κατηγορία">
      <input id="new-cat-color" type="color" value="#c4923a" aria-label="Χρώμα κατηγορίας">
      <button type="button" class="btn" data-action="add-category">Προσθήκη</button>
    </div>`;
}

function swatch(action, hex, current) {
  return `<button type="button" class="swatch${hex.toLowerCase() === current.toLowerCase() ? " is-on" : ""}" style="background:${hex}" data-action="${action}" data-color="${hex}" aria-label="${hex}"></button>`;
}

function saveEvent(fd) {
  const repeat = fd.get("repeat") ? "weekly" : "none";
  const rangeUntil = repeat === "none" && fd.get("category") === "leave" ? fd.get("rangeUntil") : "";
  const data = cleanEvent({
    id: fd.get("id") || uid(),
    title: fd.get("title"),
    date: fd.get("date"),
    time: fd.get("time"),
    category: fd.get("category"),
    place: fd.get("place"),
    notes: fd.get("notes"),
    repeat,
    until: repeat === "weekly" ? fd.get("until") : rangeUntil
  });
  if (!data || !String(fd.get("title") || "").trim()) return;
  if (data.until && data.until < data.date) {
    toast("Το «μέχρι» είναι πριν την πρώτη ημέρα");
    return;
  }
  const index = state.events.findIndex((event) => event.id === data.id);
  if (index >= 0 && (data.repeat === "weekly" || isRange(data))) {
    data.exceptions = (state.events[index].exceptions || []).filter((day) => {
      if (day < data.date) return false;
      if (data.until && day > data.until) return false;
      return true;
    });
  }
  if (index >= 0) state.events[index] = data;
  else state.events.push(data);
  selected = data.date;
  cursor = startOfMonth(fromISO(data.date));
  closeSheet();
  commit();
  toast("Αποθηκεύτηκε");
}

function saveOrder(fd) {
  const trackInput = String(fd.get("trackUrl") || "").trim();
  const orderInput = String(fd.get("orderUrl") || "").trim();
  const trackUrl = safeUrl(trackInput);
  const orderUrl = safeUrl(orderInput);
  if ((trackInput && !trackUrl) || (orderInput && !orderUrl)) {
    toast("Το link δεν είναι έγκυρο");
    return;
  }
  const title = String(fd.get("title") || "").trim();
  const tracking = String(fd.get("tracking") || "").trim();
  if (!title && !tracking && !trackUrl && !orderUrl) {
    toast("Βάλε τίτλο, tracking ή link");
    return;
  }
  const data = cleanOrder({
    id: fd.get("id") || uid(),
    title: title || tracking || "Παραγγελία",
    tracking,
    trackUrl,
    orderUrl,
    status: fd.get("status"),
    orderedAt: fd.get("orderedAt"),
    expectedAt: fd.get("expectedAt"),
    notes: fd.get("notes"),
    createdAt: fd.get("createdAt") || new Date().toISOString()
  });
  const index = state.orders.findIndex((order) => order.id === data.id);
  if (index >= 0) state.orders[index] = data;
  else state.orders.push(data);
  closeSheet();
  commit();
  toast("Αποθηκεύτηκε");
}

function findEvent(id) {
  return state.events.find((event) => event.id === id) || null;
}

function findOrder(id) {
  return state.orders.find((order) => order.id === id) || null;
}

function addCategory() {
  const input = document.getElementById("new-cat");
  const color = document.getElementById("new-cat-color");
  const label = String(input && input.value || "").trim().slice(0, 24);
  if (!label) {
    toast("Γράψε όνομα κατηγορίας");
    return;
  }
  const taken = allCategories().some((item) => item.label.toLocaleLowerCase("el") === label.toLocaleLowerCase("el"));
  if (taken) {
    toast("Υπάρχει ήδη");
    return;
  }
  state.categories.push({
    id: `c_${Math.random().toString(16).slice(2, 10)}`,
    label,
    color: safeHex(color && color.value, "#8d74a8")
  });
  commit();
  openSettings();
  toast("Η κατηγορία μπήκε");
}

function deleteCategory(id) {
  const item = (state.categories || []).find((entry) => entry.id === id);
  if (!item) return;
  state.categories = state.categories.filter((entry) => entry.id !== id);
  state.events.forEach((event) => {
    if (event.category === id) event.category = "other";
  });
  commit();
  openSettings();
}

function skipEvent(id, date) {
  const event = findEvent(id);
  if (!event) return;
  const ranged = isRange(event);
  if ((event.repeat === "weekly" || ranged) && isISO(date)) {
    event.exceptions = Array.from(new Set([...(event.exceptions || []), date]));
  } else {
    state.events = state.events.filter((item) => item.id !== id);
  }
  closeSheet();
  commit();
  toast("Αφαιρέθηκε");
}

function deleteSeries(id) {
  state.events = state.events.filter((event) => event.id !== id);
  closeSheet();
  commit();
  toast("Διαγράφηκε");
}

function deleteOrder(id) {
  state.orders = state.orders.filter((order) => order.id !== id);
  closeSheet();
  commit();
  toast("Διαγράφηκε");
}

function cycleStatus(id) {
  const order = findOrder(id);
  if (!order) return;
  const next = { waiting: "shipped", shipped: "delivered", delivered: "waiting" };
  order.status = next[order.status] || "waiting";
  commit();
  toast(STATUS[order.status]);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Αντιγράφηκε");
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-999px";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    toast("Αντιγράφηκε");
  }
}

function parseMail() {
  const source = document.getElementById("paste-mail");
  const form = source?.closest("form");
  if (!form) return;
  const text = source.value.trim();
  if (!text) {
    toast("Κάνε πρώτα επικόλληση");
    return;
  }
  const urls = [...text.matchAll(/https?:\/\/[^\s<>"')\]]+/gi)].map((match) =>
    match[0].replace(/[.,;:!?)]+$/g, "")
  );
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ");
  const labeled = withoutUrls.match(/(?:tracking(?:\s*number)?|voucher|αποστολ(?:ή|ης)|παρακολουθ|ιχνηλ|κωδικ(?:ός|ος)(?:\s*αποστολής)?|αρ(?:\.|ιθμός)?\s*αποστολ(?:ής|ης)?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9 \-]{5,34})/i);
  let tracking = "";
  if (labeled) tracking = cleanCode(labeled[1]);
  if (!tracking) {
    const known = withoutUrls.match(/\b1Z[0-9A-Z]{16}\b|\b[A-Z]{2}\d{9}[A-Z]{2}\b|\b\d{12,22}\b/i);
    if (known) tracking = known[0];
  }
  const trackish = urls.filter((url) => /track|ship|voucher|courier|parcel|acs|elta|boxnow|geniki|skroutz/i.test(url));
  const rest = urls.filter((url) => !trackish.includes(url));
  const trackUrl = trackish[0] || "";
  const orderUrl = rest[0] || (trackish[1] || "");
  const title = form.elements.title;
  const firstLine = text.split("\n").map((line) => line.trim()).find(Boolean) || "";
  if (title && !title.value && firstLine && !/https?:/i.test(firstLine) && firstLine.length <= 70) {
    title.value = firstLine;
  }
  if (form.elements.tracking && tracking && !form.elements.tracking.value) form.elements.tracking.value = tracking;
  if (form.elements.trackUrl && trackUrl && !form.elements.trackUrl.value) form.elements.trackUrl.value = trackUrl;
  if (form.elements.orderUrl && orderUrl && !form.elements.orderUrl.value) form.elements.orderUrl.value = orderUrl;
  if (form.elements.notes && !form.elements.notes.value) form.elements.notes.value = text.slice(0, 500);
  const found = [tracking, trackUrl, orderUrl].filter(Boolean).length;
  toast(found ? "Συμπληρώθηκαν όσα βρέθηκαν" : "Δεν βρέθηκε link ή tracking");
}

function cleanCode(raw) {
  const compact = String(raw || "").trim().replace(/[\s-]+/g, "");
  if (/^[A-Za-z0-9]{8,30}$/.test(compact)) return compact;
  return String(raw || "").trim().split(/\s+/)[0].replace(/[^A-Za-z0-9]/g, "");
}

function exportData() {
  const payload = {
    app: "Linas Calendar",
    exportedAt: new Date().toISOString(),
    events: state.events,
    orders: state.orders,
    categories: state.categories
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `linas-calendar-${todayISO()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  toast("Το αντίγραφο κατέβηκε");
}

function onImportFile(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const raw = JSON.parse(String(reader.result || ""));
      const categories = Array.isArray(raw.categories) ? raw.categories.map(cleanCategory).filter(Boolean) : [];
      const known = categoryIds(categories);
      const events = Array.isArray(raw.events) ? raw.events.map((item) => cleanEvent(item, known)).filter(Boolean) : null;
      const orders = Array.isArray(raw.orders) ? raw.orders.map(cleanOrder).filter(Boolean) : null;
      if (!events || !orders) {
        toast("Το αρχείο δεν είναι αντίγραφο του Linas");
        return;
      }
      if (!window.confirm("Να αντικατασταθούν τα σημερινά δεδομένα από το αρχείο;")) return;
      state.categories = categories;
      state.events = events;
      state.orders = orders;
      closeSheet();
      commit();
      toast("Το αντίγραφο μπήκε");
    } catch {
      toast("Το αρχείο δεν διαβάζεται");
    }
  };
  reader.readAsText(file);
}

function isiOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

async function installApp() {
  if (!deferredPrompt) {
    toast("Άνοιξε το μενού του browser και διάλεξε εγκατάσταση");
    return;
  }
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  closeSheet();
}

function onClick(event) {
  const el = event.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  if (action === "nav") {
    view = el.dataset.view;
    localStorage.setItem(VIEW_KEY, view);
    render();
    return;
  }
  if (action === "add") {
    if (view === "orders") openOrderForm();
    else openEventForm(null, view === "calendar" ? selected : todayISO());
    return;
  }
  if (action === "settings") return openSettings();
  if (action === "close") return closeSheet();
  if (action === "pick-logo") {
    document.getElementById("logo-file").click();
    return;
  }
  if (action === "clear-logo") return setLook({ logo: "" });
  if (action === "swatch-color") return setLook({ color: el.dataset.color });
  if (action === "swatch-paper") return setLook({ background: el.dataset.color });
  if (action === "reset-colors") return setLook({ color: DEFAULT_LOOK.color, background: DEFAULT_LOOK.background });
  if (action === "add-category") return addCategory();
  if (action === "delete-category") return deleteCategory(el.dataset.id);
  if (action === "prev-month") {
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1);
    render();
    return;
  }
  if (action === "next-month") {
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    render();
    return;
  }
  if (action === "jump-today") {
    selected = todayISO();
    cursor = startOfMonth(new Date());
    render();
    return;
  }
  if (action === "pick-day") {
    selected = el.dataset.date;
    const picked = fromISO(selected);
    cursor = startOfMonth(picked);
    render();
    return;
  }
  if (action === "add-event") return openEventForm(null, el.dataset.date || selected);
  if (action === "add-order") return openOrderForm(null, el.dataset.date || "");
  if (action === "open-event") return openEventForm(findEvent(el.dataset.id), el.dataset.date);
  if (action === "open-order") return openOrderForm(findOrder(el.dataset.id));
  if (action === "ask-delete-event" || action === "ask-delete-order") {
    const box = document.getElementById("confirm-box");
    if (box) box.hidden = false;
    return;
  }
  if (action === "skip-event") return skipEvent(el.dataset.id, el.dataset.date);
  if (action === "delete-series") return deleteSeries(el.dataset.id);
  if (action === "delete-order") return deleteOrder(el.dataset.id);
  if (action === "cycle-status") return cycleStatus(el.dataset.id);
  if (action === "copy-tracking") return copyText(el.dataset.text || "");
  if (action === "parse-mail") return parseMail();
  if (action === "filter") {
    orderFilter = el.dataset.filter;
    render();
    return;
  }
  if (action === "export") return exportData();
  if (action === "import") {
    document.getElementById("import-file").click();
    return;
  }
  if (action === "install") return installApp();
}

function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.dataset.form) return;
  event.preventDefault();
  const data = new FormData(form);
  if (form.dataset.form === "event") saveEvent(data);
  if (form.dataset.form === "order") saveOrder(data);
}

function onInput(event) {
  const key = event.target.dataset.look;
  if (key === "color" || key === "background") {
    setLook({ [key]: event.target.value });
    return;
  }
  if (event.target.id !== "order-search") return;
  orderQuery = event.target.value;
  render();
}

function onChange(event) {
  if (event.target.id !== "logo-file") return;
  readLogo(event.target.files && event.target.files[0]);
  event.target.value = "";
}

function showBanner(text, withInstall) {
  const banner = document.getElementById("banner");
  banner.hidden = false;
  banner.replaceChildren(document.createTextNode(text));
  if (!withInstall || !deferredPrompt) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-primary";
  button.dataset.action = "install";
  button.textContent = "Αποθήκευση στο κινητό";
  banner.append(button);
}

async function offlineReady() {
  const keys = await caches.keys();
  for (const name of keys) {
    const cache = await caches.open(name);
    const files = await cache.keys();
    if (files.some((item) => item.url.includes("index.html") || item.url.endsWith("/"))) return true;
  }
  return false;
}

async function preparePhone() {
  if (location.protocol === "file:") {
    showBanner("Άνοιξέ το από το link, όχι με διπλό κλικ στο αρχείο.");
    return;
  }
  const secure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (!secure || !("serviceWorker" in navigator)) {
    showBanner("Αυτή η διεύθυνση δεν μένει στο κινητό. Άνοιξε το link που αρχίζει από https, στο Safari.");
    return;
  }
  try {
    await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
    if (!(await offlineReady())) {
      showBanner("Κατεβαίνει στο κινητό. Περίμενε λίγα δευτερόλεπτα και άνοιξέ το ξανά.");
      return;
    }
    if (isStandalone()) {
      showBanner("Είναι μέσα στο κινητό. Από το εικονίδιο παίζει και χωρίς Wi‑Fi.");
      return;
    }
    if (isiOS()) {
      showBanner("Πάτα κοινοποίηση και «Προσθήκη στην Αρχική οθόνη». Μετά άνοιξε το εικονίδιο μία φορά, με το link ακόμα ανοιχτό. Από εκεί παίζει χωρίς Wi‑Fi.");
      return;
    }
    showBanner("Αποθήκευσέ το στην αρχική. Μετά άνοιξε το εικονίδιο μία φορά, με το link ακόμα ανοιχτό. Από εκεί παίζει χωρίς Wi‑Fi.", true);
  } catch {
    showBanner("Δεν αποθηκεύτηκε. Άνοιξέ το στο Safari ή στο Chrome, όχι μέσα από μήνυμα.");
  }
}

function init() {
  applyLook();
  document.body.addEventListener("click", onClick);
  document.body.addEventListener("submit", onSubmit);
  document.body.addEventListener("input", onInput);
  document.body.addEventListener("change", onChange);
  document.getElementById("sheet").addEventListener("click", (event) => {
    if (event.target.id === "sheet") closeSheet();
  });
  document.getElementById("import-file").addEventListener("change", onImportFile);
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    preparePhone();
  });
  preparePhone();
  render();
}

init();
