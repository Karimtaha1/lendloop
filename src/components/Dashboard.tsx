"use client";

import { useEffect, useMemo, useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Id } from "../../convex/_generated/dataModel";

const CATEGORIES = ["power tools", "garden", "kitchen", "camping", "other"] as const;
type Tab = "browse" | "listings" | "requests" | "incoming" | "admin";

export function Dashboard() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  if (isLoading) return <p className="text-sm text-stone-500">Connecting to your session…</p>;
  if (!isAuthenticated) return <p className="text-sm text-stone-500">Signing you in…</p>;
  return <DashboardInner />;
}

function DashboardInner() {
  const sync = useMutation(api.users.sync);
  const me = useQuery(api.users.me);
  const [tab, setTab] = useState<Tab>("browse");

  useEffect(() => {
    void sync().catch(() => undefined);
  }, [sync]);

  const isAdmin = me?.role === "admin";
  const tabs: { id: Tab; label: string }[] = [
    { id: "browse", label: "Browse tools" },
    { id: "listings", label: "My listings" },
    { id: "requests", label: "My requests" },
    { id: "incoming", label: "Incoming requests" },
    ...(isAdmin ? [{ id: "admin" as Tab, label: "Admin" }] : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex flex-wrap gap-2">
        {tabs.map((entry) => (
          <button
            key={entry.id}
            onClick={() => setTab(entry.id)}
            className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
              tab === entry.id
                ? "bg-stone-900 text-stone-50"
                : "bg-white text-stone-700 ring-1 ring-stone-200 hover:bg-stone-100"
            }`}
          >
            {entry.label}
          </button>
        ))}
      </nav>

      {tab === "browse" && <Browse />}
      {tab === "listings" && <MyListings />}
      {tab === "requests" && <MyRequests />}
      {tab === "incoming" && <Incoming />}
      {tab === "admin" && isAdmin && <Admin />}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-stone-200 bg-white p-5">{children}</div>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-stone-300 p-6 text-sm text-stone-500">{children}</p>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone: Record<string, string> = {
    pending: "bg-amber-100 text-amber-800",
    approved: "bg-sky-100 text-sky-800",
    declined: "bg-stone-200 text-stone-600",
    returned: "bg-emerald-100 text-emerald-800",
    available: "bg-emerald-100 text-emerald-800",
    lent: "bg-sky-100 text-sky-800",
  };
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-medium ${tone[status] ?? "bg-stone-200 text-stone-600"}`}>
      {status}
    </span>
  );
}

function useActivityByLoan() {
  const activity = useQuery(api.requests.activity);
  return useMemo(() => {
    const map = new Map<string, { message: string; createdAt: number; channel: string }>();
    for (const note of activity ?? []) {
      if (!map.has(note.loanId as string)) {
        map.set(note.loanId as string, { message: note.message, createdAt: note.createdAt, channel: note.channel });
      }
    }
    return map;
  }, [activity]);
}

function AutomationLine({ note }: { note?: { message: string; createdAt: number; channel: string } }) {
  if (!note) return null;
  const when = new Date(note.createdAt).toLocaleString();
  return (
    <p className="mt-2 text-xs text-stone-500">
      Automation · {note.channel} · {when}: {note.message}
    </p>
  );
}

function Browse() {
  const [category, setCategory] = useState<string>("");
  const tools = useQuery(api.tools.listForMembers, { category: category || undefined });
  const request = useMutation(api.requests.create);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-stone-600">Filter</span>
        <button
          onClick={() => setCategory("")}
          className={`rounded-md px-2 py-1 text-xs ${category === "" ? "bg-stone-900 text-white" : "bg-white ring-1 ring-stone-200"}`}
        >
          all
        </button>
        {CATEGORIES.map((entry) => (
          <button
            key={entry}
            onClick={() => setCategory(entry)}
            className={`rounded-md px-2 py-1 text-xs ${category === entry ? "bg-stone-900 text-white" : "bg-white ring-1 ring-stone-200"}`}
          >
            {entry}
          </button>
        ))}
      </div>

      {message && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p>}

      {tools === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : tools.length === 0 ? (
        <Empty>No tools in this category yet.</Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {tools.map((tool) => (
            <Card key={tool.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{tool.name}</h3>
                  <p className="text-xs uppercase tracking-wide text-stone-500">
                    {tool.category} · {tool.condition}
                  </p>
                </div>
                <StatusBadge status={tool.status} />
              </div>
              <p className="mt-2 text-sm text-stone-600">{tool.description}</p>
              <p className="mt-2 text-xs text-stone-500">
                Listed by {tool.ownerName}
                {tool.trustedLender ? " · trusted lender" : ""}
              </p>
              {tool.status === "available" && (
                <RequestForm
                  onSubmit={async (startDate, endDate) => {
                    try {
                      await request({ toolId: tool.id as Id<"tools">, startDate, endDate });
                      setMessage(`Request sent for ${tool.name}.`);
                    } catch (error) {
                      setMessage(error instanceof Error ? error.message : "Could not send the request");
                    }
                  }}
                />
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function RequestForm({ onSubmit }: { onSubmit: (start: string, end: string) => Promise<void> }) {
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="mt-4 flex flex-wrap items-end gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        await onSubmit(start, end);
        setBusy(false);
      }}
    >
      <label className="flex flex-col gap-1 text-xs text-stone-600">
        From
        <input type="date" value={start} onChange={(event) => setStart(event.target.value)} className="rounded-md border border-stone-300 px-2 py-1 text-sm" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-stone-600">
        To
        <input type="date" value={end} onChange={(event) => setEnd(event.target.value)} className="rounded-md border border-stone-300 px-2 py-1 text-sm" />
      </label>
      <button disabled={busy} className="rounded-md bg-stone-900 px-3 py-2 text-sm font-medium text-stone-50 disabled:opacity-50">
        {busy ? "Sending…" : "Request"}
      </button>
    </form>
  );
}

function MyListings() {
  const listings = useQuery(api.tools.myListings);
  const create = useMutation(api.tools.create);
  const remove = useMutation(api.tools.remove);
  const [form, setForm] = useState({ name: "", category: "power tools", condition: "good", description: "" });
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="mb-3 font-semibold">List a tool</h2>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setError(null);
            try {
              await create(form);
              setForm({ name: "", category: "power tools", condition: "good", description: "" });
            } catch (submitError) {
              setError(submitError instanceof Error ? submitError.message : "Could not save");
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <input required placeholder="Name (e.g. Cordless drill)" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="rounded-md border border-stone-300 px-3 py-2 text-sm" />
            <select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className="rounded-md border border-stone-300 px-3 py-2 text-sm">
              {CATEGORIES.map((entry) => (
                <option key={entry} value={entry}>{entry}</option>
              ))}
            </select>
            <input placeholder="Condition (e.g. good)" value={form.condition} onChange={(event) => setForm({ ...form, condition: event.target.value })} className="rounded-md border border-stone-300 px-3 py-2 text-sm" />
          </div>
          <textarea required placeholder="Short description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="min-h-20 rounded-md border border-stone-300 px-3 py-2 text-sm" />
          {error && <p className="text-sm text-red-700">{error}</p>}
          <button className="self-start rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-stone-50">Add listing</button>
        </form>
      </Card>

      {listings === undefined ? (
        <p className="text-sm text-stone-500">Loading…</p>
      ) : listings.length === 0 ? (
        <Empty>You have not listed anything yet.</Empty>
      ) : (
        <div className="grid gap-3">
          {listings.map((tool) => (
            <Card key={tool.id}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-semibold">{tool.name}</h3>
                  <p className="text-xs uppercase tracking-wide text-stone-500">
                    {tool.category} · {tool.condition} · {tool.status}
                  </p>
                  <p className="mt-1 text-sm text-stone-600">{tool.description}</p>
                </div>
                <button
                  onClick={() =>
                    void remove({ toolId: tool.id as Id<"tools"> }).catch((removeError) =>
                      setError(removeError instanceof Error ? removeError.message : "Could not remove"),
                    )
                  }
                  className="rounded-md px-3 py-1 text-xs text-red-700 ring-1 ring-red-200 hover:bg-red-50"
                >
                  Remove
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function MyRequests() {
  const requests = useQuery(api.requests.mine);
  const markReturned = useMutation(api.requests.markReturned);
  const activity = useActivityByLoan();

  if (requests === undefined) return <p className="text-sm text-stone-500">Loading…</p>;
  if (requests.length === 0) return <Empty>You have not borrowed anything yet.</Empty>;

  return (
    <div className="grid gap-3">
      {requests.map((loan) => (
        <Card key={loan.id}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-semibold">{loan.toolName}</h3>
              <p className="text-xs text-stone-500">
                {loan.startDate} → {loan.endDate}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={loan.status} />
              {loan.status === "approved" && (
                <button
                  onClick={() => void markReturned({ loanId: loan.id as Id<"requests"> })}
                  className="rounded-md bg-stone-900 px-3 py-1 text-xs text-stone-50"
                >
                  Mark returned
                </button>
              )}
            </div>
          </div>
          <AutomationLine note={activity.get(loan.id as string)} />
        </Card>
      ))}
    </div>
  );
}

function Incoming() {
  const incoming = useQuery(api.requests.incoming);
  const decide = useMutation(api.requests.decide);
  const markReturned = useMutation(api.requests.markReturned);
  const activity = useActivityByLoan();

  if (incoming === undefined) return <p className="text-sm text-stone-500">Loading…</p>;
  if (incoming.length === 0) return <Empty>No requests on your tools yet.</Empty>;

  return (
    <div className="grid gap-3">
      {incoming.map((loan) => (
        <Card key={loan.id}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold">{loan.toolName}</h3>
              <p className="text-xs text-stone-500">
                {loan.borrowerName} · {loan.startDate} → {loan.endDate}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={loan.status} />
              {loan.status === "pending" && (
                <>
                  <button
                    onClick={() => void decide({ loanId: loan.id as Id<"requests">, decision: "approved" })}
                    className="rounded-md bg-emerald-700 px-3 py-1 text-xs text-white"
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => void decide({ loanId: loan.id as Id<"requests">, decision: "declined" })}
                    className="rounded-md px-3 py-1 text-xs text-stone-700 ring-1 ring-stone-300"
                  >
                    Decline
                  </button>
                </>
              )}
              {loan.status === "approved" && (
                <button
                  onClick={() => void markReturned({ loanId: loan.id as Id<"requests"> })}
                  className="rounded-md bg-stone-900 px-3 py-1 text-xs text-stone-50"
                >
                  Mark returned
                </button>
              )}
            </div>
          </div>
          <AutomationLine note={activity.get(loan.id as string)} />
        </Card>
      ))}
    </div>
  );
}

function Admin() {
  const loans = useQuery(api.tools.allLoans);
  const tools = useQuery(api.tools.listForMembers, {});
  const setTrusted = useMutation(api.tools.setTrustedLender);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="mb-3 font-semibold">All loans</h2>
        {loans === undefined ? (
          <p className="text-sm text-stone-500">Loading…</p>
        ) : loans.length === 0 ? (
          <p className="text-sm text-stone-500">No loans yet.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="py-2">Tool</th>
                <th className="py-2">Borrower</th>
                <th className="py-2">Dates</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {loans.map((loan) => (
                <tr key={loan.id} className="border-t border-stone-100">
                  <td className="py-2">{loan.toolName}</td>
                  <td className="py-2">{loan.borrowerName}</td>
                  <td className="py-2">
                    {loan.startDate} → {loan.endDate}
                  </td>
                  <td className="py-2">
                    <StatusBadge status={loan.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">Trusted lenders</h2>
        <div className="grid gap-2">
          {(tools ?? []).map((tool) => (
            <label key={tool.id} className="flex items-center justify-between gap-3 text-sm">
              <span>
                {tool.name} <span className="text-xs text-stone-500">· {tool.ownerName}</span>
              </span>
              <input
                type="checkbox"
                checked={tool.trustedLender}
                onChange={(event) => void setTrusted({ toolId: tool.id as Id<"tools">, trusted: event.target.checked })}
              />
            </label>
          ))}
        </div>
      </Card>
    </div>
  );
}
