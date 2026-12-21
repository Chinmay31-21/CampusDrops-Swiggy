import type { DropPreview } from "../src/modules/drops/types";

const dinner = {
  minimum: 10, capacity: 20,
  cutoff: "2026-12-16T14:00:00Z",
  pickupStart: "2026-12-16T14:30:00Z",
  pickupEnd: "2026-12-16T14:45:00Z",
};

export const drops: DropPreview[] = [
  { ...dinner, id: "paneer", name: "Paneer Rice Bowl", kitchen: "Bowl Brothers",
    portion: "1 bowl", image: "/meals/paneer.webp", totalPaise: 10900, joined: 9 },
  { ...dinner, id: "rolls", name: "Veg Kathi Rolls", kitchen: "Roll Republic",
    portion: "2 rolls", image: "/meals/rolls.webp", totalPaise: 9900, joined: 7 },
  { ...dinner, id: "biryani", name: "Veg Dum Biryani", kitchen: "Dum House",
    portion: "1 handi", image: "/meals/biryani.webp", totalPaise: 11000, joined: 12 },
  { ...dinner, id: "momos", name: "Steamed Veg Momos", kitchen: "Momo Lane",
    portion: "6 pieces", image: "/meals/momos.webp", totalPaise: 11001, joined: 6 },
];
