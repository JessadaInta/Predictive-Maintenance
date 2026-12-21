// ===== alerts.js — W5: ประวัติการแจ้งเตือน + รับทราบ / ปิดเรื่อง =====
import { db } from "./firebase.js";
import {
  ref, get, onValue, query, orderByChild, startAt, update, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-database.js";
import { alertDetail } from "./dashboard.js";

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDate = ts => new Date(ts).toLocaleString("th-TH", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" });

const STATUS = {
  open:   { cls: "b-bad",  label: "ยังไม่รับทราบ" },
  ack:    { cls: "b-warn", label: "รับทราบแล้ว" },
  closed: { cls: "b-mute", label: "ปิดเรื่องแล้ว" }
};
const ACTION_DONE = { ack: "รับทราบโดย", closed: "ปิดเรื่องโดย" };
const PREF = "pdm.alerts";

export function startAlerts(session) {
  let devices = {}, byDev = {}, unsubs = [];
  let pref = { dev: "all", days: 30, status: "all" };
  try { Object.assign(pref, JSON.parse(localStorage.getItem(PREF) || "{}")); } catch {}
  const savePref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch {} };
  const devName = id => devices[id]?.location || devices[id]?.name || id;

  $("#main").innerHTML = `
    <div class="top">
      <div><h2>ประวัติการแจ้งเตือน</h2><p>ความผิดปกติที่ระบบตรวจพบ กดรับทราบเมื่อเห็นแล้ว และปิดเรื่องเมื่อตรวจสอบเครื่องเสร็จ</p></div>
      <button class="btn ghost" id="csv">ดาวน์โหลด CSV</button>
    </div>
    <div class="filters">
      <div class="seg" id="stSeg" role="group" aria-label="กรองตามสถานะ"></div>
      <select id="fDev" aria-label="เครื่อง"></select>
      <select id="fDays" aria-label="ช่วงเวลา">
        <option value="7">7 วันล่าสุด</option>
        <option value="30">30 วันล่าสุด</option>
        <option value="90">90 วันล่าสุด</option>
      </select>
    </div>
    <div class="card"><div id="alList"><div class="empty">กำลังโหลด...</div></div></div>`;

  $("#fDays").value = String(pref.days);
  $("#fDays").onchange = e => { pref.days = +e.target.value; savePref(); listen(); };

  get(ref(db, "devices")).then(snap => {
    devices = snap.val() || {};
    const ids = Object.keys(devices);
    if (pref.dev !== "all" && !ids.includes(pref.dev)) pref.dev = "all";
    $("#fDev").innerHTML = `<option value="all">ทุกเครื่อง</option>` +
      ids.map(id => `<option value="${esc(id)}">${esc(devName(id))}</option>`).join("");
    $("#fDev").value = pref.dev;
    $("#fDev").onchange = e => { pref.dev = e.target.value; savePref(); listen(); };
    listen();
  }).catch(err => { $("#alList").innerHTML = `<div class="empty">อ่านข้อมูลไม่ได้ (${esc(err.code || err.message)})</div>`; });

  // ---------- ฟังข้อมูลแบบ realtime: คนอื่นกดรับทราบ หน้านี้ก็อัปเดตตาม ----------
  function listen() {
    unsubs.forEach(u => u()); unsubs = []; byDev = {};
    const since = Date.now() - pref.days * 86400e3;
    const ids = pref.dev === "all" ? Object.keys(devices) : [pref.dev];
    if (!ids.length) { render(); return; }
    ids.forEach(id => {
      unsubs.push(onValue(query(ref(db, `alerts/${id}`), orderByChild("ts"), startAt(since)), snap => {
        const list = [];
        snap.forEach(c => { list.push({ id: c.key, device: id, status: "open", ...c.val() }); });
        byDev[id] = list;
        render();
      }, err => {
        $("#alList").innerHTML = `<div class="empty">อ่านข้อมูลไม่ได้ (${esc(err.code || err.message)})</div>`;
      }));
    });
  }

  const allAlerts = () => Object.values(byDev).flat().sort((a, b) => b.ts - a.ts);

  function render() {
    const all = allAlerts();
    const count = s => s === "all" ? all.length : all.filter(a => a.status === s).length;
    $("#stSeg").innerHTML = [["all", "ทั้งหมด"], ["open", "ยังไม่รับทราบ"], ["ack", "รับทราบแล้ว"], ["closed", "ปิดเรื่องแล้ว"]]
      .map(([k, t]) => `<button type="button" data-s="${k}" aria-pressed="${pref.status === k}">${t}<span class="n">${count(k)}</span></button>`).join("");
    $("#stSeg").querySelectorAll("button").forEach(b => b.onclick = () => { pref.status = b.dataset.s; savePref(); render(); });

    const list = pref.status === "all" ? all : all.filter(a => a.status === pref.status);
    if (!list.length) {
      const msg = !all.length ? `ไม่มีความผิดปกติในช่วง ${pref.days} วันล่าสุด` : "ไม่มีรายการในสถานะนี้";
      $("#alList").innerHTML = `<div class="empty">${msg}</div>`;
      return;
    }
    $("#alList").innerHTML = `<div class="scroll"><table class="al-table">
      <tr><th>เวลา</th><th>เครื่อง</th><th>รายละเอียด</th><th>สถานะ</th><th>ผู้ดำเนินการ</th><th></th></tr>
      ${list.map(row).join("")}</table></div>`;
    $("#alList").querySelectorAll("button[data-act]").forEach(b => b.onclick = () => act(b));
  }

  function row(a) {
    const st = STATUS[a.status] || STATUS.open;
    const who = a.byName && ACTION_DONE[a.status]
      ? `${ACTION_DONE[a.status]} ${esc(a.byName)}<br><small>${a.at ? fmtDate(a.at) : ""}</small>` : `<span class="mute">–</span>`;
    const btn = a.status === "open" ? `<button class="btn sm" data-act="ack" data-dev="${esc(a.device)}" data-id="${esc(a.id)}">รับทราบ</button>`
      : a.status === "ack" ? `<button class="btn ghost sm" data-act="closed" data-dev="${esc(a.device)}" data-id="${esc(a.id)}">ปิดเรื่อง</button>` : "";
    return `<tr class="${a.status === "open" ? "is-open" : ""}">
      <td class="num">${fmtDate(a.ts)}</td><td>${esc(devName(a.device))}</td><td>${alertDetail(a)}</td>
      <td><span class="badge ${st.cls}">${st.label}</span></td><td class="by">${who}</td><td class="act">${btn}</td></tr>`;
  }

  // ---------- รับทราบ / ปิดเรื่อง ----------
  async function act(b) {
    const { act: status, dev, id } = b.dataset;
    if (status === "closed" && !confirm("ปิดเรื่องนี้? ใช้เมื่อตรวจสอบเครื่องเรียบร้อยแล้ว")) return;
    b.disabled = true; b.textContent = "กำลังบันทึก...";
    try {
      await update(ref(db, `alerts/${dev}/${id}`), {
        status, by: session.uid, byName: session.name, at: serverTimestamp()
      });
      // onValue จะวาดตารางใหม่ให้เอง
    } catch (err) {
      b.disabled = false; b.textContent = status === "ack" ? "รับทราบ" : "ปิดเรื่อง";
      alert("บันทึกไม่สำเร็จ (" + (err.code || err.message) + ")");
    }
  }

  // ---------- ดาวน์โหลด CSV (เปิดใน Excel ได้ ภาษาไทยไม่เพี้ยน) ----------
  $("#csv").onclick = () => {
    const list = pref.status === "all" ? allAlerts() : allAlerts().filter(a => a.status === pref.status);
    const strip = s => String(s).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["เวลา", "เครื่อง", "รายละเอียด", "สถานะ", "ผู้ดำเนินการ", "เวลาดำเนินการ"].map(q).join(",")];
    list.forEach(a => lines.push([fmtDate(a.ts), devName(a.device), strip(alertDetail(a)),
      (STATUS[a.status] || STATUS.open).label, a.byName || "", a.at ? fmtDate(a.at) : ""].map(q).join(",")));
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const link = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob), download: `alerts-${new Date().toISOString().slice(0, 10)}.csv`
    });
    link.click(); URL.revokeObjectURL(link.href);
  };

  return () => { unsubs.forEach(u => u()); unsubs = []; };
}
