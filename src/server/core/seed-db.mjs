import { CORE_SEED, DEMO_ID_MAP } from "../../../fixtures/core/seed.ts";
const toEpoch = (instant) => Date.parse(instant);
/** Insert-only seed. Reopening the database never rewinds orders or payments. */
export function seedCoreDatabase(tx) {
    const serviceClockMs = toEpoch(CORE_SEED.serviceClock);
    const campusId = DEMO_ID_MAP.CAMPUS_001;
    const branchId = DEMO_ID_MAP.BRANCH_01;
    tx.run("INSERT INTO campuses(id, name, city, timezone, is_active) VALUES (?, ?, ?, ?, 1) ON CONFLICT(id) DO NOTHING", campusId, "North Campus", "Bengaluru", "Asia/Kolkata");
    tx.run("INSERT INTO restaurants(id, name, location_label, is_active) VALUES (?, ?, ?, 1) ON CONFLICT(id) DO NOTHING", branchId, "Campus Kitchen", "North Campus kitchen");
    tx.run("INSERT INTO restaurant_campuses(id, branch_id, campus_id, status, lead_time_minutes) VALUES (?, ?, ?, 'ACTIVE', 20) ON CONFLICT(id) DO NOTHING", DEMO_ID_MAP.PARTNERSHIP_01, branchId, campusId);
    tx.run("INSERT INTO pickup_points(id, campus_id, label, instructions, is_active) VALUES (?, ?, ?, ?, 1) ON CONFLICT(id) DO NOTHING", DEMO_ID_MAP.GATE_01, campusId, "Hostel Main Gate", "Meet at the marked campus pickup point.");
    for (const actor of CORE_SEED.actors) {
        const displayName = actor.alias.replaceAll("_", " ");
        tx.run("INSERT INTO profiles(id, display_name, budget_paise, preference_version, is_active, created_at_ms) VALUES (?, ?, ?, 1, 1, ?) ON CONFLICT(id) DO NOTHING", actor.userId, displayName, actor.budgetPaise ?? null, serviceClockMs);
        if (actor.role === "STUDENT") {
            tx.run("INSERT INTO campus_memberships(profile_id, campus_id, status, verified_at_ms) VALUES (?, ?, 'VERIFIED', ?) ON CONFLICT(profile_id, campus_id) DO NOTHING", actor.userId, campusId, serviceClockMs);
        }
        tx.run("INSERT INTO role_assignments(id, profile_id, role, campus_id, branch_id, is_active) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING", `role-${actor.alias.toLowerCase()}`, actor.userId, actor.role, actor.campusId, actor.branchId ?? null);
        tx.run("INSERT INTO demo_principals(alias, profile_id, role, campus_id, branch_id, is_active) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT(alias) DO NOTHING", actor.alias, actor.userId, actor.role, actor.campusId, actor.branchId ?? null);
    }
    const menuMeals = [
        {
            id: DEMO_ID_MAP.MEAL_001,
            name: "Paneer Rice Bowl",
            description: "Paneer tikka masala with basmati rice.",
            portion: "1 regular bowl",
            image: "/meals/paneer.webp",
            regularPaise: 18200,
            dietary: "VEG",
        },
        {
            id: DEMO_ID_MAP.MEAL_002,
            name: "Veg Kathi Rolls",
            description: "Two grilled vegetable rolls with mint chutney.",
            portion: "2 rolls",
            image: "/meals/rolls.webp",
            regularPaise: 13900,
            dietary: "VEG",
        },
        {
            id: DEMO_ID_MAP.MEAL_003,
            name: "Veg Dum Biryani",
            description: "Vegetable dum biryani with saffron rice.",
            portion: "1 handi",
            image: "/meals/biryani.webp",
            regularPaise: 15900,
            dietary: "VEG",
        },
    ];
    for (const meal of menuMeals) {
        tx.run("INSERT INTO meals(id, branch_id, name, description, portion, dietary, image, regular_total_paise, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT(id) DO NOTHING", meal.id, branchId, meal.name, meal.description, meal.portion, meal.dietary, meal.image, meal.regularPaise);
    }
    tx.run(`INSERT INTO drops(
      id, branch_id, campus_id, point_id, restaurant_name, point_label,
      minimum_orders, capacity, cutoff_at_ms, pickup_start_at_ms, pickup_end_at_ms,
      status, version, terms_version, created_at_ms, updated_at_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', 9, 'T1', ?, ?)
    ON CONFLICT(id) DO NOTHING`, CORE_SEED.drop.id, branchId, campusId, DEMO_ID_MAP.GATE_01, CORE_SEED.drop.restaurantName, CORE_SEED.drop.pickupLabel, CORE_SEED.drop.minimum, CORE_SEED.drop.capacity, toEpoch(CORE_SEED.drop.cutoffAt), toEpoch(CORE_SEED.drop.pickupStartAt), toEpoch(CORE_SEED.drop.pickupEndAt), serviceClockMs, serviceClockMs);
    for (const item of CORE_SEED.drop.items) {
        tx.run(`INSERT INTO drop_items(
        id, drop_id, meal_id, branch_id, name, portion, dietary, image, regular_total_paise,
        customer_paise, settlement_paise, tax_paise, support_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`, item.id, CORE_SEED.drop.id, item.mealId, branchId, item.name, item.portion, item.dietary, item.image, item.regularTotalPaise, item.dropTotalPaise, item.settlementPaise, item.taxPaise, item.supportPaise);
    }
    for (let index = 0; index < CORE_SEED.orders.length; index += 1) {
        const order = CORE_SEED.orders[index];
        const quote = CORE_SEED.quotes[index];
        const payment = CORE_SEED.paymentAttempts[index];
        if (!order || !quote || !payment)
            throw new Error("Incomplete deterministic core seed");
        tx.run(`INSERT INTO price_quotes(
        id, profile_id, kind, meal_id, drop_id, item_id, food_paise, delivery_paise,
        fees_paise, tax_paise, discount_paise, total_paise, portion_snapshot,
        terms_version, comparable, expires_at_ms, created_at_ms
      ) VALUES (?, ?, 'DROP', ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, 'T1', 0, ?, ?)
      ON CONFLICT(id) DO NOTHING`, quote.id, quote.userId, DEMO_ID_MAP.MEAL_001, quote.dropId, quote.itemId, quote.totalPaise, quote.totalPaise, "1 regular bowl", toEpoch(quote.expiresAt), serviceClockMs);
        tx.run(`INSERT INTO orders(
        id, profile_id, drop_id, item_id, quote_id, amount_paise, status, payment_status,
        version, reserved_at_ms, created_at_ms, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, 'RESERVED', 'AUTHORISED', 1, ?, ?, ?)
      ON CONFLICT(id) DO NOTHING`, order.id, order.userId, CORE_SEED.drop.id, order.itemId, order.quoteId, order.amountPaise, serviceClockMs, serviceClockMs, serviceClockMs);
        tx.run(`INSERT INTO payment_attempts(
        id, order_id, attempt_number, amount_paise, status, provider, authorised_at_ms
      ) VALUES (?, ?, 1, ?, 'AUTHORISED', 'LOCAL_SIMULATOR', ?) ON CONFLICT(id) DO NOTHING`, payment.id, order.id, payment.amountPaise, serviceClockMs);
        tx.run(`INSERT INTO payment_events(id, payment_attempt_id, event_type, amount_paise, event_ref, occurred_at_ms)
       VALUES (?, ?, 'AUTHORISED', ?, ?, ?) ON CONFLICT(id) DO NOTHING`, `${payment.id}-AUTH`, payment.id, payment.amountPaise, `${payment.id}:AUTHORISED`, serviceClockMs);
        tx.run(`INSERT INTO drop_events(id, drop_id, actor_profile_id, event_type, version, reason, occurred_at_ms)
       VALUES (?, ?, ?, 'RESERVATION_HELD', ?, NULL, ?) ON CONFLICT(id) DO NOTHING`, `seed-event-${String(index + 1).padStart(2, "0")}`, CORE_SEED.drop.id, order.userId, index + 1, serviceClockMs);
        tx.run(`INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
       VALUES (?, ?, ?, NULL, 'RESERVED', 'Seeded synthetic hold', ?) ON CONFLICT(id) DO NOTHING`, `seed-order-event-${String(index + 1).padStart(2, "0")}`, order.id, order.userId, serviceClockMs);
    }
    tx.run("INSERT INTO demo_state(id, service_clock_ms, updated_at_ms, version) VALUES (1, ?, ?, 1) ON CONFLICT(id) DO NOTHING", serviceClockMs, serviceClockMs);
}
