// ===== admin.js — W6: หน้า Admin (อุปกรณ์ / ตั้งค่าเกณฑ์ / ผู้ใช้) =====
import { db } from "./firebase.js";
import { validReading, stopThreshold } from "./dashboard.js";
import {
  ref, get, set, update, remove, onValue, query, orderByChild, startAt, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-database.js";

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDate = ts => new Date(ts).toLocaleString("th-TH", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" });
const ago = ms => ms < 60e3 ? `${Math.max(1, Math.round(ms / 1e3))} วินาทีที่แล้ว`
  : ms < 3600e3 ? `${Math.round(ms / 60e3)} นาทีที่แล้ว`
  : ms < 86400e3 ? `${Math.round(ms / 3600e3)} ชั่วโมงที่แล้ว` : `${Math.round(ms / 86400e3)} วันที่แล้ว`;
const head = (t, s, extra = "") => `<div class="top"><div><h2>${t}</h2>${s ? `<p>${s}</p>` : ""}</div>${extra}</div>`;
const OFFLINE_MS = 30_000;

// ---------- กล่องแก้ไข (dialog) ใช้ร่วมกันทุกหน้า ----------
function openDialog(title, bodyHtml, onSave, saveLabel = "บันทึก") {
  let d = $("#dlg");
  if (!d) { d = document.createElement("dialog"); d.id = "dlg"; document.body.append(d); }
  d.innerHTML = `<form method="dialog" class="dlg-form" novalidate>
      <h3>${title}</h3>${bodyHtml}
      <div class="err" id="dlgErr" role="alert"></div>
      <div class="actions"><button class="btn" value="save">${saveLabel}</button><button class="btn ghost" value="cancel" formnovalidate>ยกเลิก</button></div>
    </form>`;
  const form = d.querySelector("form");
  form.onsubmit = async e => {
    if (e.submitter?.value === "cancel") return;          // ปิดเฉย ๆ
    e.preventDefault();
    const btn = e.submitter; btn.disabled = true;
    try {
      const msg = await onSave(Object.fromEntries(new FormData(form)));
      if (msg) { $("#dlgErr").textContent = msg; btn.disabled = false; return; }
      d.close();
    } catch (err) {
      $("#dlgErr").textContent = "บันทึกไม่สำเร็จ (" + (err.code || err.message) + ")";
      btn.disabled = false;
    }
  };
  d.showModal();
  d.querySelector("input:not([readonly]),select")?.focus();
}

const field = (name, label, value = "", extra = "") =>
  `<label for="f_${name}">${label}</label><input id="f_${name}" name="${name}" value="${esc(value)}" ${extra}>`;

// =====================================================================
// 1) อุปกรณ์
// =====================================================================
export function startDevices() {
  let devices = {}, deviceUsers = {};
  $("#main").innerHTML = head("อุปกรณ์", "บอร์ด ESP32 และเซนเซอร์ที่ติดตั้งบนปั๊มลม",
    '<button class="btn" id="addDev">เพิ่มอุปกรณ์</button>') +
    `<div class="card"><div id="devList"><div class="empty">กำลังโหลด...</div></div></div>
     <p class="note">อุปกรณ์จะส่งข้อมูลได้เมื่อมีบัญชีอุปกรณ์ผูกไว้ ดูวิธีผูกได้ที่หน้า "ผู้ใช้"</p>`;

  const unsub = [];
  unsub.push(onValue(ref(db, "devices"), s => { devices = s.val() || {}; render(); }));
  unsub.push(onValue(ref(db, "users"), s => {
    deviceUsers = {};
    Object.values(s.val() || {}).forEach(u => { if (u.role === "device" && u.deviceId) deviceUsers[u.deviceId] = u.username; });
    render();
  }));
  const tick = setInterval(render, 5000);

  function render() {
    const ids = Object.keys(devices);
    if (!ids.length) { $("#devList").innerHTML = `<div class="empty">ยังไม่มีอุปกรณ์ กด "เพิ่มอุปกรณ์" เพื่อเริ่ม</div>`; return; }
    const now = Date.now();
    $("#devList").innerHTML = `<div class="scroll"><table>
      <tr><th>อุปกรณ์</th><th>ติดตั้งที่</th><th>เซนเซอร์</th><th>บัญชีอุปกรณ์</th><th>สัญญาณล่าสุด</th><th>สถานะ</th><th></th></tr>
      ${ids.map(id => {
        const d = devices[id], seen = d.lastSeen || 0, online = seen && now - seen < OFFLINE_MS;
        return `<tr>
          <td><b>${esc(d.name || id)}</b><br><small class="mute">${esc(id)}</small></td>
          <td>${esc(d.location || "–")}</td><td>${esc(d.sensors || "–")}</td>
          <td>${deviceUsers[id] ? esc(deviceUsers[id]) : `<span class="badge b-warn">ยังไม่ผูกบัญชี</span>`}</td>
          <td>${seen ? ago(now - seen) : `<span class="mute">ยังไม่เคยส่ง</span>`}</td>
          <td><span class="badge ${online ? "b-ok" : "b-mute"}">${online ? "ออนไลน์" : "ออฟไลน์"}</span></td>
          <td class="act"><button class="btn ghost sm" data-edit="${esc(id)}">แก้ไข</button></td></tr>`;
      }).join("")}</table></div>`;
    $("#devList").querySelectorAll("[data-edit]").forEach(b => b.onclick = () => edit(b.dataset.edit));
  }

  function edit(id) {
    const d = id ? devices[id] : {};
    openDialog(id ? `แก้ไข ${esc(d.name || id)}` : "เพิ่มอุปกรณ์",
      (id ? field("id", "รหัสอุปกรณ์", id, "readonly")
          : field("id", "รหัสอุปกรณ์ (ใช้ในฐานข้อมูล เปลี่ยนภายหลังไม่ได้)", "", 'placeholder="เช่น esp32-02" required')) +
      field("name", "ชื่อที่แสดง", d.name || "", 'placeholder="เช่น ESP32-02" required') +
      field("location", "ติดตั้งที่", d.location || "", 'placeholder="เช่น ปั๊มลม #2" required') +
      field("sensors", "เซนเซอร์", d.sensors || "CT, PT100"),
      async v => {
        const key = v.id.trim().toLowerCase();
        if (!/^[a-z0-9-]{2,30}$/.test(key)) return "รหัสอุปกรณ์ใช้ได้เฉพาะ a-z, 0-9 และ - (2–30 ตัว)";
        if (!v.name.trim() || !v.location.trim()) return "กรอกชื่อและตำแหน่งติดตั้งให้ครบ";
        const data = { name: v.name.trim(), location: v.location.trim(), sensors: v.sensors.trim() };
        if (id) { await update(ref(db, `devices/${id}`), data); return; }
        if (devices[key]) return "มีอุปกรณ์รหัสนี้แล้ว";
        await set(ref(db, `devices/${key}`), { ...data, lastSeen: 0 });
        // เกณฑ์เริ่มต้น ให้ admin ไปปรับ/คำนวณใหม่ภายหลัง
        await set(ref(db, `baselines/${key}`), {
          current: { mean: 11.2, sd: 0.73, k: 3 }, temp: { mean: 62, sd: 2.67, k: 3 }
        });
      });
  }
  $("#addDev").onclick = () => edit(null);

  return () => { unsub.forEach(u => u()); clearInterval(tick); };
}

// =====================================================================
// 2) ตั้งค่าเกณฑ์ (Baseline 3-Sigma)
// =====================================================================
const METRICS = [["current", "กระแสไฟฟ้า", "A"], ["temp", "อุณหภูมิ", "°C"]];
const DEFAULT_B = { mean: 0, sd: 0, k: 3 };

export function startLimits(session) {
  let devices = {}, dev = null, base = {}, unsub = null;

  $("#main").innerHTML = head("ตั้งค่าเกณฑ์", "ขีดจำกัดควบคุมแบบ 3-Sigma ของแต่ละเครื่อง UCL = ค่าเฉลี่ย + k × SD",
    '<select id="limDev" class="dev-pick" aria-label="เลือกอุปกรณ์"></select>') +
    `<div class="grid two" id="limCards"></div>
     <div class="card" style="margin-top:16px">
       <h3>คำนวณใหม่จากข้อมูลย้อนหลัง</h3>
       <p class="note" style="margin-top:0">ใช้ข้อมูลจริงช่วงที่เลือก ตัดช่วงที่ปั๊มหยุดทำงาน (กระแสไม่เกินเกณฑ์ที่อุปกรณ์ส่งมา) ออกก่อนคำนวณ แล้วเติมค่าลงช่องด้านบนให้ตรวจก่อนบันทึก</p>
       <div class="filters" style="margin:0">
         <select id="calcRange"><option value="1">1 ชั่วโมงล่าสุด</option><option value="6">6 ชั่วโมงล่าสุด</option><option value="24" selected>24 ชั่วโมงล่าสุด</option><option value="72">3 วันล่าสุด</option></select>
         <button class="btn ghost" id="calcBtn">คำนวณ</button>
       </div>
       <div id="calcOut" class="note"></div>
     </div>`;

  get(ref(db, "devices")).then(s => {
    devices = s.val() || {};
    const ids = Object.keys(devices);
    if (!ids.length) { $("#limCards").innerHTML = `<div class="card empty">ยังไม่มีอุปกรณ์</div>`; return; }
    let saved = null; try { saved = localStorage.getItem("pdm.device"); } catch {}
    dev = ids.includes(saved) ? saved : ids[0];
    $("#limDev").innerHTML = ids.map(id => `<option value="${esc(id)}">${esc(devices[id].name || id)} · ${esc(devices[id].location || "")}</option>`).join("");
    $("#limDev").value = dev;
    $("#limDev").onchange = e => { dev = e.target.value; try { localStorage.setItem("pdm.device", dev); } catch {} load(); };
    load();
  });

  function load() {
    if (unsub) unsub();
    $("#calcOut").textContent = "";
    unsub = onValue(ref(db, `baselines/${dev}`), s => { base = s.val() || {}; renderCards(); });
  }

  function renderCards() {
    $("#limCards").innerHTML = METRICS.map(([m, label, unit]) => {
      const b = { ...DEFAULT_B, ...(base[m] || {}) };
      const meta = b.updatedAt ? `แก้ล่าสุด ${fmtDate(b.updatedAt)}${b.updatedBy ? " โดย " + esc(b.updatedBy) : ""}${b.source ? " · " + esc(b.source) : ""}` : "ยังไม่มีประวัติการแก้ไข";
      return `<div class="card" data-m="${m}">
        <h3>${label} (${unit})</h3>
        <div class="form-row">
          <div><label>ค่าเฉลี่ย</label><input data-f="mean" value="${b.mean}" inputmode="decimal"></div>
          <div><label>SD</label><input data-f="sd" value="${b.sd}" inputmode="decimal"></div>
          <div><label>ตัวคูณ k</label><select data-f="k">${[3, 2.5, 2].map(k => `<option ${+b.k === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
        </div>
        <div class="calc" data-out></div>
        <input type="hidden" data-f="source" value="">
        <div class="actions"><button class="btn" data-save>บันทึก${label}</button><span class="note" data-meta style="margin:0;align-self:center">${meta}</span></div>
      </div>`;
    }).join("");
    $("#limCards").querySelectorAll("[data-m]").forEach(card => {
      const unit = METRICS.find(x => x[0] === card.dataset.m)[2];
      const f = n => card.querySelector(`[data-f="${n}"]`);
      const calc = () => {
        const m = +f("mean").value, s = +f("sd").value, k = +f("k").value;
        card.querySelector("[data-out]").textContent = isFinite(m) && isFinite(s)
          ? `UCL ${(m + k * s).toFixed(2)} ${unit}   LCL ${(m - k * s).toFixed(2)} ${unit}` : "กรอกเป็นตัวเลข";
      };
      ["mean", "sd", "k"].forEach(n => f(n).oninput = calc); calc();
      card.querySelector("[data-save]").onclick = async e => {
        const mean = +f("mean").value, sd = +f("sd").value, k = +f("k").value;
        if (!isFinite(mean) || !isFinite(sd) || sd <= 0) { alert("ค่าเฉลี่ยต้องเป็นตัวเลข และ SD ต้องมากกว่า 0"); return; }
        const btn = e.target, old = btn.textContent; btn.disabled = true; btn.textContent = "กำลังบันทึก...";
        try {
          await set(ref(db, `baselines/${dev}/${card.dataset.m}`), {
            mean: +mean.toFixed(3), sd: +sd.toFixed(3), k,
            updatedAt: serverTimestamp(), updatedBy: session.name,
            source: f("source").value || "กรอกเอง"
          });
          btn.textContent = "บันทึกแล้ว";
        } catch (err) { alert("บันทึกไม่สำเร็จ (" + (err.code || err.message) + ")"); btn.textContent = old; }
        setTimeout(() => { btn.disabled = false; btn.textContent = old; }, 1500);
      };
    });
  }

  // ---------- คำนวณ mean / SD จากข้อมูลย้อนหลัง ----------
  $("#calcBtn").onclick = async () => {
    const hours = +$("#calcRange").value, since = Date.now() - hours * 3600e3;
    $("#calcBtn").disabled = true; $("#calcOut").textContent = "กำลังโหลดข้อมูล...";
    try {
      const snap = await get(query(ref(db, `readings/${dev}`), orderByChild("ts"), startAt(since)));
      const all = []; snap.forEach(c => { all.push(c.val()); });
      const stopA = stopThreshold(devices[dev]);
      const run = all.filter(r => validReading(r) && r.c > stopA);
      if (run.length < 30) {
        $("#calcOut").textContent = `ข้อมูลขณะปั๊มทำงานมีแค่ ${run.length} แถว น้อยเกินไป ลองเลือกช่วงเวลาที่ยาวขึ้น`;
        return;
      }
      const stat = key => {
        const v = run.map(r => r[key]), n = v.length, m = v.reduce((a, b) => a + b, 0) / n;
        return { mean: m, sd: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)) };
      };
      const src = `คำนวณจากข้อมูล ${hours} ชม. (${run.length.toLocaleString()} แถว)`;
      [["current", stat("c")], ["temp", stat("t")]].forEach(([m, s]) => {
        const card = $(`#limCards [data-m="${m}"]`);
        card.querySelector('[data-f="mean"]').value = s.mean.toFixed(3);
        card.querySelector('[data-f="sd"]').value = s.sd.toFixed(3);
        card.querySelector('[data-f="source"]').value = src;
        card.querySelector('[data-f="mean"]').dispatchEvent(new Event("input"));
      });
      $("#calcOut").textContent = `ใช้ข้อมูล ${run.length.toLocaleString()} แถวจากทั้งหมด ${all.length.toLocaleString()} แถว ` +
        `(ตัดช่วงปั๊มหยุด ${(all.length - run.length).toLocaleString()} แถว) ตรวจค่าแล้วกดบันทึกทีละการ์ด`;
    } catch (err) {
      $("#calcOut").textContent = "โหลดข้อมูลไม่ได้ (" + (err.code || err.message) + ")";
    } finally { $("#calcBtn").disabled = false; }
  };

  return () => { if (unsub) unsub(); };
}

// =====================================================================
// 3) ผู้ใช้
// =====================================================================
const ROLE = { admin: ["b-ok", "Admin"], owner: ["b-warn", "เจ้าของกิจการ"], device: ["b-mute", "อุปกรณ์"] };

export function startUsers(session) {
  let users = {}, devices = {};
  $("#main").innerHTML = head("ผู้ใช้",
    "Admin จัดการอุปกรณ์ ผู้ใช้ และเกณฑ์ได้ เจ้าของกิจการดูสถานะและประวัติแจ้งเตือน",
    '<button class="btn" id="addUser">เพิ่มผู้ใช้</button>') +
    `<div class="card"><h3>ผู้ใช้เว็บ</h3><div id="userList"><div class="empty">กำลังโหลด...</div></div></div>
     <div class="card" style="margin-top:16px"><h3>บัญชีอุปกรณ์</h3><div id="devUserList"></div></div>
     <details class="card howto" style="margin-top:16px">
       <summary>วิธีเพิ่มผู้ใช้ใหม่</summary>
       <ol>
         <li>Firebase Console → Authentication → Users → <b>Add user</b> ใส่อีเมลและรหัสผ่านชั่วคราว</li>
         <li>คัดลอก <b>User UID</b> ของบัญชีนั้น</li>
         <li>กลับมาหน้านี้ กด <b>เพิ่มผู้ใช้</b> วาง UID แล้วเลือกบทบาท</li>
         <li>แจ้งผู้ใช้ให้กด "ลืมรหัสผ่าน" ที่หน้าเข้าสู่ระบบ เพื่อตั้งรหัสผ่านของตัวเอง</li>
       </ol>
     </details>`;

  const unsub = [
    onValue(ref(db, "users"), s => { users = s.val() || {}; render(); }),
    onValue(ref(db, "devices"), s => { devices = s.val() || {}; render(); })
  ];

  function render() {
    const ids = Object.keys(users);
    const web = ids.filter(id => users[id].role !== "device");
    const dev = ids.filter(id => users[id].role === "device");
    $("#userList").innerHTML = !web.length ? `<div class="empty">ยังไม่มีผู้ใช้</div>` : `<div class="scroll"><table>
      <tr><th>ชื่อ</th><th>อีเมล</th><th>บทบาท</th><th></th></tr>
      ${web.map(id => {
        const u = users[id], me = id === session.uid, [cls, label] = ROLE[u.role] || ["b-mute", u.role];
        return `<tr><td><b>${esc(u.name || "–")}</b>${me ? ' <span class="mute">(คุณ)</span>' : ""}</td>
          <td>${esc(u.username || "–")}</td><td><span class="badge ${cls}">${label}</span></td>
          <td class="act">${me ? `<span class="mute" style="font-size:13px">แก้บัญชีตัวเองไม่ได้</span>`
            : `<button class="btn ghost sm" data-edit="${esc(id)}">แก้ไข</button> <button class="btn ghost sm danger" data-del="${esc(id)}">นำออก</button>`}</td></tr>`;
      }).join("")}</table></div>`;
    $("#devUserList").innerHTML = !dev.length ? `<div class="empty">ยังไม่มีบัญชีอุปกรณ์</div>` : `<div class="scroll"><table>
      <tr><th>อีเมล</th><th>ส่งข้อมูลให้อุปกรณ์</th><th></th></tr>
      ${dev.map(id => {
        const u = users[id], d = devices[u.deviceId];
        return `<tr><td>${esc(u.username || id)}</td>
          <td>${d ? esc(`${d.name || u.deviceId} · ${d.location || ""}`) : `<span class="badge b-bad">ไม่พบอุปกรณ์ ${esc(u.deviceId)}</span>`}</td>
          <td class="act"><button class="btn ghost sm" data-edit="${esc(id)}">แก้ไข</button></td></tr>`;
      }).join("")}</table></div>`;
    document.querySelectorAll("#main [data-edit]").forEach(b => b.onclick = () => edit(b.dataset.edit));
    document.querySelectorAll("#main [data-del]").forEach(b => b.onclick = () => del(b.dataset.del));
  }

  function edit(uid) {
    const u = uid ? users[uid] : { role: "owner" };
    const devOpts = Object.keys(devices).map(id =>
      `<option value="${esc(id)}" ${u.deviceId === id ? "selected" : ""}>${esc(devices[id].name || id)} · ${esc(devices[id].location || "")}</option>`).join("");
    openDialog(uid ? "แก้ไขผู้ใช้" : "เพิ่มผู้ใช้",
      (uid ? field("uid", "User UID", uid, "readonly")
           : field("uid", "User UID (คัดลอกจาก Firebase Console → Authentication)", "", 'required autocomplete="off" spellcheck="false"')) +
      field("username", "อีเมล", u.username || "", 'required inputmode="email"') +
      field("name", "ชื่อที่แสดง", u.name || "") +
      `<label for="f_role">บทบาท</label><select id="f_role" name="role">
        <option value="owner" ${u.role === "owner" ? "selected" : ""}>เจ้าของกิจการ (ดูอย่างเดียว)</option>
        <option value="admin" ${u.role === "admin" ? "selected" : ""}>Admin (จัดการระบบได้)</option>
        <option value="device" ${u.role === "device" ? "selected" : ""}>บัญชีอุปกรณ์ (ใช้กับ ESP32)</option></select>
      <div id="devWrap"><label for="f_dev">ส่งข้อมูลให้อุปกรณ์</label><select id="f_dev" name="deviceId">${devOpts}</select></div>`,
      async v => {
        const key = v.uid.trim();
        if (!/^[A-Za-z0-9]{20,40}$/.test(key)) return "UID ไม่ถูกต้อง ให้คัดลอกจาก Authentication ทั้งชุด";
        if (!uid && users[key]) return "UID นี้มีอยู่ในระบบแล้ว";
        if (!v.username.trim()) return "กรอกอีเมล";
        if (v.role === "device" && !v.deviceId) return "ยังไม่มีอุปกรณ์ให้เลือก เพิ่มอุปกรณ์ก่อน";
        const data = { username: v.username.trim(), role: v.role };
        if (v.role === "device") data.deviceId = v.deviceId;
        else data.name = v.name.trim() || v.username.trim().split("@")[0];
        await set(ref(db, `users/${key}`), data);   // เขียนทับทั้งก้อน เพื่อลบ deviceId/name ที่ไม่ใช้แล้ว
      });
    const sync = () => $("#devWrap").classList.toggle("hide", $("#f_role").value !== "device");
    $("#f_role").onchange = sync; sync();
  }

  async function del(uid) {
    const u = users[uid];
    if (!confirm(`นำ ${u.name || u.username} ออกจากระบบ?\nบัญชีจะเข้าเว็บไม่ได้อีก (ถ้าต้องการลบบัญชีถาวร ให้ลบใน Firebase Console → Authentication ด้วย)`)) return;
    try { await remove(ref(db, `users/${uid}`)); }
    catch (err) { alert("นำออกไม่สำเร็จ (" + (err.code || err.message) + ")"); }
  }

  $("#addUser").onclick = () => edit(null);
  return () => unsub.forEach(u => u());
}
