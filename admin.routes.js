"use strict";

const { success }  = require("../utils/response");
const { authenticate, authorize } = require("../middleware/auth.middleware");
const { db }       = require("../config/database");
const analytics    = require("../services/analytics.service");
const User         = require("../models/user.model");
const Record       = require("../models/record.model");
const { DEFAULT_PAGE, DEFAULT_LIMIT } = require("../config/constants");

/**
 * GET /api/admin/audit-log
 * Admin only. Returns paginated audit trail of all actions.
 * Query: ?page=1&limit=50&action=LOGIN&userId=<id>
 */
async function auditLog(req, res) {
  let entries = [...db.auditLog].reverse(); // newest first

  const { action, userId, page = DEFAULT_PAGE, limit = DEFAULT_LIMIT } = req.query;
  if (action)  entries = entries.filter(e => e.action   === action.toUpperCase());
  if (userId)  entries = entries.filter(e => e.userId   === userId);

  const p = Math.max(1, parseInt(page, 10));
  const l = Math.min(200, Math.max(1, parseInt(limit, 10)));
  const slice = entries.slice((p - 1) * l, p * l);

  return success(res, slice, 200, {
    pagination: {
      total:      entries.length,
      page:       p,
      limit:      l,
      totalPages: Math.ceil(entries.length / l),
      hasNext:    p * l < entries.length,
      hasPrev:    p > 1,
    },
  });
}

/**
 * GET /api/admin/stats
 * Admin only. System-wide stats snapshot.
 */
async function stats(req, res) {
  const users   = User.findAll();
  const records = Record.allActive();

  const usersByRole   = users.reduce((acc, u) => { acc[u.role] = (acc[u.role] || 0) + 1; return acc; }, {});
  const usersByStatus = users.reduce((acc, u) => { acc[u.status] = (acc[u.status] || 0) + 1; return acc; }, {});

  return success(res, {
    users:   { total: users.length, byRole: usersByRole, byStatus: usersByStatus },
    records: { total: records.length, softDeleted: db.auditLog.filter(e => e.action === "DELETE_RECORD").length },
    audit:   { totalActions: db.auditLog.length },
    finance: analytics.getSummary(),
  });
}

function register_routes(router) {
  router.get("/api/admin/audit-log", authenticate, authorize("VIEW_USERS"), auditLog);
  router.get("/api/admin/stats",     authenticate, authorize("VIEW_USERS"), stats);
}

module.exports = register_routes;
