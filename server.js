"use strict";

const http = require("http");

const Router          = require("./utils/router");
const { rateLimiter } = require("./middleware/rateLimit.middleware");
const { PORT }        = require("./config/constants");
const { seed }        = require("./config/seed");

// Routes
const authRoutes      = require("./routes/auth.routes");
const userRoutes      = require("./routes/users.routes");
const recordRoutes    = require("./routes/records.routes");
const dashboardRoutes = require("./routes/dashboard.routes");
const adminRoutes     = require("./routes/admin.routes");

// App setup
const router = new Router();
router.use(rateLimiter(200, 60_000));

router.get("/health", async (req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
});

router.get("/api", async (req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({
    name: "Finance Dashboard API", version: "1.0.0",
    docs: "See README.md for full API documentation",
    endpoints: {
      auth:      ["/api/auth/register", "/api/auth/login", "/api/auth/me", "/api/auth/logout"],
      users:     ["/api/users", "/api/users/:id", "/api/users/:id/status"],
      records:   ["/api/records", "/api/records/:id"],
      dashboard: ["/api/dashboard/summary", "/api/dashboard/categories",
                  "/api/dashboard/trends/monthly", "/api/dashboard/trends/weekly",
                  "/api/dashboard/recent", "/api/dashboard/insights"],
      admin:     ["/api/admin/audit-log", "/api/admin/stats"],
    },
  }));
});

authRoutes(router);
userRoutes(router);
recordRoutes(router);
dashboardRoutes(router);
adminRoutes(router);

const server = http.createServer((req, res) => router.handle(req, res));

seed();

server.listen(PORT, () => {
  console.log(`\n🚀  Finance Backend running at http://localhost:${PORT}`);
  console.log(`   Health:  GET  http://localhost:${PORT}/health`);
  console.log(`   API:     GET  http://localhost:${PORT}/api`);
  console.log(`\n   Demo credentials:`);
  console.log(`     admin@example.com   / admin123`);
  console.log(`     analyst@example.com / analyst123`);
  console.log(`     viewer@example.com  / viewer123\n`);
});

server.on("error", (err) => { console.error("[server error]", err); process.exit(1); });

module.exports = server;
