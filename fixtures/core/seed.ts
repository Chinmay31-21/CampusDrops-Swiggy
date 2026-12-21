import type { DropState, Role } from "@/contracts/v1";

/** UUIDv5 IDs generated from namespace https://campusdrops.local/tri-momo/v1 and each alias. */
export const DEMO_ID_MAP = {
  CAMPUS_001: "931725de-51cf-5da1-b1c2-fdb7b4d05dbf",
  BRANCH_01: "fec1a833-fe17-5f39-a795-515b10e8f461",
  PARTNERSHIP_01: "3fef942c-0ad3-594d-91a2-48ab125381df",
  GATE_01: "962507f1-ba0d-5491-968a-7b66926a2e5b",
  DROP_001: "46e26b7f-58e6-5fcf-a1e0-1049a9b5c639",
  MEAL_001: "22f01637-f6c3-5f90-b3fe-8d835e034666",
  MEAL_002: "99693769-6542-57ad-a783-4d83f621eb3f",
  MEAL_003: "9f27dc7f-f901-5cea-9c02-2f04628e65d2",
  ITEM_001: "1728026d-eb1f-5bf3-a19d-1534e0ce05dc",
  ITEM_002: "fef5343b-2c54-5c81-9c6e-5869286f11f0",
  ITEM_003: "8fdca6c5-56a9-5498-a828-b0809c391dad",
  STUDENT_01: "265ab34f-cbc7-5804-9dc8-eed01cff6d81",
  STUDENT_02: "f5ed042f-291b-52bd-a4d2-a9108a7dcdeb",
  STUDENT_03: "436d2cc3-7664-5f13-a942-d756c60032b2",
  STUDENT_04: "757a0c3c-6e4c-5c19-833a-4f652221d951",
  STUDENT_05: "e13879ec-8669-5d91-a60f-6f52ae14a46b",
  STUDENT_06: "fe709316-e3e8-5e83-a1b4-1d56c898838a",
  STUDENT_07: "d2063edb-4017-50fe-a4df-96b2feac5b6e",
  STUDENT_08: "8682a00f-a4a6-50b0-8033-032be342feb2",
  STUDENT_09: "20a166dd-4393-555a-8dae-e09aa56e59cb",
  STUDENT_10: "3ace0b1b-4dc5-57b4-bcc3-ceedb1570905",
  RESTAURANT_01: "bf6f0283-44e7-518c-bebf-334fe4d0d3ec",
  ADMIN_01: "6dce187f-0746-5a3c-884b-9cbaed2aef58",
  ORDER_01: "dedceb95-33fd-55c2-8621-fc6f0b734fc1",
  ORDER_02: "304c906e-aeae-5ff3-a90b-ba9f43849d4c",
  ORDER_03: "a9eeafaf-5a8c-552d-84bf-ab50796532e0",
  ORDER_04: "a9b04a2a-56a5-58d5-8b4a-f6510bcef91a",
  ORDER_05: "e97d2397-77fd-5945-8491-85baac25e02d",
  ORDER_06: "a45f3031-be5f-5f6f-b49d-187a63bb3cd7",
  ORDER_07: "f4326c9e-ccd4-56b6-9941-2138ea7e9e10",
  ORDER_08: "feadcf78-0853-5aea-9c9b-9d2e533915e8",
  ORDER_09: "f3b3f762-7b3e-551a-97b5-df68cdb41f78",
  ORDER_10: "2048f8bb-37c6-5c40-85df-b95e040d582c",
  QUOTE_01: "1643beeb-c73e-513d-8891-055ddb5f5487",
  QUOTE_02: "94ec2cf3-d683-5beb-9e4c-0b9248ff1bf8",
  QUOTE_03: "d7038d38-93d5-5b7f-9011-f61a480bdfec",
  QUOTE_04: "68dd6983-0814-574c-a665-ffcd7b462708",
  QUOTE_05: "b62ab7a5-4919-5871-a46e-ccd8debd8d4e",
  QUOTE_06: "512a7d71-0f0c-55d3-a05a-d8088778707b",
  QUOTE_07: "ff72e1f5-abfa-5a0e-9092-ed61c50d6014",
  QUOTE_08: "83b3b786-54a4-5480-ac62-31630059dc0e",
  QUOTE_09: "bc130efc-97db-5ddb-9cdb-b80d2204f4eb",
  QUOTE_10: "d1d384d2-98c4-56e6-86d7-ab0f33398d2c",
  TRIP_01: "e6fa6df0-bb67-511b-976f-973f61dddfc8",
  PAYMENT_01: "7af23812-3334-5e49-89d3-8ef288eae892",
  PAYMENT_02: "72af382e-fe7b-586f-bf8f-cc5d7cda4c84",
  PAYMENT_03: "f18a08e9-493a-5369-a3da-eebb18c8d28d",
  PAYMENT_04: "fa4b342d-523e-5b7d-ab41-75bc9695c20a",
  PAYMENT_05: "9c68a325-edd4-52e8-b4fd-6aa7ed60d707",
  PAYMENT_06: "f6ef5fe6-a89f-599b-9b78-e49e59958c5b",
  PAYMENT_07: "ed8b7c53-159d-54ad-b3e6-3a4318b2c12b",
  PAYMENT_08: "cbc378ce-fd6b-59b8-b133-d86c9a7aae67",
  PAYMENT_09: "3acf9866-fb46-58cc-a7c1-7e17f49aa71c",
  PAYMENT_10: "80357720-e68a-5326-bec1-116f9931efd5",
} as const;

export type DemoIdAlias = keyof typeof DEMO_ID_MAP;
export const demoId = <T extends DemoIdAlias>(alias: T): (typeof DEMO_ID_MAP)[T] => DEMO_ID_MAP[alias];

export const DEMO_SERVICE_CLOCK = "2026-12-21T18:45:00+05:30" as const;
export const DEMO_CUTOFF = "2026-12-21T19:30:00+05:30" as const;
export const DEMO_PICKUP_START = "2026-12-21T20:00:00+05:30" as const;
export const DEMO_PICKUP_END = "2026-12-21T20:15:00+05:30" as const;

export interface SeedActor {
  alias: string;
  userId: string;
  role: Role;
  campusId: string;
  branchId?: string;
  verified: boolean;
  budgetPaise?: number;
}

export interface SeedOrder {
  id: string;
  userId: string;
  quoteId: string;
  paymentAttemptId: string;
  itemId: string;
  amountPaise: 10900;
  orderStatus: "RESERVED";
  paymentStatus: "AUTHORISED";
  reservedAt: typeof DEMO_SERVICE_CLOCK;
}

export interface SeedQuote {
  id: string;
  userId: string;
  dropId: string;
  itemId: string;
  totalPaise: 10900;
  termsVersion: "T1";
  expiresAt: typeof DEMO_CUTOFF;
}

export interface SeedPaymentAttempt {
  id: string;
  orderId: string;
  amountPaise: 10900;
  status: "AUTHORISED";
  authorisedAt: typeof DEMO_SERVICE_CLOCK;
  capturedAt: null;
}

export interface SeedDrop {
  id: string;
  branchId: string;
  campusId: string;
  pointId: string;
  restaurantName: string;
  pickupLabel: string;
  minimum: 10;
  capacity: 10;
  cutoffAt: typeof DEMO_CUTOFF;
  pickupStartAt: typeof DEMO_PICKUP_START;
  pickupEndAt: typeof DEMO_PICKUP_END;
  status: DropState;
  version: 9;
  termsVersion: "T1";
  finalCount: null;
  items: {
    id: string;
    mealId: string;
    name: string;
    portion: string;
    dietary: "VEG";
    image: string;
    regularTotalPaise: number | null;
    dropTotalPaise: number;
    settlementPaise: number;
    taxPaise: number;
    supportPaise: number;
  }[];
}

const seededStudents = Array.from({ length: 10 }, (_, index): SeedActor => {
  const number = String(index + 1).padStart(2, "0");
  const alias = `STUDENT_${number}` as keyof typeof DEMO_ID_MAP;
  return {
    alias,
    userId: demoId(alias),
    role: "STUDENT",
    campusId: demoId("CAMPUS_001"),
    verified: true,
    budgetPaise: 11000,
  };
});

export const CORE_SEED = {
  serviceClock: DEMO_SERVICE_CLOCK,
  actors: [
    ...seededStudents,
    {
      alias: "RESTAURANT_01",
      userId: demoId("RESTAURANT_01"),
      role: "RESTAURANT" as const,
      campusId: demoId("CAMPUS_001"),
      branchId: demoId("BRANCH_01"),
      verified: true,
    },
    {
      alias: "ADMIN_01",
      userId: demoId("ADMIN_01"),
      role: "ADMIN" as const,
      campusId: demoId("CAMPUS_001"),
      verified: true,
    },
  ],
  drop: {
    id: demoId("DROP_001"),
    branchId: demoId("BRANCH_01"),
    campusId: demoId("CAMPUS_001"),
    pointId: demoId("GATE_01"),
    restaurantName: "Campus Kitchen",
    pickupLabel: "Hostel Main Gate",
    minimum: 10,
    capacity: 10,
    cutoffAt: DEMO_CUTOFF,
    pickupStartAt: DEMO_PICKUP_START,
    pickupEndAt: DEMO_PICKUP_END,
    status: "OPEN",
    version: 9,
    termsVersion: "T1",
    finalCount: null,
    items: [
      {
        id: demoId("ITEM_001"),
        mealId: demoId("MEAL_001"),
        name: "Paneer Rice Bowl",
        portion: "1 regular bowl",
        dietary: "VEG",
        image: "/meals/paneer.webp",
        regularTotalPaise: 18200,
        dropTotalPaise: 10900,
        settlementPaise: 7800,
        taxPaise: 500,
        supportPaise: 400,
      },
      {
        id: demoId("ITEM_002"),
        mealId: demoId("MEAL_002"),
        name: "Veg Kathi Rolls",
        portion: "2 rolls",
        dietary: "VEG",
        image: "/meals/rolls.webp",
        regularTotalPaise: null,
        dropTotalPaise: 9900,
        settlementPaise: 6800,
        taxPaise: 500,
        supportPaise: 400,
      },
      {
        id: demoId("ITEM_003"),
        mealId: demoId("MEAL_003"),
        name: "Veg Dum Biryani",
        portion: "1 handi",
        dietary: "VEG",
        image: "/meals/biryani.webp",
        regularTotalPaise: null,
        dropTotalPaise: 11000,
        settlementPaise: 7800,
        taxPaise: 500,
        supportPaise: 400,
      },
    ],
  } satisfies SeedDrop,
  quotes: Array.from({ length: 9 }, (_, index): SeedQuote => {
    const number = String(index + 1).padStart(2, "0");
    const studentAlias = `STUDENT_${number}` as keyof typeof DEMO_ID_MAP;
    const quoteAlias = `QUOTE_${number}` as keyof typeof DEMO_ID_MAP;
    return {
      id: demoId(quoteAlias),
      userId: demoId(studentAlias),
      dropId: demoId("DROP_001"),
      itemId: demoId("ITEM_001"),
      totalPaise: 10900,
      termsVersion: "T1",
      expiresAt: DEMO_CUTOFF,
    };
  }),
  orders: Array.from({ length: 9 }, (_, index): SeedOrder => {
    const number = String(index + 1).padStart(2, "0");
    const studentAlias = `STUDENT_${number}` as keyof typeof DEMO_ID_MAP;
    const orderAlias = `ORDER_${number}` as keyof typeof DEMO_ID_MAP;
    const quoteAlias = `QUOTE_${number}` as keyof typeof DEMO_ID_MAP;
    const paymentAlias = `PAYMENT_${number}` as keyof typeof DEMO_ID_MAP;
    return {
      id: demoId(orderAlias),
      userId: demoId(studentAlias),
      quoteId: demoId(quoteAlias),
      paymentAttemptId: demoId(paymentAlias),
      itemId: demoId("ITEM_001"),
      amountPaise: 10900,
      orderStatus: "RESERVED",
      paymentStatus: "AUTHORISED",
      reservedAt: DEMO_SERVICE_CLOCK,
    };
  }),
  paymentAttempts: Array.from({ length: 9 }, (_, index): SeedPaymentAttempt => {
    const number = String(index + 1).padStart(2, "0");
    const orderAlias = `ORDER_${number}` as keyof typeof DEMO_ID_MAP;
    const paymentAlias = `PAYMENT_${number}` as keyof typeof DEMO_ID_MAP;
    return {
      id: demoId(paymentAlias),
      orderId: demoId(orderAlias),
      amountPaise: 10900,
      status: "AUTHORISED",
      authorisedAt: DEMO_SERVICE_CLOCK,
      capturedAt: null,
    };
  }),
  tenthReservation: {
    actorId: demoId("STUDENT_10"),
    orderId: demoId("ORDER_10"),
    paymentAttemptId: demoId("PAYMENT_10"),
    amountPaise: 10900,
  },
  expectedAtSeed: {
    activeCount: 9,
    heldPaise: 98100,
    capturedCount: 0,
    capturedPaise: 0,
  },
  expectedAfterTenthReservation: {
    activeCount: 10,
    status: "LOCKED" as const,
    finalCount: 10,
    heldPaise: 0,
    capturedCount: 10,
    capturedPaise: 109000,
  },
} as const;
