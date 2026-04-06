"use strict";

/**
 * Integration test suite — pure Node.js, no external test framework.
 * Tests every major route and access-control rule.
 *
 * Run: node tests/run_tests.js
 */

const http = require("http");

// ── Minimal test runner ───────────────────────────────────────────────────────
let passed = 0, failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  ✓  ${label}`);
    passed++;
  } else {
    console.error(`  ✗  ${label}`);
    failed++;
  }
}

async function describe(suite, fn) {
  console.log(`\n▶  ${suite}`);
  await fn();
}

// ── HTTP helper ───────────────────────────────────────────────────────────────
function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const opts = {
      hostname: "127.0.0.1",
      port:     3001,
      path,
      method,
      headers: {
        "Content-Type":  "application/json",
        "Content-Length": payload ? Buffer.byteLength(payload) : 0,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    };

    const req = http.request(opts, (res) => {
      let data = "";
      res.on("data", (c) => { data += c; });
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });

    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const get    = (p, t)    => request("GET",    p, null, t);
const post   = (p, b, t) => request("POST",   p, b,    t);
const patch  = (p, b, t) => request("PATCH",  p, b,    t);
const del    = (p, t)    => request("DELETE",  p, null, t);

// ── Test state ────────────────────────────────────────────────────────────────
let adminToken, analystToken, viewerToken;
let adminId, analystId, viewerId;
let recordId;

// ── Start server in test mode ─────────────────────────────────────────────────
process.env.PORT = 3001;
const server = require("../src/server");

async function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Tests ─────────────────────────────────────────────────────────────────────

async function runTests() {
  await wait(300);

  await describe("Health & API info", async () => {
    const h = await get("/health");
    assert(h.status === 200,                  "GET /health returns 200");
    assert(h.body.status === "ok",            "health body has status: ok");

    const a = await get("/api");
    assert(a.status === 200,                  "GET /api returns 200");
    assert(a.body.name === "Finance Dashboard API", "API info has correct name");
    assert(Array.isArray(a.body.endpoints?.admin), "API info includes admin endpoints");
  });

  await describe("Authentication", async () => {
    const r1 = await post("/api/auth/register", {
      name: "Test Admin", email: "testadmin@test.com", password: "secret123", role: "admin",
    });
    assert(r1.status === 201,       "POST /register creates user (201)");
    assert(!!r1.body.data.token,    "Register returns JWT token");
    assert(!r1.body.data.user.password, "Password not exposed in response");
    adminToken = r1.body.data.token;
    adminId    = r1.body.data.user.id;

    const r2 = await post("/api/auth/register", {
      name: "Test Analyst", email: "testanalyst@test.com", password: "secret123", role: "analyst",
    });
    analystToken = r2.body.data.token;
    analystId    = r2.body.data.user.id;

    const r3 = await post("/api/auth/register", {
      name: "Test Viewer", email: "testviewer@test.com", password: "secret123", role: "viewer",
    });
    viewerToken = r3.body.data.token;
    viewerId    = r3.body.data.user.id;

    const login = await post("/api/auth/login", { email: "testadmin@test.com", password: "secret123" });
    assert(login.status === 200,    "POST /login returns 200");
    assert(!!login.body.data.token, "Login returns token");

    const bad = await post("/api/auth/login", { email: "testadmin@test.com", password: "wrong" });
    assert(bad.status === 401,      "Wrong password returns 401");

    const dup = await post("/api/auth/register", {
      name: "Dup", email: "testadmin@test.com", password: "secret123", role: "viewer",
    });
    assert(dup.status === 409,      "Duplicate email returns 409");

    const me = await get("/api/auth/me", adminToken);
    assert(me.status === 200,       "GET /me returns 200");
    assert(me.body.data.user.email === "testadmin@test.com", "/me returns correct user");

    const meUnauth = await get("/api/auth/me");
    assert(meUnauth.status === 401, "/me without token returns 401");

    const v = await post("/api/auth/register", { email: "x@x.com" });
    assert(v.status === 422,        "Incomplete register body returns 422");
    assert(Array.isArray(v.body.error?.details), "Validation error has details array");

    const logout = await post("/api/auth/logout", null, adminToken);
    assert(logout.status === 200,   "POST /logout returns 200");
  });

  await describe("User management", async () => {
    const list = await get("/api/users", adminToken);
    assert(list.status === 200,     "Admin can list users");
    assert(Array.isArray(list.body.data), "User list is array");
    assert(!!list.body.pagination,  "User list has pagination");
    assert(list.body.data.every(u => !u.password), "No passwords in user list");

    const roleFilter = await get("/api/users?role=admin", adminToken);
    assert(roleFilter.body.data.every(u => u.role === "admin"), "Role filter works");

    const statusFilter = await get("/api/users?status=active", adminToken);
    assert(statusFilter.body.data.every(u => u.status === "active"), "Status filter works");

    const vList = await get("/api/users", viewerToken);
    assert(vList.status === 403,    "Viewer cannot list users (403)");

    const anList = await get("/api/users", analystToken);
    assert(anList.status === 403,   "Analyst cannot list users (403)");

    const u = await get(`/api/users/${viewerId}`, adminToken);
    assert(u.status === 200,        "Admin can fetch any user");

    const self = await get(`/api/users/${viewerId}`, viewerToken);
    assert(self.status === 200,     "Viewer can fetch self");

    const other = await get(`/api/users/${adminId}`, viewerToken);
    assert(other.status === 403,    "Viewer cannot fetch other user (403)");

    const status = await patch(`/api/users/${analystId}/status`, { status: "inactive" }, adminToken);
    assert(status.status === 200,   "Admin can set user status");
    assert(status.body.data.user.status === "inactive", "Status correctly set to inactive");

    const inact = await post("/api/auth/login", { email: "testanalyst@test.com", password: "secret123" });
    assert(inact.status === 403,    "Inactive user cannot login");

    await patch(`/api/users/${analystId}/status`, { status: "active" }, adminToken);

    const tmp = await post("/api/auth/register", {
      name: "Temp", email: "temp@test.com", password: "secret123", role: "viewer",
    });
    const tmpId = tmp.body.data.user.id;
    const deleted = await del(`/api/users/${tmpId}`, adminToken);
    assert(deleted.status === 200,  "Admin can delete user");

    const gone = await get(`/api/users/${tmpId}`, adminToken);
    assert(gone.status === 404,     "Deleted user returns 404");

    const selfDel = await del(`/api/users/${adminId}`, adminToken);
    assert(selfDel.status === 400,  "Admin cannot delete self (400)");

    const badStatus = await patch(`/api/users/${viewerId}/status`, { status: "banned" }, adminToken);
    assert(badStatus.status === 422, "Invalid status value returns 422");
  });

  await describe("Financial Records – CRUD", async () => {
    const r = await post("/api/records", {
      amount: 2500, type: "income", category: "salary",
      date: "2024-03-15", notes: "March salary",
    }, adminToken);
    assert(r.status === 201,        "Admin creates record (201)");
    assert(r.body.data.record.amount === 2500, "Amount stored correctly");
    assert(r.body.data.record.type === "income", "Type stored correctly");
    assert(r.body.data.record.category === "salary", "Category stored correctly");
    assert(r.body.data.record.date === "2024-03-15", "Date stored as YYYY-MM-DD");
    assert(r.body.data.record.createdBy === adminId, "createdBy set correctly");
    recordId = r.body.data.record.id;

    const ar = await post("/api/records", {
      amount: 100, type: "expense", category: "transport",
      date: "2024-03-20", notes: "Bus pass",
    }, analystToken);
    assert(ar.status === 201,       "Analyst can create record");

    const vr = await post("/api/records", {
      amount: 50, type: "expense", category: "groceries", date: "2024-03-21",
    }, viewerToken);
    assert(vr.status === 403,       "Viewer cannot create record (403)");

    const list = await get("/api/records", viewerToken);
    assert(list.status === 200,     "Viewer can list records");
    assert(!!list.body.pagination,  "Records list has pagination");

    const one = await get(`/api/records/${recordId}`, viewerToken);
    assert(one.status === 200,      "Viewer can fetch single record");
    assert(one.body.data.record.id === recordId, "Correct record returned");

    const upd = await patch(`/api/records/${recordId}`, { amount: 3000, notes: "Updated" }, analystToken);
    assert(upd.status === 200,      "Analyst can update record");
    assert(upd.body.data.record.amount === 3000, "Record amount updated correctly");
    assert(upd.body.data.record.notes === "Updated", "Notes updated correctly");
    assert(upd.body.data.record.category === "salary", "Other fields unchanged");

    const vUpd = await patch(`/api/records/${recordId}`, { amount: 1 }, viewerToken);
    assert(vUpd.status === 403,     "Viewer cannot update record (403)");

    const aDel = await del(`/api/records/${recordId}`, analystToken);
    assert(aDel.status === 403,     "Analyst cannot delete record (403)");

    const vDel = await del(`/api/records/${recordId}`, viewerToken);
    assert(vDel.status === 403,     "Viewer cannot delete record (403)");

    const dDel = await del(`/api/records/${recordId}`, adminToken);
    assert(dDel.status === 200,     "Admin can delete record");

    const gone = await get(`/api/records/${recordId}`, adminToken);
    assert(gone.status === 404,     "Soft-deleted record returns 404");
  });

  await describe("Financial Records – Filtering & Pagination", async () => {
    // Seed records for filter tests
    await post("/api/records", { amount: 1000, type: "income",  category: "freelance", date: "2024-01-10", notes: "Freelance project" }, adminToken);
    await post("/api/records", { amount: 200,  type: "expense", category: "utilities", date: "2024-01-20", notes: "Electric bill" },      adminToken);
    await post("/api/records", { amount: 800,  type: "income",  category: "salary",    date: "2024-02-05", notes: "Salary" },              adminToken);
    await post("/api/records", { amount: 150,  type: "expense", category: "transport", date: "2024-02-14", notes: "Monthly pass" },        adminToken);

    const incomeOnly = await get("/api/records?type=income", adminToken);
    assert(incomeOnly.body.data.every(r => r.type === "income"), "Filter type=income works");

    const catFilter = await get("/api/records?category=salary", adminToken);
    assert(catFilter.body.data.every(r => r.category === "salary"), "Filter category=salary works");

    const dateFilter = await get("/api/records?startDate=2024-01-01&endDate=2024-01-31", adminToken);
    assert(dateFilter.body.data.every(r => r.date >= "2024-01-01" && r.date <= "2024-01-31"), "Date range filter works");
    assert(dateFilter.body.data.length > 0, "Date range returns records");

    const searchResult = await get("/api/records?search=Electric", adminToken);
    assert(searchResult.body.data.length > 0, "Search finds records by notes");

    const pg1 = await get("/api/records?page=1&limit=3", adminToken);
    assert(pg1.body.data.length <= 3,        "Pagination limit respected");
    assert(pg1.body.pagination.page === 1,   "Pagination page=1 correct");
    assert(pg1.body.pagination.hasPrev === false, "Page 1 hasPrev=false");

    const pg2 = await get("/api/records?page=2&limit=3", adminToken);
    assert(pg2.body.pagination.hasPrev === true, "Page 2 hasPrev=true");
    assert(pg2.body.pagination.page === 2,   "Pagination page=2 correct");
  });

  await describe("Record Validation", async () => {
    const invalid = await post("/api/records", { amount: -5, type: "income" }, adminToken);
    assert(invalid.status === 422,  "Invalid record body returns 422");
    assert(Array.isArray(invalid.body.error?.details), "Validation details is array");

    const badType = await post("/api/records", { amount: 100, type: "transfer", category: "salary", date: "2024-01-01" }, adminToken);
    assert(badType.status === 422,  "Invalid type returns 422");

    const badCat = await post("/api/records", { amount: 100, type: "income", category: "moonbeams", date: "2024-01-01" }, adminToken);
    assert(badCat.status === 422,   "Invalid category returns 422");

    const badDate = await post("/api/records", { amount: 100, type: "income", category: "salary", date: "not-a-date" }, adminToken);
    assert(badDate.status === 422,  "Invalid date returns 422");

    const zeroAmt = await post("/api/records", { amount: 0, type: "income", category: "salary", date: "2024-01-01" }, adminToken);
    assert(zeroAmt.status === 422,  "Zero amount returns 422");
  });

  await describe("Dashboard Analytics", async () => {
    const summary = await get("/api/dashboard/summary", viewerToken);
    assert(summary.status === 200,  "Viewer can access summary");
    assert("totalIncome"   in summary.body.data, "Summary has totalIncome");
    assert("totalExpenses" in summary.body.data, "Summary has totalExpenses");
    assert("netBalance"    in summary.body.data, "Summary has netBalance");
    assert("totalRecords"  in summary.body.data, "Summary has totalRecords");
    assert(
      Math.abs(summary.body.data.netBalance - (summary.body.data.totalIncome - summary.body.data.totalExpenses)) < 0.01,
      "netBalance = totalIncome - totalExpenses"
    );

    const cats = await get("/api/dashboard/categories", viewerToken);
    assert(cats.status === 200,     "Category breakdown endpoint works");
    assert(Array.isArray(cats.body.data), "Category data is array");
    if (cats.body.data.length > 0) {
      const c = cats.body.data[0];
      assert(typeof c.income === "number", "Category has income");
      assert(typeof c.expense === "number", "Category has expense");
      assert(typeof c.net === "number",    "Category has net");
    }

    const monthly = await get("/api/dashboard/trends/monthly?months=6", analystToken);
    assert(monthly.status === 200,  "Monthly trends endpoint works");
    assert(Array.isArray(monthly.body.data), "Monthly trends is array");
    if (monthly.body.data.length > 0) {
      assert(/^\d{4}-\d{2}$/.test(monthly.body.data[0].month), "Month key is YYYY-MM format");
    }

    const weekly = await get("/api/dashboard/trends/weekly", analystToken);
    assert(weekly.status === 200,   "Weekly trends endpoint works");

    const recent = await get("/api/dashboard/recent?limit=5", viewerToken);
    assert(recent.status === 200,   "Recent activity endpoint works");
    assert(recent.body.data.length <= 5, "Recent respects limit param");

    const insights = await get("/api/dashboard/insights", analystToken);
    assert(insights.status === 200, "Analyst can access insights");
    assert("savingsRate"             in insights.body.data, "Insights has savingsRate");
    assert("topExpenseCategory"      in insights.body.data, "Insights has topExpenseCategory");
    assert("topIncomeCategory"       in insights.body.data, "Insights has topIncomeCategory");
    assert("monthOverMonthChange"    in insights.body.data, "Insights has monthOverMonthChange");
    assert("averageTransactionAmount" in insights.body.data, "Insights has averageTransactionAmount");

    const vInsights = await get("/api/dashboard/insights", viewerToken);
    assert(vInsights.status === 403,"Viewer cannot access insights (403)");

    const unauthSum = await get("/api/dashboard/summary");
    assert(unauthSum.status === 401, "Unauth GET /dashboard/summary returns 401");
  });

  await describe("Admin endpoints – audit log & stats", async () => {
    // Perform some actions to populate audit log
    await post("/api/auth/login", { email: "testadmin@test.com", password: "secret123" });

    const auditLog = await get("/api/admin/audit-log", adminToken);
    assert(auditLog.status === 200,  "Admin GET /admin/audit-log returns 200");
    assert(Array.isArray(auditLog.body.data), "Audit log is array");
    assert(auditLog.body.data.length > 0,    "Audit log has entries");
    assert(!!auditLog.body.pagination,        "Audit log is paginated");
    const entry = auditLog.body.data[0];
    assert(!!entry.action,    "Audit entry has action field");
    assert(!!entry.userId,    "Audit entry has userId field");
    assert(!!entry.timestamp, "Audit entry has timestamp field");

    // Filter audit log by action
    const loginAudit = await get("/api/admin/audit-log?action=LOGIN", adminToken);
    assert(loginAudit.status === 200, "Audit log action filter works");
    assert(loginAudit.body.data.every(e => e.action === "LOGIN"), "Filtered entries match action");

    // Viewer blocked from audit log
    const vAudit = await get("/api/admin/audit-log", viewerToken);
    assert(vAudit.status === 403, "Viewer cannot access audit log (403)");

    // Analyst blocked from audit log
    const anAudit = await get("/api/admin/audit-log", analystToken);
    assert(anAudit.status === 403, "Analyst cannot access audit log (403)");

    // Stats
    const stats = await get("/api/admin/stats", adminToken);
    assert(stats.status === 200,   "Admin GET /admin/stats returns 200");
    assert(!!stats.body.data.users,   "Stats has users section");
    assert(!!stats.body.data.records, "Stats has records section");
    assert(!!stats.body.data.finance, "Stats has finance section");
    assert(!!stats.body.data.audit,   "Stats has audit section");
    assert(typeof stats.body.data.users.total === "number", "Stats users.total is number");
    assert(typeof stats.body.data.users.byRole === "object", "Stats has users.byRole breakdown");

    const vStats = await get("/api/admin/stats", viewerToken);
    assert(vStats.status === 403, "Viewer cannot access stats (403)");
  });

  await describe("Unauthenticated access", async () => {
    const r = await get("/api/records");
    assert(r.status === 401, "Unauthenticated GET /records returns 401");

    const d = await get("/api/dashboard/summary");
    assert(d.status === 401, "Unauthenticated GET /dashboard/summary returns 401");

    const u = await get("/api/users");
    assert(u.status === 401, "Unauthenticated GET /users returns 401");
  });

  await describe("JWT & token security", async () => {
    const malformed = await get("/api/records", "not.a.valid.jwt");
    assert(malformed.status === 401, "Malformed JWT returns 401");

    const badsig = await get("/api/records", "eyJhbGciOiJIUzI1NiJ9.eyJpZCI6InRlc3QifQ.invalidsignature");
    assert(badsig.status === 401, "Invalid JWT signature returns 401");

    const noBearer = await get("/api/records", "");
    assert(noBearer.status === 401, "Empty token returns 401");
  });

  await describe("Error handling & edge cases", async () => {
    const notFound = await get("/api/nonexistent");
    assert(notFound.status === 404, "Unknown route returns 404");
    assert(notFound.body.success === false, "404 body has success:false");

    const recNotFound = await get("/api/records/00000000-0000-0000-0000-000000000000", adminToken);
    assert(recNotFound.status === 404, "Non-existent record returns 404");

    const userNotFound = await get("/api/users/00000000-0000-0000-0000-000000000000", adminToken);
    assert(userNotFound.status === 404, "Non-existent user returns 404");

    const patchNotFound = await patch("/api/records/00000000-0000-0000-0000-000000000000", { notes: "x" }, adminToken);
    assert(patchNotFound.status === 404, "PATCH non-existent record returns 404");

    // Error response shape
    const errResp = await get("/api/records");
    assert(errResp.body.success === false,          "Error body: success=false");
    assert(typeof errResp.body.error?.message === "string", "Error body: has message string");

    // Success response shape
    const okResp = await get("/api/records", adminToken);
    assert(okResp.body.success === true, "Success body: success=true");
    assert("data" in okResp.body,        "Success body: has data field");
  });

  // ── Results ───────────────────────────────────────────────────────────────
  const total = passed + failed;
  console.log(`\n${"═".repeat(55)}`);
  console.log(`Tests: ${total}  |  Passed: ${passed}  |  Failed: ${failed}`);
  console.log("═".repeat(55));
  if (failed === 0) console.log("✅  ALL TESTS PASSED");
  else console.log("❌  SOME TESTS FAILED");

  server.close();
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error("Test runner crashed:", err);
  server.close();
  process.exit(1);
});
