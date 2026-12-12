const DB_NAME = "rafiq-special-education";
const DB_VERSION = 1;
let db;
const $ = (id) => document.getElementById(id);

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("students")) {
        const store = database.createObjectStore("students", { keyPath: "id" });
        store.createIndex("name", "name", { unique: false });
        store.createIndex("grade", "grade", { unique: false });
      }
      if (!database.objectStoreNames.contains("settings")) database.createObjectStore("settings", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function tx(store, mode = "readonly") { return db.transaction(store, mode).objectStore(store); }
function allStudents() {
  return new Promise((resolve, reject) => {
    const req = tx("students").getAll();
    req.onsuccess = () => resolve(req.result.sort((a,b) => a.name.localeCompare(b.name, "ar")));
    req.onerror = () => reject(req.error);
  });
}
function saveStudent(student) {
  return new Promise((resolve,reject) => {
    const req = tx("students","readwrite").put(student);
    req.onsuccess = resolve; req.onerror = () => reject(req.error);
  });
}
function deleteStudent(id) {
  return new Promise((resolve,reject) => {
    const req = tx("students","readwrite").delete(id);
    req.onsuccess = resolve; req.onerror = () => reject(req.error);
  });
}
function showToast(message) {
  const toast = $("toast"); toast.textContent = message; toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2300);
}
function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function makeId() { return (crypto.randomUUID ? crypto.randomUUID() : "stu-" + Date.now() + "-" + Math.random().toString(16).slice(2)); }

async function render() {
  const students = await allStudents();
  const q = $("searchInput").value.trim().toLocaleLowerCase("ar");
  const filtered = students.filter(s => (s.name+" "+s.grade+" "+s.number).toLocaleLowerCase("ar").includes(q));
  $("totalStudents").textContent = students.length;
  $("totalGrades").textContent = new Set(students.map(s=>s.grade).filter(Boolean)).size;
  $("lastSaved").textContent = students.length ? new Date(Math.max(...students.map(s=>s.updatedAt || s.createdAt))).toLocaleDateString("ar") : "—";
  $("studentsTable").innerHTML = filtered.length ? filtered.map(s => `
    <tr>
      <td>${safeText(s.name)}</td><td>${safeText(s.grade || "—")}</td><td>${safeText(s.number || "—")}</td>
      <td>${new Date(s.createdAt).toLocaleDateString("ar")}</td>
      <td><div class="row-actions"><button class="small-btn" data-edit="${safeText(s.id)}">تعديل</button><button class="small-btn delete" data-delete="${safeText(s.id)}">حذف</button></div></td>
    </tr>`).join("") : `<tr><td colspan="5" class="empty">${q ? "لا توجد نتائج مطابقة." : "لا توجد ملفات بعد. ابدأ بإضافة أول طالب."}</td></tr>`;
}

function openStudent(student) {
  $("studentForm").reset();
  $("studentId").value = student?.id || "";
  $("studentName").value = student?.name || "";
  $("studentGrade").value = student?.grade || "";
  $("studentSection").value = student?.section || "";
  $("studentNumber").value = student?.number || "";
  $("studentBirth").value = student?.birth || "";
  $("studentNotes").value = student?.notes || "";
  $("dialogTitle").textContent = student ? "تعديل ملف الطالب" : "إضافة طالب";
  $("studentDialog").showModal();
}
async function submitStudent(event) {
  event.preventDefault();
  const id = $("studentId").value || makeId();
  const existing = $("studentId").value ? (await allStudents()).find(s=>s.id===id) : null;
  const student = {
    id, name:$("studentName").value.trim(), grade:$("studentGrade").value.trim(),
    section:$("studentSection").value.trim(), number:$("studentNumber").value.trim() || ("RAF-" + Date.now().toString().slice(-7)),
    birth:$("studentBirth").value, notes:$("studentNotes").value.trim(),
    createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now(),
    assessments: [], plans: [], followups: []
  };
  if (existing) Object.assign(student, {assessments:existing.assessments||[],plans:existing.plans||[],followups:existing.followups||[]});
  await saveStudent(student); $("studentDialog").close(); await render(); showToast("تم حفظ ملف الطالب على هذا الجهاز");
}

async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:250000,hash:"SHA-256"}, material, {name:"AES-GCM",length:256}, false, ["encrypt","decrypt"]);
}
async function exportEncryptedBackup() {
  const password = $("backupPassword").value;
  if (password.length < 8) throw new Error("اكتب كلمة مرور من 8 أحرف على الأقل.");
  const payload = {format:"rafiq-backup",version:1,createdAt:new Date().toISOString(),students:await allStudents()};
  const salt=crypto.getRandomValues(new Uint8Array(16)), iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await deriveKey(password,salt);
  const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(JSON.stringify(payload)));
  const packageData={format:"RAFIQ_ENCRYPTED_BACKUP",version:1,salt:Array.from(salt),iv:Array.from(iv),data:Array.from(new Uint8Array(encrypted))};
  const blob=new Blob([JSON.stringify(packageData)],{type:"application/json"});
  const url=URL.createObjectURL(blob), a=document.createElement("a");
  a.href=url; a.download=`rafiq-backup-${new Date().toISOString().slice(0,10)}.rafiq`; a.click(); URL.revokeObjectURL(url);
  $("backupMessage").textContent="تم إنشاء النسخة المشفرة. احتفظ بالملف وكلمة المرور في مكانين آمنين.";
}
async function importEncryptedBackup(file) {
  const password=$("backupPassword").value;
  if(password.length<8) throw new Error("أدخل كلمة مرور النسخة أولاً.");
  const pack=JSON.parse(await file.text());
  if(pack.format!=="RAFIQ_ENCRYPTED_BACKUP" || pack.version!==1) throw new Error("صيغة النسخة غير مدعومة.");
  const key=await deriveKey(password,new Uint8Array(pack.salt));
  let plain;
  try { plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(pack.iv)},key,new Uint8Array(pack.data)); }
  catch { throw new Error("تعذر فك التشفير. تحقق من كلمة المرور وسلامة الملف."); }
  const payload=JSON.parse(new TextDecoder().decode(plain));
  if(payload.format!=="rafiq-backup" || !Array.isArray(payload.students)) throw new Error("محتوى النسخة غير صالح.");
  const replace=confirm("هل تريد استبدال ملفات الطلاب الحالية بالنسخة؟ اختر موافق للاستبدال أو إلغاء للإضافة دون حذف.");
  if(replace) {
    await new Promise((resolve,reject)=>{const r=tx("students","readwrite").clear();r.onsuccess=resolve;r.onerror=()=>reject(r.error);});
  }
  for(const student of payload.students) await saveStudent(student);
  $("backupMessage").textContent=`تمت استعادة ${payload.students.length} ملفاً بنجاح.`;
  await render();
}
function wire() {
  $("addStudentTop").onclick=()=>openStudent();
  $("closeStudent").onclick=$("cancelStudent").onclick=()=>$("studentDialog").close();
  $("studentForm").addEventListener("submit",submitStudent);
  $("searchInput").addEventListener("input",render);
  $("studentsTable").addEventListener("click",async e=>{
    const edit=e.target.closest("[data-edit]"), del=e.target.closest("[data-delete]");
    if(edit){const s=(await allStudents()).find(x=>x.id===edit.dataset.edit);if(s)openStudent(s);}
    if(del && confirm("هل تريد حذف ملف الطالب؟ لا يمكن التراجع عن الحذف دون نسخة احتياطية.")){await deleteStudent(del.dataset.delete);await render();showToast("تم حذف الملف");}
  });
  $("backupBtn").onclick=()=>$("backupDialog").showModal();
  $("closeBackup").onclick=()=>$("backupDialog").close();
  $("exportBackup").onclick=async()=>{try{await exportEncryptedBackup();}catch(e){$("backupMessage").textContent=e.message;}};
  $("importBackup").onchange=async e=>{const file=e.target.files[0];if(!file)return;try{await importEncryptedBackup(file);}catch(err){$("backupMessage").textContent=err.message;}e.target.value="";};
  $("connectionStatus").textContent=navigator.onLine ? "جاهز للعمل محلياً" : "غير متصل — البيانات متاحة";
  window.addEventListener("online",()=>$("connectionStatus").textContent="جاهز للعمل محلياً");
  window.addEventListener("offline",()=>$("connectionStatus").textContent="غير متصل — البيانات متاحة");
}
(async function init(){
  try {
    if(!("indexedDB" in window) || !("crypto" in window) || !crypto.subtle) throw new Error("المتصفح لا يدعم التخزين المحلي المشفر المطلوب.");
    db=await openDB(); wire(); await render();
    if("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("./sw.js").catch(()=>{});
  } catch(e) { alert("تعذر تشغيل التطبيق: "+e.message); }
})();
