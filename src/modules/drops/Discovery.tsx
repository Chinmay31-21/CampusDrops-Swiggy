"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { DropStatus } from "@/components/ui/DropStatus";
import { Icon } from "@/components/ui/Icon";
import { Price } from "@/components/ui/Price";
import { withinBudget } from "@/lib/money";
import { formatIST } from "@/lib/time";
import type { DropPreview } from "./types";

function MealCard({ drop }: { drop: DropPreview }) {
  return (
    <article className="meal">
      <div className="photo">
        <Image src={drop.image} alt={drop.name} width={650} height={590} unoptimized />
        <span><Icon name="clock" /> Join before {formatIST(drop.cutoff)}</span>
      </div>
      <div className="details">
        <div className="flex justify-between gap-2">
          <div>
            <h2><i className="veg" role="img" aria-label="Vegetarian" /> {drop.name}</h2>
            <p>{drop.kitchen} · {drop.portion}</p>
          </div>
          <div className="price"><Price paise={drop.totalPaise} /><small>all-in</small></div>
        </div>
        <DropStatus {...drop} />
        <p className="flex items-center gap-2"><Icon name="pin" /> Pickup {formatIST(drop.pickupStart)}–{formatIST(drop.pickupEnd)} IST</p>
      </div>
    </article>
  );
}

export function Discovery({ drops }: { drops: readonly DropPreview[] }) {
  const [budget, setBudget] = useState<number | null>(11000);
  const [query, setQuery] = useState("");
  const selected = useRef<HTMLButtonElement>(null);
  const search = query.trim().toLowerCase();
  const results = drops.filter(drop => withinBudget(drop.totalPaise, budget) &&
    (drop.name + " " + drop.kitchen).toLowerCase().includes(search));

  return (
    <>
      <div className="filters">
        <div role="group" aria-label="Maximum all-in price" className="chips">
          <strong><Icon name="wallet" /> Budget</strong>
          {[9000, 9900, 11000, null].map(limit => (
            <button key={limit ?? "any"} aria-pressed={budget === limit}
              ref={budget === limit ? selected : null} onClick={() => setBudget(limit)}>
              {budget === limit && <Icon name="check" />}
              {limit === null ? "Any price" : <Price paise={limit} />}
            </button>
          ))}
        </div>
        <label className="search">
          <Icon name="search" />
          <input type="search" aria-label="Search meals or restaurants" placeholder="Search meals or restaurants"
            value={query} onChange={event => setQuery(event.target.value)} />
        </label>
      </div>
      <section aria-labelledby="drops">
        <div className="section-title">
          <h1 id="drops">Tonight’s drops</h1>
          <span role="status">{results.length} {results.length === 1 ? "meal" : "meals"}</span>
        </div>
        {results.length ? (
          <div className="meals">
            {results.map(drop => <MealCard key={drop.id} drop={drop} />)}
          </div>
        ) : (
          <div className="empty">
            <h2>No matching meals for dinner</h2>
            <p>{search ? "Try another dish or restaurant." : "No meals fit this budget. Dinner is the only sample window."}</p>
            {search && <button onClick={() => {
              setQuery("");
              selected.current?.focus();
            }}>Clear search</button>}
            <button onClick={() => selected.current?.focus()}>Edit budget</button>
          </div>
        )}
      </section>
    </>
  );
}
