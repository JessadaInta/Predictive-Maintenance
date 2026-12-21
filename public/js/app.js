// ===== app.js — เข้าสู่ระบบ แยกสิทธิ์ และสลับหน้า =====
import { auth, db, EMAIL_DOMAIN } from "./firebase.js";
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/12.0.0/firebase-database.js";
import { startDash } from "./dashboard.js";
import { startAlerts } from "./alerts.js";
import { startDevices, startLimits, startUsers } from "./admin.js";

const $ = s => document.querySelector(s);
const toEmail = u => (u.includes("@") ? u : u + EMAIL_DOMAIN);

// สถานะของผู้ใช้ที่เข้าสู่ระบบอยู่
export const session = { uid: null, name: "", role: null };
let cleanup = null;   // ฟังก์ชันหยุด listener ของหน้าปัจจุบัน
const stopPage = () => { if (cleanup) { cleanup(); cleanup = null; } };

// ---------- เมนูตามบทบาท ----------
const NAV = {
  owner: [["dash", "ภาพรวม"], ["alerts", "ประวัติการแจ้งเตือน"]],
  admin: [["dash", "ภาพรวม"], ["alerts", "ประวัติการแจ้งเตือน"], ["devices", "อุปกรณ์"],
          ["limits", "ตั้งค่าเกณฑ์"], ["users", "ผู้ใช้"]]
};
const ROLE_LABEL = { admin: "Admin ผู้ดูแลระบบ", owner: "เจ้าของกิจการ" };

// ---------- แสดงหน้าจอ ----------
function show(id) {
  ["#boot", "#login", "#app"].forEach(s => $(s).classList.toggle("hide", s !== id));
}

// ---------- ข้อความ error ภาษาไทย ----------
function authError(code) {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":     return "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
    case "auth/too-many-requests": return "พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่";
    case "auth/network-request-failed": return "เชื่อมต่ออินเทอร์เน็ตไม่ได้";
    case "auth/user-disabled":     return "บัญชีนี้ถูกระงับการใช้งาน";
    default:                       return "เข้าสู่ระบบไม่สำเร็จ (" + code + ")";
  }
}

// ---------- Login ----------
$("#loginForm").onsubmit = async e => {
  e.preventDefault();
  const u = $("#u").value.trim(), p = $("#p").value;
  if (!u || !p) { $("#err").textContent = "กรอกอีเมลและรหัสผ่านให้ครบก่อนเข้าสู่ระบบ"; return; }
  $("#err").textContent = "";
  $("#loginBtn").disabled = true; $("#loginBtn").textContent = "กำลังเข้าสู่ระบบ...";
  try {
    await signInWithEmailAndPassword(auth, toEmail(u), p);
    // onAuthStateChanged จะทำงานต่อเอง
  } catch (err) {
    $("#err").textContent = authError(err.code);
  } finally {
    $("#loginBtn").disabled = false; $("#loginBtn").textContent = "เข้าสู่ระบบ";
  }
};

// ---------- ลืมรหัสผ่าน ----------
$("#forgot").onclick = async () => {
  const u = $("#u").value.trim();
  if (!u.includes("@") || u.endsWith(EMAIL_DOMAIN)) {
    $("#err").textContent = "กรอกอีเมลจริงของคุณในช่องด้านบนก่อน แล้วกดลืมรหัสผ่านอีกครั้ง";
    return;
  }
  try {
    await sendPasswordResetEmail(auth, u);
    $("#err").textContent = "";
    alert("ถ้าอีเมลนี้มีบัญชีอยู่ในระบบ จะได้รับลิงก์ตั้งรหัสผ่านใหม่ทางอีเมล");
  } catch (err) {
    $("#err").textContent = authError(err.code);
  }
};

// ---------- Logout ----------
$("#logout").onclick = () => { stopPage(); signOut(auth); };

// ---------- ตรวจสถานะการเข้าสู่ระบบ (ทำงานทั้งตอนเปิดหน้าและตอน login/logout) ----------
onAuthStateChanged(auth, async user => {
  stopPage();
  if (!user) {
    Object.assign(session, { uid: null, name: "", role: null });
    $("#p").value = "";
    show("#login");
    return;
  }
  try {
    const profile = (await get(ref(db, "users/" + user.uid))).val();
    if (!profile || !NAV[profile.role]) {
      // ไม่มีข้อมูลใน /users หรือเป็นบัญชีอุปกรณ์ → ไม่ให้เข้าเว็บ
      await signOut(auth);
      $("#err").textContent = "บัญชีนี้ไม่มีสิทธิ์เข้าใช้งานเว็บ กรุณาติดต่อผู้ดูแลระบบ";
      return;
    }
    Object.assign(session, { uid: user.uid, name: profile.name || profile.username || user.email, role: profile.role });
    $("#whoName").textContent = session.name;
    $("#whoRole").textContent = ROLE_LABEL[session.role];
    show("#app");
    go(location.hash.slice(1) || "dash");
  } catch (err) {
    await signOut(auth);
    $("#err").textContent = "อ่านข้อมูลผู้ใช้ไม่ได้ (" + (err.code || err.message) + ")";
  }
});

// ---------- เปลี่ยนหน้า (มีการตรวจสิทธิ์) ----------
function go(p) {
  const allowed = NAV[session.role].map(([k]) => k);
  if (!allowed.includes(p)) p = "dash";          // owner พิมพ์ #users ใน URL ก็เข้าไม่ได้
  if (location.hash.slice(1) !== p) history.replaceState(null, "", "#" + p);
  stopPage();
  $("#nav").innerHTML = NAV[session.role]
    .map(([k, t]) => `<button data-k="${k}" ${k === p ? 'aria-current="page"' : ""}>${t}</button>`).join("");
  $("#nav").querySelectorAll("button").forEach(b => (b.onclick = () => go(b.dataset.k)));
  window.scrollTo(0, 0);
  if (p === "dash") { cleanup = startDash(); return; }
  if (p === "alerts") { cleanup = startAlerts(session); return; }
  if (p === "devices") { cleanup = startDevices(); return; }
  if (p === "limits") { cleanup = startLimits(session); return; }
  if (p === "users") { cleanup = startUsers(session); return; }
}
window.addEventListener("hashchange", () => { if (session.role) go(location.hash.slice(1)); });
