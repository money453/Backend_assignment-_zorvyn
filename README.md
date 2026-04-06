# Finance Dashboard Backend

A production-quality REST API for a finance dashboard system with role-based access control, financial record management, and analytics — built with **zero external dependencies** using only Node.js built-in modules.

---

## Design Decisions & Assumptions

### No External Dependencies
The assignment permits any stack. I chose to implement everything with Node.js built-ins to demonstrate deep understanding of the underlying primitives:

| Concern | Approach |
|---|---|
| HTTP routing | Custom `Router` class (path params, middleware chain) |
| JWT auth | HS256 via `crypto.createHmac` |
| Password hashing | PBKDF2 via `crypto.pbkdf2Sync` (100k iterations, SHA-512) |
| Storage | In-memory `Map`-based store (swap in SQLite/Postgres trivially) |
| Validation | Hand-rolled validator (no Joi/Zod) |
| Testing | Custom test runner (no Jest/Mocha) |

### Storage
An in-memory store is used. The `database.js` module exposes a clean generic interface (`insert`, `findById`, `findAll`, `findWhere`, `update`, `remove`) — replacing it with a real DB requires only changes to that one file, not to any service or route.

### Role Model
Three roles with explicitly defined permission gates:

| Permission | Admin | Analyst | Viewer |
|---|---|---|---|
| View records & dashboard | ✅ | ✅ | ✅ |
| Create / update records | ✅ | ✅ | ❌ |
| Delete records | ✅ | ❌ | ❌ |
| Manage users | ✅ | ❌ | ❌ |
| Access insights (analytics) | ✅ | ✅ | ❌ |

### Soft Deletes
Records are never hard-deleted. A `deletedAt` timestamp is set instead, preserving history and audit integrity.

### Open Registration
For demo convenience, any role (including `admin`) can be registered. In production, admin registration would require an existing admin token.

---

## Project Structure

```
finance-backend/
├── src/
│   ├── config/
│   │   ├── constants.js      # Roles, permissions, limits
│   │   ├── database.js       # In-memory store + generic CRUD helpers
│   │   └── seed.js           # Demo data (3 users, 60 records)
│   ├── middleware/
│   │   ├── auth.middleware.js      # JWT verification + role authorization
│   │   └── rateLimit.middleware.js # Sliding-window rate limiter
│   ├── models/
│   │   ├── user.model.js     # User CRUD, authentication
│   │   └── record.model.js   # Financial record CRUD + filtering
│   ├── routes/
│   │   ├── auth.routes.js    # register, login, me, logout
│   │   ├── users.routes.js   # user management
│   │   ├── records.routes.js # financial record CRUD
│   │   └── dashboard.routes.js # analytics endpoints
│   ├── services/
│   │   └── analytics.service.js # Summary, trends, insights engine
│   └── utils/
│       ├── jwt.js            # HS256 sign/verify
│       ├── password.js       # PBKDF2 hash/compare
│       ├── response.js       # Uniform JSON response helpers
│       ├── router.js         # HTTP router implementation
│       └── validators.js     # Input validation
├── tests/
│   └── run_tests.js          # 54-test integration suite
├── package.json
└── README.md
```

---

## Getting Started

**Requirements:** Node.js ≥ 18. No `npm install` needed.

```bash
# Start the server
node src/server.js

# Run tests
node tests/run_tests.js
```

Server starts at `http://localhost:3000`.

### Demo Credentials (auto-seeded)

| Email | Password | Role |
|---|---|---|
| admin@example.com | admin123 | admin |
| analyst@example.com | analyst123 | analyst |
| viewer@example.com | viewer123 | viewer |

---

## API Reference

All protected endpoints require `Authorization: Bearer <token>`.  
All responses follow the shape: `{ success: true, data: ... }` or `{ success: false, error: { message, details? } }`.

---

### Auth

#### `POST /api/auth/register`
Create a new user account.

```json
// Request body
{ "name": "Alice", "email": "alice@example.com", "password": "secret123", "role": "viewer" }

// Response 201
{ "success": true, "data": { "user": { "id": "...", "name": "Alice", ... }, "token": "eyJ..." } }
```

#### `POST /api/auth/login`
```json
// Request body
{ "email": "admin@example.com", "password": "admin123" }

// Response 200
{ "success": true, "data": { "user": { ... }, "token": "eyJ..." } }
```

#### `GET /api/auth/me` 🔒
Returns the currently authenticated user.

#### `POST /api/auth/logout` 🔒
Semantic logout (JWT is stateless; client discards the token).

---

### Users 🔒

#### `GET /api/users` *(admin only)*
List all users with optional filters.

Query params: `role`, `status`, `page`, `limit`

```json
// Response 200
{
  "success": true,
  "data": [ { "id": "...", "name": "...", "email": "...", "role": "...", "status": "active" } ],
  "pagination": { "total": 3, "page": 1, "limit": 20, "totalPages": 1 }
}
```

#### `GET /api/users/:id` *(admin or self)*
Fetch a single user.

#### `PATCH /api/users/:id` *(admin or self)*
Update user fields. Non-admins cannot change `role` or `status`.

```json
{ "name": "New Name", "password": "newpassword" }
```

#### `PATCH /api/users/:id/status` *(admin only)*
```json
{ "status": "inactive" }
```

#### `DELETE /api/users/:id` *(admin only)*
Permanently delete a user. Cannot delete yourself.

---

### Financial Records 🔒

#### `GET /api/records` *(all roles)*
List records with filtering and pagination.

Query params:
| Param | Example | Description |
|---|---|---|
| `type` | `income` | Filter by type (`income` or `expense`) |
| `category` | `salary` | Filter by category |
| `startDate` | `2024-01-01` | Records on or after this date |
| `endDate` | `2024-12-31` | Records on or before this date |
| `search` | `rent` | Full-text search in notes and category |
| `page` | `1` | Page number (default 1) |
| `limit` | `20` | Page size (default 20, max 100) |

```json
// Response 200
{
  "success": true,
  "data": [ { "id": "...", "amount": 2500, "type": "income", "category": "salary", ... } ],
  "pagination": { "total": 60, "page": 1, "limit": 20, "totalPages": 3 }
}
```

#### `GET /api/records/:id` *(all roles)*

#### `POST /api/records` *(admin, analyst)*
```json
{
  "amount": 2500.00,
  "type": "income",
  "category": "salary",
  "date": "2024-03-15",
  "notes": "March salary payment"
}
```

Valid types: `income`, `expense`  
Valid categories: `salary`, `freelance`, `investment`, `rent`, `utilities`, `groceries`, `transport`, `healthcare`, `entertainment`, `education`, `insurance`, `tax`, `other`

#### `PATCH /api/records/:id` *(admin, analyst)*
Partial update — only include fields to change.

#### `DELETE /api/records/:id` *(admin only)*
Soft-deletes the record (sets `deletedAt`). Deleted records are excluded from all queries.

---

### Dashboard Analytics 🔒

All dashboard endpoints require authentication. Insights require analyst or admin role.

#### `GET /api/dashboard/summary` *(all roles)*
```json
{
  "totalIncome": 18500.00,
  "totalExpenses": 11200.00,
  "netBalance": 7300.00,
  "totalRecords": 60,
  "incomeCount": 18,
  "expenseCount": 42
}
```

#### `GET /api/dashboard/categories` *(all roles)*
```json
[
  { "category": "salary", "income": 15000, "expense": 0, "net": 15000, "count": 6 },
  { "category": "rent",   "income": 0,     "expense": 6800, "net": -6800, "count": 6 }
]
```

#### `GET /api/dashboard/trends/monthly?months=12` *(all roles)*
```json
[
  { "month": "2024-01", "income": 4200, "expense": 2100, "net": 2100, "count": 10 },
  ...
]
```

#### `GET /api/dashboard/trends/weekly?weeks=8` *(all roles)*
Same structure, keyed by ISO week (`2024-W12`).

#### `GET /api/dashboard/recent?limit=10` *(all roles)*
Returns the most recently created records.

#### `GET /api/dashboard/insights` *(admin, analyst only)*
```json
{
  "savingsRate": "39.46%",
  "topExpenseCategory": "rent",
  "topIncomeCategory": "salary",
  "monthOverMonthChange": "-5.20%",
  "averageTransactionAmount": "312.50"
}
```

---

## Error Handling

| Status | Meaning |
|---|---|
| 200 | OK |
| 201 | Created |
| 400 | Bad request (e.g., self-delete) |
| 401 | Missing or invalid token |
| 403 | Authenticated but insufficient role |
| 404 | Resource not found |
| 409 | Conflict (duplicate email) |
| 422 | Validation failed (includes `details` array) |
| 429 | Rate limit exceeded |
| 500 | Internal server error |

```json
// Validation error example
{
  "success": false,
  "error": {
    "message": "Validation failed",
    "details": ["amount must be a positive number", "type must be one of: income, expense"]
  }
}
```

---

## Security

- **JWT (HS256)** — signed with `crypto.createHmac`, 8-hour expiry
- **PBKDF2** password hashing — 100,000 iterations, SHA-512, 32-byte random salt
- **Timing-safe comparisons** — `crypto.timingSafeEqual` for both JWT and password checks
- **Rate limiting** — 200 requests/minute per IP (sliding window)
- **Security headers** — `X-Content-Type-Options`, `X-Frame-Options` on every response
- **Role gates** on every protected endpoint via centralized `PERMISSIONS` map

---

## Tradeoffs & Future Work

| Area | Current | Production upgrade |
|---|---|---|
| Storage | In-memory Map | SQLite / PostgreSQL (just swap `database.js`) |
| Sessions | Stateless JWT | Add token revocation list (Redis) |
| Admin bootstrap | Open registration | Seed-only admin creation |
| Audit log | In-memory array | Persist to dedicated audit table |
| Rate limit | Per-IP in-memory | Redis-backed distributed limiter |
| Tests | Integration only | Add unit tests for service/model layer |
