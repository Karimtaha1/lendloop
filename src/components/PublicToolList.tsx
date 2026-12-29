"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

export function PublicToolList() {
  const tools = useQuery(api.tools.listPublic);

  if (tools === undefined) {
    return <p className="text-sm text-stone-500">Loading tools…</p>;
  }
  if (tools.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-stone-300 p-6 text-sm text-stone-500">
        Nothing listed yet. Sign in and be the first to lend something.
      </p>
    );
  }

  const byCategory = new Map<string, { id: string; name: string }[]>();
  for (const tool of tools) {
    const list = byCategory.get(tool.category) ?? [];
    list.push({ id: tool.id, name: tool.name });
    byCategory.set(tool.category, list);
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {[...byCategory.entries()].map(([category, items]) => (
        <div key={category} className="rounded-xl border border-stone-200 bg-white p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">{category}</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {items.map((item) => (
              <li key={item.id} className="flex items-center justify-between">
                <span>{item.name}</span>
                <span className="text-xs text-emerald-700">available</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
