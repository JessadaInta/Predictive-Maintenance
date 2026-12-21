// ===== dashboard.js — W4: หน้าภาพรวมแบบ realtime จาก Firebase =====
import { db } from "./firebase.js";
import {
  ref, get, onValue, query, orderByKey, orderByChild, startAt, limitToLast
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-database.js";

const $ = s => document.querySelector(s);
const N = 60;                 // จำนวนจุดบนกราฟ (60 วินาทีล่าสุด)
const OFFLINE_MS = 30_000;    // ไม่มีข้อมูลเกิน 30 วินาที = ออฟไลน์
export const STOPPED_A = 0.2;  // ค่าสำรอง ใช้เมื่ออุปกรณ์ยังไม่ได้ส่ง threshold มา
// เกณฑ์ "เครื่องทำงาน" ของแต่ละอุปกรณ์ อ่านจาก devices/<id>/threshold ที่ ESP32 ส่งมาเอง
export const stopThreshold = d => Number.isFinite(d?.threshold) ? d.threshold : STOPPED_A;

// ค่าที่เซนเซอร์วัดไม่ได้จริง = ข้อมูลเพี้ยน (เช่น PZEM ส่งค่าขยะมา) ไม่นำมาแสดง
// PZEM-004T วัดกระแสได้ 0–100 A, แรงดัน 80–260 V; PT100 ที่ใช้ -50–300 °C
export const validReading = r => !!r &&
  Number.isFinite(r.c) && r.c >= 0 && r.c <= 100 &&
  Number.isFinite(r.t) && r.t >= -50 && r.t <= 300 &&
  (r.v == null || (Number.isFinite(r.v) && r.v >= 0 && r.v <= 300));
const DEV_KEY = "pdm.device";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtTime = ts => new Date(ts).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fmtDate = ts => new Date(ts).toLocaleString("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const ago = ms => ms < 60e3 ? `${Math.round(ms / 1e3)} วินาทีที่แล้ว`
  : ms < 3600e3 ? `${Math.round(ms / 60e3)} นาทีที่แล้ว`
  : ms < 86400e3 ? `${Math.round(ms / 3600e3)} ชั่วโมงที่แล้ว` : `${Math.round(ms / 86400e3)} วันที่แล้ว`;
const limits = b => b ? {
  ucl: +(b.mean + b.k * b.sd).toFixed(3),
  lcl: +(b.mean - b.k * b.sd).toFixed(3)
} : null;

// ---------- โครงหน้า ----------
const html = () => `
  <div class="top">
    <div><h2 id="devTitle">ภาพรวม</h2><p id="devSub"></p></div>
    <select id="devPick" class="dev-pick" aria-label="เลือกอุปกรณ์"></select>
  </div>

  <section id="band" class="band idle" aria-live="polite">
    <svg id="bandTrace" class="band-trace" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"></svg>
    <div class="band-body">
      <div>
        <div class="band-state" id="bandState">กำลังโหลดข้อมูล...</div>
        <div class="band-detail" id="bandDetail"></div>
      </div>
      <div class="band-meta">ข้อมูลล่าสุด<b id="bandTime">–</b></div>
    </div>
  </section>

  <div class="grid readouts">
    ${readout("rc", "kc", "gc", "gcs", "กระแสไฟฟ้า", "A")}
    ${readout("rt", "kt", "gt", "gts", "อุณหภูมิ", "°C")}
    <div class="card readout"><div class="l">สัญญาณจากอุปกรณ์</div>
      <div class="v" id="kSeen">–</div><div class="foot" id="kSeenFoot"></div></div>
    <div class="card readout"><div class="l">แจ้งเตือน 7 วันล่าสุด</div>
      <div class="v"><span id="kAl">–</span><small>ครั้ง</small></div><div class="foot" id="kAlFoot"></div></div>
  </div>

  <div class="grid two">
    ${chartCard("c1", "กระแสไฟฟ้า (A)")}
    ${chartCard("c2", "อุณหภูมิ (°C)")}
  </div>

  <div class="card" style="margin-top:16px">
    <div class="chart-head"><h3>แจ้งเตือนล่าสุด</h3><a class="link" style="margin:0" href="#alerts">ดูทั้งหมด</a></div>
    <div id="alertBox"></div>
  </div>`;

const readout = (id, vid, gid, sid, label, unit) => `
  <div class="card readout" id="${id}">
    <div class="l">${label}</div>
    <div class="v"><span id="${vid}">–</span><small>${unit}</small></div>
    <div class="gauge" aria-hidden="true"><i id="${gid}"></i></div>
    <div class="gauge-scale" id="${sid}"><span>LCL –</span><span>UCL –</span></div>
  </div>`;

const chartCard = (id, title) => `
  <div class="card">
    <div class="chart-head"><h3>${title}</h3>
      <div class="legend"><span><i style="color:var(--brand)"></i>ค่าที่วัดได้</span><span><i class="ucl" style="color:var(--bad)"></i>UCL</span></div></div>
    <div id="${id}"><div class="empty">ยังไม่มีข้อมูล</div></div>
  </div>`;

// ---------- กราฟ ----------
function niceRange(values, lim) {
  let lo = Math.min(...values, lim ? lim.lcl : Infinity);
  let hi = Math.max(...values, lim ? lim.ucl : -Infinity);
  if (!isFinite(lo) || !isFinite(hi)) return [0, 1, 0.25];
  const floor0 = Math.min(...values) >= 0;          // กระแส/อุณหภูมิไม่ติดลบ → แกนไม่ต่ำกว่า 0
  const pad = Math.max((hi - lo) * 0.1, 0.5);
  lo -= pad; hi += pad;
  if (floor0) lo = Math.max(0, lo);
  // เลือกระยะห่างเส้นกริดเป็นเลขกลม ๆ (1, 2, 2.5, 5 × 10^n) ให้ได้ 3–5 ช่อง
  const mag = Math.pow(10, Math.floor(Math.log10((hi - lo) / 4)));
  for (const m of [1, 2, 2.5, 5, 10, 20]) {
    const step = m * mag, a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
    if ((b - a) / step <= 5) return [a, b, step];
  }
  return [lo, hi, (hi - lo) / 4];
}

function drawChart(id, rows, key, lim, unit) {
  const box = $("#" + id);
  if (!box) return;
  if (rows.length < 2) { box.innerHTML = `<div class="empty">ยังไม่มีข้อมูล</div>`; return; }
  const vals = rows.map(r => r[key]);
  const [lo, hi, step] = niceRange(vals, lim);
  const W = 600, H = 220, L = 50, R = 8, T = 12, B = 24;
  const t0 = rows[0].ts, t1 = rows.at(-1).ts || t0 + 1;
  const x = ts => L + (ts - t0) / Math.max(1, t1 - t0) * (W - L - R);
  const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  let grid = "";
  for (let v = lo; v <= hi + step / 2; v += step) {
    grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>` +
            `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${+v.toFixed(3)}</text>`;
  }
  // เว้นช่วงที่ข้อมูลขาดเกิน 5 วินาที ไม่ลากเส้นต่อกัน
  const segs = []; let cur = [];
  rows.forEach((r, i) => {
    if (i && r.ts - rows[i - 1].ts > 5000) { segs.push(cur); cur = []; }
    cur.push(`${x(r.ts).toFixed(1)},${y(r[key]).toFixed(1)}`);
  });
  segs.push(cur);
  const lines = segs.map(s => `<polyline points="${s.join(" ")}" fill="none" stroke="var(--brand)" stroke-width="2" stroke-linejoin="round"/>`).join("");
  const over = lim ? rows.filter(r => r[key] > lim.ucl)
    .map(r => `<circle cx="${x(r.ts)}" cy="${y(r[key])}" r="3.5" fill="var(--bad)"/>`).join("") : "";
  const last = rows.at(-1)[key];
  const uclLine = lim ? `<line x1="${L}" x2="${W - R}" y1="${y(lim.ucl)}" y2="${y(lim.ucl)}" stroke="var(--bad)" stroke-dasharray="6 4" stroke-width="1.5"/>
    <text x="${W - R}" y="${y(lim.ucl) - 6}" text-anchor="end" style="fill:var(--bad)">UCL ${lim.ucl}</text>` : "";

  box.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
    aria-label="กราฟ${unit === "A" ? "กระแสไฟ" : "อุณหภูมิ"} ค่าล่าสุด ${last} ${unit}">
    ${grid}${uclLine}${lines}${over}
    <circle cx="${x(rows.at(-1).ts)}" cy="${y(last)}" r="4" fill="${lim && last > lim.ucl ? "var(--bad)" : "var(--brand)"}"/>
    <text x="${L}" y="${H - 6}">${fmtTime(t0)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${fmtTime(t1)}</text></svg>`;
}

function drawBandTrace(rows) {
  const svg = $("#bandTrace");
  if (!svg) return;
  if (rows.length < 2) { svg.innerHTML = ""; return; }
  const v = rows.map(r => r.c), lo = Math.min(...v) - .5, hi = Math.max(...v) + .5;
  svg.innerHTML = `<polyline points="${v.map((c, i) => `${i * 100 / (v.length - 1)},${100 - (c - lo) / (hi - lo) * 100}`).join(" ")}"/>`;
}

const gaugePos = (v, lim) => Math.max(1, Math.min(99, 12 + (v - lim.lcl) / (lim.ucl - lim.lcl) * 76));

// ---------- ตารางแจ้งเตือน ----------
const METRIC = { current: ["กระแสไฟ", "A"], temp: ["อุณหภูมิ", "°C"] };
const STATUS = { open: ["b-bad", "ยังไม่รับทราบ"], ack: ["b-warn", "รับทราบแล้ว"], closed: ["b-mute", "ปิดเรื่องแล้ว"] };
export function alertDetail(a) {
  if (a.message) return esc(a.message);
  const [name, unit] = METRIC[a.metric] || [a.metric, ""];
  return `${esc(name)} ${a.value} ${unit} เกิน UCL ${a.limit_value ?? a.limit ?? "–"} ${unit}`;
}
export function alertTable(list, devName) {
  if (!list.length) return `<div class="empty">ยังไม่มีการแจ้งเตือน</div>`;
  return `<div class="scroll"><table>
    <tr><th>เวลา</th><th>เครื่อง</th><th>รายละเอียด</th><th>สถานะ</th></tr>
    ${list.map(a => {
      const [cls, label] = STATUS[a.status] || STATUS.open;
      return `<tr><td class="num">${fmtDate(a.ts)}</td><td>${esc(devName(a.device))}</td><td>${alertDetail(a)}</td><td><span class="badge ${cls}">${label}</span></td></tr>`;
    }).join("")}</table></div>`;
}

// =====================================================================
export function startDash() {
  const unsubs = [];
  let devices = {}, dev = null, lim = { c: null, t: null }, rows = [], latest = null, tick;

  $("#main").innerHTML = html();
  const devName = id => devices[id]?.location || devices[id]?.name || id;

  function stopDevice() { while (unsubs.length) unsubs.pop()(); }

  // ---------- เลือกอุปกรณ์ ----------
  get(ref(db, "devices")).then(snap => {
    devices = snap.val() || {};
    const ids = Object.keys(devices);
    if (!ids.length) { $("#bandState").textContent = "ยังไม่มีอุปกรณ์ในระบบ"; return; }
    let saved = null; try { saved = localStorage.getItem(DEV_KEY); } catch {}
    // ค่าเริ่มต้น: อุปกรณ์ที่จำไว้ หรืออุปกรณ์ที่ส่งข้อมูลล่าสุด
    const first = ids.includes(saved) ? saved
      : ids.slice().sort((a, b) => (devices[b].lastSeen || 0) - (devices[a].lastSeen || 0))[0];
    $("#devPick").innerHTML = ids.map(id =>
      `<option value="${esc(id)}" ${id === first ? "selected" : ""}>${esc(devices[id].name || id)} · ${esc(devices[id].location || "")}</option>`).join("");
    $("#devPick").onchange = e => selectDevice(e.target.value);
    $("#devPick").classList.toggle("hide", ids.length < 2);
    selectDevice(first);
  }).catch(err => {
    $("#bandState").textContent = "อ่านข้อมูลไม่ได้";
    $("#bandDetail").textContent = err.code || err.message;
  });

  function selectDevice(id) {
    stopDevice();
    dev = id; rows = []; latest = null; lim = { c: null, t: null };
    try { localStorage.setItem(DEV_KEY, id); } catch {}
    $("#devTitle").textContent = devName(id);
    $("#devSub").textContent = `${devices[id]?.name || id} · เซนเซอร์ ${devices[id]?.sensors || "–"}`;
    // ติดตามเกณฑ์จาก ESP32 แบบเรียลไทม์ (ESP32 เขียนค่า CURRENT_THRESHOLD มาทุกครั้งที่ส่งข้อมูล)
    unsubs.push(onValue(ref(db, `devices/${id}/threshold`), snap => {
      if (dev !== id) return;
      devices[id] = { ...devices[id], threshold: snap.val() };
      render();
    }));
    render();

    // เกณฑ์ (UCL/LCL) — แก้ใน Firebase แล้วหน้าเว็บเปลี่ยนตามทันที
    unsubs.push(onValue(ref(db, `baselines/${id}`), snap => {
      const b = snap.val() || {};
      lim = { c: limits(b.current), t: limits(b.temp) };
      render();
    }));

    // ข้อมูลย้อนหลัง 60 แถวล่าสุด (โหลดครั้งเดียว แล้วต่อด้วยค่าจาก latest)
    get(query(ref(db, `readings/${id}`), orderByKey(), limitToLast(N))).then(snap => {
      if (dev !== id) return;
      const old = [];
      snap.forEach(c => { if (validReading(c.val())) old.push(c.val()); });
      rows = old.concat(rows).filter((r, i, a) => i === 0 || r.ts > a[i - 1].ts).slice(-N);
      render();
    }).catch(() => {});

    // ค่าล่าสุดแบบ realtime — ประหยัดโควตา เพราะโหลดแค่แถวเดียวต่อครั้ง
    unsubs.push(onValue(ref(db, `latest/${id}`), snap => {
      const v = snap.val();
      if (v && !validReading(v)) { console.warn("ข้ามค่าที่ผิดปกติจากเซนเซอร์", v); return; }
      latest = v;
      if (latest && (!rows.length || latest.ts > rows.at(-1).ts)) {
        rows.push(latest);
        if (rows.length > N) rows.shift();
      }
      render();
    }));

    // แจ้งเตือน 7 วันล่าสุด
    const since = Date.now() - 7 * 86400e3;
    unsubs.push(onValue(query(ref(db, `alerts/${id}`), orderByChild("ts"), startAt(since)), snap => {
      const list = [];
      snap.forEach(c => { list.push({ id: c.key, device: id, ...c.val() }); });
      list.sort((a, b) => b.ts - a.ts);
      const open = list.filter(a => (a.status || "open") === "open").length;
      $("#kAl").textContent = list.length;
      $("#kAlFoot").textContent = list.length ? (open ? `ยังไม่รับทราบ ${open} ครั้ง` : "รับทราบครบแล้ว") : "ไม่มีความผิดปกติ";
      $("#alertBox").innerHTML = alertTable(list.slice(0, 3), devName);
    }, () => { $("#alertBox").innerHTML = alertTable([], devName); }));
  }

  // ---------- วาดหน้าจอ ----------
  function render() {
    if (!$("#band")) return;
    const now = Date.now();
    const stale = !latest || now - latest.ts > OFFLINE_MS;
    const c = latest?.c, t = latest?.t;
    const overC = !stale && lim.c && c > lim.c.ucl, overT = !stale && lim.t && t > lim.t.ucl;
    const stopped = !stale && c <= stopThreshold(devices[dev]);
    const where = devName(dev);

    // แถบสถานะ
    let cls, state, detail;
    if (!latest)        { cls = "idle"; state = `${where} ยังไม่มีข้อมูล`; detail = "รอข้อมูลชุดแรกจากอุปกรณ์"; }
    else if (stale)     { cls = "idle"; state = `${where} ออฟไลน์`; detail = `ไม่ได้รับข้อมูลมา ${ago(now - latest.ts)} ตรวจสอบไฟเลี้ยงและ Wi-Fi ของอุปกรณ์`; }
    else if (overC || overT) {
      cls = "bad"; state = `${where} พบค่าผิดปกติ`;
      detail = overC && overT ? "กระแสไฟและอุณหภูมิสูงเกินขีดจำกัด ควรตรวจสอบเครื่อง"
        : overC ? "กระแสไฟสูงเกินขีดจำกัด ควรตรวจสอบเครื่อง" : "อุณหภูมิสูงเกินขีดจำกัด ควรตรวจสอบเครื่อง";
    }
    else if (stopped)   { cls = "idle"; state = `${where} หยุดทำงาน`; detail = "อุปกรณ์ออนไลน์ แต่ไม่มีกระแสไหลเข้ามอเตอร์"; }
    else                { cls = "ok"; state = `${where} ทำงานปกติ`; detail = "กระแสไฟและอุณหภูมิอยู่ในเกณฑ์ปกติของเครื่อง"; }
    $("#band").className = "band " + cls;
    $("#bandState").textContent = state;
    $("#bandDetail").textContent = detail;
    $("#bandTime").textContent = !latest ? "–" : now - latest.ts > 86400e3 ? fmtDate(latest.ts) : fmtTime(latest.ts);
    drawBandTrace(rows);

    // การ์ดตัวเลข
    setReadout("rc", "kc", "gc", "gcs", c, lim.c, stale, overC, 3);
    setReadout("rt", "kt", "gt", "gts", t, lim.t, stale, overT, 3);
    $("#kSeen").textContent = !latest ? "–" : stale ? "ออฟไลน์" : "ออนไลน์";
    $("#kSeen").style.color = !latest || stale ? "var(--mute)" : "var(--ok)";
    $("#kSeenFoot").textContent = latest ? `ล่าสุด ${ago(now - latest.ts)}` : "ยังไม่เคยส่งข้อมูล";

    // กราฟ
    drawChart("c1", rows, "c", lim.c, "A");
    drawChart("c2", rows, "t", lim.t, "°C");
  }

  function setReadout(card, vid, gid, sid, v, l, stale, over, digits = 1) {
    $("#" + vid).textContent = v == null ? "–" : (+v).toFixed(digits);
    $("#" + card).classList.toggle("over", !!over);
    $("#" + card).classList.toggle("stale", !!stale);
    $("#" + gid).style.display = v == null || !l ? "none" : "";
    if (v != null && l) $("#" + gid).style.left = gaugePos(v, l) + "%";
    $("#" + sid).innerHTML = l ? `<span>LCL ${l.lcl}</span><span>UCL ${l.ucl}</span>` : `<span>ยังไม่ได้ตั้งเกณฑ์</span>`;
  }

  // ตรวจสถานะออฟไลน์และอัปเดต "x วินาทีที่แล้ว" ทุก 5 วินาที
  tick = setInterval(render, 5000);

  // คืนฟังก์ชันสำหรับหยุดทุก listener ตอนออกจากหน้านี้
  return () => { clearInterval(tick); stopDevice(); };
}
