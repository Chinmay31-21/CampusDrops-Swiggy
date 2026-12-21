-- Core schema for the local synthetic MVP. M3's 002 migration may reference
-- these names, especially restaurants(id), drops(id), profiles(id), and events.

CREATE TABLE campuses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  timezone TEXT NOT NULL CHECK (timezone = 'Asia/Kolkata'),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
) STRICT;

CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  budget_paise INTEGER CHECK (budget_paise IS NULL OR budget_paise > 0),
  preference_version INTEGER NOT NULL DEFAULT 1 CHECK (preference_version > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE campus_memberships (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'VERIFIED', 'SUSPENDED', 'EXPIRED')),
  verified_at_ms INTEGER,
  expires_at_ms INTEGER,
  PRIMARY KEY (profile_id, campus_id),
  CHECK (status <> 'VERIFIED' OR verified_at_ms IS NOT NULL)
) STRICT;
CREATE INDEX campus_memberships_scope_idx ON campus_memberships(campus_id, status, profile_id);

CREATE TABLE restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  location_label TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
) STRICT;

CREATE TABLE restaurant_campuses (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED')),
  lead_time_minutes INTEGER NOT NULL CHECK (lead_time_minutes > 0),
  UNIQUE (branch_id, campus_id)
) STRICT;

CREATE TABLE pickup_points (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
  label TEXT NOT NULL,
  instructions TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  UNIQUE (id, campus_id),
  UNIQUE (campus_id, label)
) STRICT;

CREATE TABLE role_assignments (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('STUDENT', 'RESTAURANT', 'ADMIN')),
  campus_id TEXT REFERENCES campuses(id) ON DELETE RESTRICT,
  branch_id TEXT REFERENCES restaurants(id) ON DELETE RESTRICT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  expires_at_ms INTEGER,
  CHECK (
    (role = 'STUDENT' AND campus_id IS NOT NULL AND branch_id IS NULL) OR
    (role = 'RESTAURANT' AND campus_id IS NOT NULL AND branch_id IS NOT NULL) OR
    (role = 'ADMIN' AND campus_id IS NOT NULL AND branch_id IS NULL)
  ),
  UNIQUE (profile_id, role, campus_id, branch_id)
) STRICT;
CREATE INDEX role_assignments_scope_idx ON role_assignments(role, campus_id, branch_id, is_active);
CREATE UNIQUE INDEX role_assignments_one_scope_idx
  ON role_assignments(profile_id, role, campus_id, coalesce(branch_id, ''));

CREATE TABLE demo_principals (
  alias TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('STUDENT', 'RESTAURANT', 'ADMIN')),
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
  branch_id TEXT REFERENCES restaurants(id) ON DELETE RESTRICT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  CHECK ((role = 'RESTAURANT' AND branch_id IS NOT NULL) OR (role <> 'RESTAURANT' AND branch_id IS NULL))
) STRICT;

CREATE TABLE user_sessions (
  token_hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('STUDENT', 'RESTAURANT', 'ADMIN')),
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
  branch_id TEXT REFERENCES restaurants(id) ON DELETE RESTRICT,
  created_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > created_at_ms),
  revoked_at_ms INTEGER,
  CHECK ((role = 'RESTAURANT' AND branch_id IS NOT NULL) OR (role <> 'RESTAURANT' AND branch_id IS NULL))
) STRICT;
CREATE INDEX user_sessions_profile_idx ON user_sessions(profile_id, expires_at_ms) WHERE revoked_at_ms IS NULL;

CREATE TABLE meals (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  portion TEXT NOT NULL,
  dietary TEXT NOT NULL CHECK (dietary IN ('VEG', 'NON_VEG', 'VEGAN', 'EGG', 'UNKNOWN')),
  image TEXT NOT NULL,
  regular_total_paise INTEGER NOT NULL CHECK (regular_total_paise > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  UNIQUE (id, branch_id)
) STRICT;

CREATE TABLE demo_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  service_clock_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
) STRICT;

CREATE TABLE drops (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL,
  campus_id TEXT NOT NULL,
  point_id TEXT NOT NULL,
  restaurant_name TEXT NOT NULL,
  point_label TEXT NOT NULL,
  source_proposal_id TEXT UNIQUE,
  source_revision INTEGER,
  minimum_orders INTEGER NOT NULL CHECK (minimum_orders > 0),
  capacity INTEGER NOT NULL CHECK (capacity >= minimum_orders),
  cutoff_at_ms INTEGER NOT NULL,
  pickup_start_at_ms INTEGER NOT NULL,
  pickup_end_at_ms INTEGER NOT NULL,
  revised_eta_ms INTEGER,
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'CONFIRMED', 'LOCKED', 'PREPARING', 'READY', 'HANDED_OVER', 'COMPLETE', 'EXPIRED', 'CANCELLED', 'CLOSED_WITH_UNCLAIMED')),
  version INTEGER NOT NULL CHECK (version > 0),
  terms_version TEXT NOT NULL,
  confirmed_at_ms INTEGER,
  locked_at_ms INTEGER,
  final_count INTEGER CHECK (final_count IS NULL OR final_count >= 0),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (branch_id, campus_id) REFERENCES restaurant_campuses(branch_id, campus_id) ON DELETE RESTRICT,
  FOREIGN KEY (point_id, campus_id) REFERENCES pickup_points(id, campus_id) ON DELETE RESTRICT,
  UNIQUE (id, branch_id),
  CHECK (cutoff_at_ms < pickup_start_at_ms AND pickup_start_at_ms < pickup_end_at_ms),
  CHECK ((status IN ('LOCKED', 'PREPARING', 'READY', 'HANDED_OVER', 'COMPLETE', 'CLOSED_WITH_UNCLAIMED') AND final_count IS NOT NULL AND locked_at_ms IS NOT NULL) OR status NOT IN ('LOCKED', 'PREPARING', 'READY', 'HANDED_OVER', 'COMPLETE', 'CLOSED_WITH_UNCLAIMED'))
) STRICT;
CREATE INDEX drops_discovery_idx ON drops(campus_id, status, cutoff_at_ms);
CREATE INDEX drops_branch_idx ON drops(branch_id, status, cutoff_at_ms);

CREATE TABLE drop_items (
  id TEXT PRIMARY KEY,
  drop_id TEXT NOT NULL REFERENCES drops(id) ON DELETE RESTRICT,
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE RESTRICT,
  branch_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  portion TEXT NOT NULL,
  dietary TEXT NOT NULL CHECK (dietary IN ('VEG', 'NON_VEG', 'VEGAN', 'EGG', 'UNKNOWN')),
  image TEXT NOT NULL,
  regular_total_paise INTEGER CHECK (regular_total_paise IS NULL OR regular_total_paise > 0),
  customer_paise INTEGER NOT NULL CHECK (customer_paise > 0),
  settlement_paise INTEGER NOT NULL CHECK (settlement_paise >= 0),
  tax_paise INTEGER NOT NULL CHECK (tax_paise >= 0),
  support_paise INTEGER NOT NULL CHECK (support_paise >= 0),
  UNIQUE (drop_id, id),
  UNIQUE (drop_id, meal_id),
  FOREIGN KEY (drop_id, branch_id) REFERENCES drops(id, branch_id) ON DELETE RESTRICT,
  FOREIGN KEY (meal_id, branch_id) REFERENCES meals(id, branch_id) ON DELETE RESTRICT
) STRICT;

CREATE TABLE price_quotes (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('REGULAR', 'DROP')),
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE RESTRICT,
  drop_id TEXT REFERENCES drops(id) ON DELETE RESTRICT,
  item_id TEXT,
  regular_quote_id TEXT REFERENCES price_quotes(id) ON DELETE RESTRICT,
  rescue_offer_id TEXT,
  food_paise INTEGER NOT NULL CHECK (food_paise >= 0),
  delivery_paise INTEGER NOT NULL CHECK (delivery_paise >= 0),
  fees_paise INTEGER NOT NULL CHECK (fees_paise >= 0),
  tax_paise INTEGER NOT NULL CHECK (tax_paise >= 0),
  discount_paise INTEGER NOT NULL CHECK (discount_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  portion_snapshot TEXT NOT NULL,
  terms_version TEXT NOT NULL,
  comparable INTEGER NOT NULL CHECK (comparable IN (0, 1)),
  expires_at_ms INTEGER NOT NULL,
  created_at_ms INTEGER NOT NULL,
  CHECK ((kind = 'REGULAR' AND drop_id IS NULL AND item_id IS NULL) OR (kind = 'DROP' AND drop_id IS NOT NULL AND item_id IS NOT NULL)),
  FOREIGN KEY (drop_id, item_id) REFERENCES drop_items(drop_id, id) ON DELETE RESTRICT,
  UNIQUE (id, profile_id)
) STRICT;
CREATE INDEX price_quotes_owner_idx ON price_quotes(profile_id, created_at_ms);

CREATE TABLE rescue_offers (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  regular_quote_id TEXT NOT NULL REFERENCES price_quotes(id) ON DELETE RESTRICT,
  drop_quote_id TEXT NOT NULL UNIQUE REFERENCES price_quotes(id) ON DELETE RESTRICT,
  comparable INTEGER NOT NULL CHECK (comparable IN (0, 1)),
  saving_paise INTEGER CHECK (saving_paise IS NULL OR saving_paise >= 0),
  status TEXT NOT NULL CHECK (status IN ('SHOWN', 'ACCEPTED', 'DECLINED')),
  created_at_ms INTEGER NOT NULL,
  responded_at_ms INTEGER,
  FOREIGN KEY (regular_quote_id, profile_id) REFERENCES price_quotes(id, profile_id) ON DELETE RESTRICT,
  FOREIGN KEY (drop_quote_id, profile_id) REFERENCES price_quotes(id, profile_id) ON DELETE RESTRICT
) STRICT;

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  drop_id TEXT NOT NULL REFERENCES drops(id) ON DELETE RESTRICT,
  item_id TEXT NOT NULL,
  quote_id TEXT NOT NULL UNIQUE REFERENCES price_quotes(id) ON DELETE RESTRICT,
  rescue_offer_id TEXT UNIQUE REFERENCES rescue_offers(id) ON DELETE RESTRICT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL CHECK (status IN ('RESERVED', 'CONFIRMED', 'PREPARING', 'IN_TRANSIT', 'READY', 'COLLECTED', 'CANCELLED', 'EXPIRED', 'UNCLAIMED')),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('INITIATED', 'AUTHORISED', 'CAPTURED', 'RELEASED', 'FAILED', 'REFUND_PENDING', 'REFUNDED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  reserved_at_ms INTEGER NOT NULL,
  confirmed_at_ms INTEGER,
  cancelled_at_ms INTEGER,
  collected_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  UNIQUE (profile_id, drop_id),
  UNIQUE (drop_id, id),
  FOREIGN KEY (drop_id, item_id) REFERENCES drop_items(drop_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (quote_id, profile_id) REFERENCES price_quotes(id, profile_id) ON DELETE RESTRICT
) STRICT;
CREATE INDEX orders_drop_state_idx ON orders(drop_id, status);
CREATE INDEX orders_profile_date_idx ON orders(profile_id, reserved_at_ms DESC);

CREATE TABLE payment_attempts (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL CHECK (status IN ('INITIATED', 'AUTHORISED', 'CAPTURED', 'RELEASED', 'FAILED', 'REFUND_PENDING', 'REFUNDED')),
  provider TEXT NOT NULL CHECK (provider = 'LOCAL_SIMULATOR'),
  authorised_at_ms INTEGER,
  captured_at_ms INTEGER,
  released_at_ms INTEGER,
  refunded_at_ms INTEGER,
  UNIQUE (order_id, attempt_number)
) STRICT;
CREATE UNIQUE INDEX payment_one_lifetime_capture_idx ON payment_attempts(order_id) WHERE captured_at_ms IS NOT NULL;

CREATE TABLE payment_events (
  id TEXT PRIMARY KEY,
  payment_attempt_id TEXT NOT NULL REFERENCES payment_attempts(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('AUTHORISED', 'CAPTURED', 'RELEASED', 'REFUNDED', 'FAILED')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  event_ref TEXT NOT NULL UNIQUE,
  occurred_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX payment_events_attempt_idx ON payment_events(payment_attempt_id, occurred_at_ms);

CREATE TABLE delivery_trips (
  id TEXT PRIMARY KEY,
  drop_id TEXT NOT NULL REFERENCES drops(id) ON DELETE RESTRICT,
  trip_number INTEGER NOT NULL CHECK (trip_number > 0),
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  status TEXT NOT NULL CHECK (status IN ('PLANNED', 'LOADED', 'DEPARTED', 'ARRIVED', 'CLOSED')),
  estimated_cost_paise INTEGER CHECK (estimated_cost_paise IS NULL OR estimated_cost_paise >= 0),
  actual_cost_paise INTEGER CHECK (actual_cost_paise IS NULL OR actual_cost_paise >= 0),
  departed_at_ms INTEGER,
  arrived_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  UNIQUE (drop_id, trip_number),
  UNIQUE (drop_id, id)
) STRICT;

CREATE TABLE trip_orders (
  drop_id TEXT NOT NULL,
  trip_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  assigned_at_ms INTEGER NOT NULL,
  unassigned_at_ms INTEGER,
  PRIMARY KEY (trip_id, order_id),
  FOREIGN KEY (drop_id, trip_id) REFERENCES delivery_trips(drop_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (drop_id, order_id) REFERENCES orders(drop_id, id) ON DELETE RESTRICT
) STRICT;
CREATE UNIQUE INDEX trip_orders_one_active_assignment_idx ON trip_orders(order_id) WHERE unassigned_at_ms IS NULL;

CREATE TABLE pickup_claims (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at_ms INTEGER NOT NULL,
  redeemed_at_ms INTEGER,
  redeemed_by_profile_id TEXT REFERENCES profiles(id) ON DELETE RESTRICT,
  revoked_at_ms INTEGER
) STRICT;
CREATE UNIQUE INDEX pickup_claims_one_active_idx ON pickup_claims(order_id) WHERE revoked_at_ms IS NULL AND redeemed_at_ms IS NULL;
CREATE UNIQUE INDEX pickup_claims_one_redemption_idx ON pickup_claims(order_id) WHERE redeemed_at_ms IS NOT NULL;

CREATE TABLE idempotency_keys (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  operation TEXT NOT NULL,
  request_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_json TEXT NOT NULL,
  status_code INTEGER NOT NULL CHECK (status_code BETWEEN 200 AND 499),
  resource_id TEXT,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY (profile_id, operation, request_key)
) STRICT;

CREATE TABLE drop_events (
  id TEXT PRIMARY KEY,
  drop_id TEXT NOT NULL REFERENCES drops(id) ON DELETE RESTRICT,
  actor_profile_id TEXT REFERENCES profiles(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  reason TEXT,
  occurred_at_ms INTEGER NOT NULL,
  UNIQUE (drop_id, version, event_type)
) STRICT;
CREATE INDEX drop_events_scope_idx ON drop_events(drop_id, occurred_at_ms);

CREATE TABLE order_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  actor_profile_id TEXT REFERENCES profiles(id) ON DELETE RESTRICT,
  previous_state TEXT,
  new_state TEXT NOT NULL,
  reason TEXT,
  occurred_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX order_events_order_idx ON order_events(order_id, occurred_at_ms);

-- The source proposal ID is intentionally unique but has no FK here. M3's
-- 002 proposal table references drops(id), allowing both rows to be written in
-- one shared SQLite transaction without a circular migration dependency.
