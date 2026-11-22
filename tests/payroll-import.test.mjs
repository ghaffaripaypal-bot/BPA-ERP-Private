import test from "node:test";
import assert from "node:assert/strict";
import {
  extractAttendanceBlockIdentity,
  findPersonnelIdentityMatch,
  resolveAttendanceIdentity,
  isDailyLeaveStatus,
} from "../app/lib/personnel-identity.mjs";

test("extracts the real employee name and device code from Zaman Pardaz report blocks", () => {
  const row = Array(51).fill("");
  row[12] = "۱۰۲";
  row[14] = " : شناسه";
  row[17] = "102";
  row[22] = " : کد پرسنلی";
  row[25] = "ساناز  حقیقت نیا";
  row[32] = " : پرسنل";
  assert.deepEqual(extractAttendanceBlockIdentity([[], row, []]), {
    deviceCode: "102",
    personnelName: "ساناز  حقیقت نیا",
  });
});

test("matches exact, shortened and slightly misspelled attendance names without guessing ties", () => {
  const personnel = [
    { id: "1", personnelNo: "HR-1", fullName: "امین فلاحی غیاث آبادی" },
    { id: "2", personnelNo: "HR-2", fullName: "احسان پهلون زاده" },
    { id: "3", personnelNo: "HR-3", fullName: "اسحاق اسماعیل پورپنجک" },
  ];
  assert.equal(findPersonnelIdentityMatch(personnel, "130", "احسان پهلوان زاده")?.id, "2");
  assert.equal(findPersonnelIdentityMatch(personnel, "131", "امین فلاحی")?.id, "1");
  assert.equal(findPersonnelIdentityMatch(personnel, "82", "اسحاق اسمعیل پور")?.id, "3");
});

test("attendance keeps uniquely corroborated aliases, code-only identities, and names with an independent device number",()=>{
 const person={id:'A',personnelNo:'111',fullName:'همکار نمونه ساختگی'},people=[person,{id:'B',personnelNo:'112',fullName:'کارگر آزمایشی'}];
 for(const [code,name] of [['111','همکار نمونه'],['111',''],['998','همکار نمونه'],['','همکار نمونه ساختگی']])
  assert.deepEqual(resolveAttendanceIdentity(people,code,name),{person,conflict:false});
 assert.equal(resolveAttendanceIdentity(people,'111','کارگر آزمایشی').conflict,true);
 assert.deepEqual(resolveAttendanceIdentity(people,'999','بدون شناسنامه'),{person:undefined,conflict:false});
});

test("recognizes daily leave rows for payroll reconciliation", () => {
  assert.equal(isDailyLeaveStatus("مرخصی روزانه"), true);
  assert.equal(isDailyLeaveStatus("مرخصی ساعتی"), false);
});

test("individual report fields may follow their labels and a genuine code-only header remains usable", () => {
  assert.deepEqual(extractAttendanceBlockIdentity([["کد پرسنلی:", "۱۲۳", "پرسنل:", "همکار نمونه", "گزارش فردی"]]), {
    deviceCode: "123", personnelName: "همکار نمونه",
  });
  assert.deepEqual(extractAttendanceBlockIdentity([["۱۲۳","کد پرسنلی:", "", "پرسنل:", "", "گزارش فردی"]]), {
    deviceCode: "123", personnelName: "",
  });
});
