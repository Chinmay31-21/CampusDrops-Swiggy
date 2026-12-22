-- Member 03 (Admin & Operations) — coordinated 002 migration.
-- Depends on 001_core.sql (campuses, profiles, restaurants, restaurant_campuses,
-- pickup_points, meals, drops, orders). Uses STRICT tables, explicit FKs with
-- ON DELETE RESTRICT, nonnegative integer paise, and version >= 1.

CREATE TABLE ops_proposals (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  campus_id TEXT NOT NULL,
  point_id TEXT NOT NULL,
  submitted_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  minimum_orders INTEGER NOT NULL CHECK (minimum_orders > 0),
  capacity INTEGER NOT NULL CHECK (capacity >= minimum_orders),
  estimated_trip_cost_paise INTEGER CHECK (estimated_trip_cost_paise IS NULL OR estimated_trip_cost_paise >= 0),
  cutoff_at_ms INTEGER NOT NULL,
  pickup_start_at_ms INTEGER NOT NULL,
  pickup_end_at_ms INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'DECLINED')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  published_drop_id TEXT UNIQUE REFERENCES drops(id) ON DELETE RESTRICT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (branch_id, campus_id) REFERENCES restaurant_campuses(branch_id, campus_id) ON DELETE RESTRICT,
  FOREIGN KEY (point_id, campus_id) REFERENCES pickup_points(id, campus_id) ON DELETE RESTRICT,
  CHECK (cutoff_at_ms < pickup_start_at_ms AND pickup_start_at_ms < pickup_end_at_ms),
  CHECK (status = 'APPROVED' OR published_drop_id IS NULL)
) STRICT;
CREATE INDEX ops_proposals_campus_status_idx ON ops_proposals(campus_id, status, updated_at_ms);
CREATE INDEX ops_proposals_branch_status_idx ON ops_proposals(branch_id, status, updated_at_ms);

CREATE TABLE ops_proposal_items (
  proposal_id TEXT NOT NULL REFERENCES ops_proposals(id) ON DELETE RESTRICT,
  revision INTEGER NOT NULL CHECK (revision > 0),
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE RESTRICT,
  portion TEXT NOT NULL,
  customer_paise INTEGER NOT NULL CHECK (customer_paise > 0),
  settlement_paise INTEGER NOT NULL CHECK (settlement_paise >= 0),
  tax_paise INTEGER NOT NULL DEFAULT 500 CHECK (tax_paise >= 0),
  support_paise INTEGER NOT NULL DEFAULT 400 CHECK (support_paise >= 0),
  PRIMARY KEY (proposal_id, revision, meal_id)
) STRICT;

CREATE TABLE ops_decisions (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES ops_proposals(id) ON DELETE RESTRICT,
  revision INTEGER NOT NULL CHECK (revision > 0),
  actor_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'CHANGES_REQUESTED', 'DECLINED')),
  reason TEXT NOT NULL,
  terms_snapshot_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  UNIQUE (proposal_id, revision)
) STRICT;

CREATE TABLE ops_tickets (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
  creator_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  creator_role TEXT NOT NULL CHECK (creator_role IN ('STUDENT', 'RESTAURANT')),
  order_id TEXT REFERENCES orders(id) ON DELETE RESTRICT,
  drop_id TEXT REFERENCES drops(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('HOLD_QUERY', 'DELAY', 'PICKUP_ISSUE', 'QUALITY', 'CANCELLATION', 'SUPPORT', 'OTHER')),
  subject TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  resolved_at_ms INTEGER,
  CHECK (
    (order_id IS NOT NULL AND drop_id IS NULL) OR
    (order_id IS NULL AND drop_id IS NOT NULL)
  ),
  CHECK (status <> 'RESOLVED' OR resolved_at_ms IS NOT NULL)
) STRICT;
CREATE INDEX ops_tickets_campus_status_idx ON ops_tickets(campus_id, status, created_at_ms);
CREATE INDEX ops_tickets_creator_idx ON ops_tickets(creator_id, status, created_at_ms);

CREATE TABLE ops_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES ops_tickets(id) ON DELETE RESTRICT,
  author_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  author_role TEXT NOT NULL CHECK (author_role IN ('STUDENT', 'RESTAURANT', 'ADMIN')),
  body TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX ops_messages_ticket_idx ON ops_messages(ticket_id, created_at_ms, id);

CREATE TABLE ops_events (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('PROPOSAL', 'TICKET', 'DROP')),
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_id TEXT REFERENCES profiles(id) ON DELETE RESTRICT,
  safe_summary TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX ops_events_campus_idx ON ops_events(campus_id, created_at_ms, id);
