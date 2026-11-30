"use client";

import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { Lead, LEAD_STATUSES, LeadStatus, STATUS_LABEL, SOURCE_LABEL , requiresReason } from "@/lib/types";
import { useRouter } from "next/navigation";
import ReasonPrompt from "./reason-prompt";
import ConfirmPrompt from "./confirm-prompt";
import LeadDrawer from "./lead-drawer";
import { pushDealStage, pushDealNotes, pushDealStatusWithReason } from "../lead-actions";

const STATUS_STYLE: Record<LeadStatus, { bg: string; fg: string; dot: string }> = {
  "meeting booked":    { bg: "#F1F1F5", fg: "#3F3D56", dot: "#94A3B8" },
  rescheduled:         { bg: "#E0E7FF", fg: "#3730A3", dot: "#6366F1" },
  show:                { bg: "#E0F2FE", fg: "#075985", dot: "#0EA5E9" },
  "no show":           { bg: "#FEE2E6", fg: "#9F1239", dot: "#F43F5E" },
  "not closed":        { bg: "#FEE7E2", fg: "#9A3412", dot: "#F97316" },
  "next stage":        { bg: "#EDE9FE", fg: "#5B21B6", dot: "#8B5CF6" },
  "proposal sent":     { bg: "#FEF3C7", fg: "#854D0E", dot: "#F59E0B" },
  "verbal agreement":  { bg: "#CFFAFE", fg: "#155E75", dot: "#06B6D4" },
  won:                 { bg: "#D1FAE5", fg: "#065F46", dot: "#10B981" },
  lost:                { bg: "#E5E7EB", fg: "#374151", dot: "#6B7280" },
  post_meeting_lost:   { bg: "#FAE8FF", fg: "#86198F", dot: "#C026D3" },
  future:              { bg: "#FEF9C3", fg: "#854D0E", dot: "#EAB308" },
  cancelled:           { bg: "#F3F4F6", fg: "#4B5563", dot: "#9CA3AF" },
};

export default function LeadsTable({
  leads: initial,
  prMode = false,
  isAdmin = false,
  showOnboarding = false,
  openLeadId: initialOpenLeadId,
}: {
  leads: Lead[];
  prMode?: boolean;
  isAdmin?: boolean;
  showOnboarding?: boolean;
  // Set by the /dashboard/lead/<airtable id> deep link (Airtable's "Sales
  // Dashboard Link"), so the drawer is already open on arrival.
  openLeadId?: string;
}) {
  const [leads, setLeads] = useState(initial);
  const [filter, setFilter] = useState<LeadStatus | "all">("all");
  const [openLeadId, setOpenLeadId] = useState<string | null>(initialOpenLeadId ?? null);
  const [pendingCancel, setPendingCancel] = useState<string | null>(null);
  const [pendingDq, setPendingDq] = useState<{ id: string; status: LeadStatus; initial?: string } | null>(null);
  // Bottom-right status chip for background saves: "Saving…" while any are in
  // flight, then a short "Saved" / error message.
  const [savingCount, setSavingCount] = useState(0);
  const [toast, setToast] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const supabase = createClient();

  useEffect(() => {
    setLeads(initial);
  }, [initial]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === "error" ? 8000 : 2500);
    return () => clearTimeout(t);
  }, [toast]);

  // Mark a lead negative (Unqualified etc.) WITHOUT keeping the person on the
  // popup: the modal has already closed and the row already shows the new status;
  // the save runs in the background and rolls back (reopening the popup with the
  // typed reason) only if it fails.
  async function saveNegativeStatus(id: string, status: LeadStatus, reason: string) {
    const previousStatus = leads.find((l) => l.id === id)?.status ?? null;
    setLeads((ls) => ls.map((l) => (l.id === id ? { ...l, status } : l)));
    setSavingCount((n) => n + 1);
    let error: string | null = null;
    try {
      const res = await pushDealStatusWithReason(id, status, reason, previousStatus);
      if (!res.ok) error = res.error;
    } catch (e) {
      error = (e as Error).message || "Network error";
    }
    setSavingCount((n) => n - 1);
    if (!error) {
      setToast({ kind: "ok", text: "Saved" });
      return;
    }
    // Roll back only if the row still shows our optimistic status, so a newer
    // change made in the meantime is never overwritten.
    if (previousStatus) {
      setLeads((ls) =>
        ls.map((l) => (l.id === id && l.status === status ? { ...l, status: previousStatus } : l))
      );
    }
    setToast({ kind: "error", text: `Could not save: ${error}` });
    setPendingDq({ id, status, initial: reason });
  }

  async function patchLead(id: string, patch: Partial<Lead>) {
    // Captured before the optimistic update, so Airtable can tell a
    // post-meeting disqualification from a pre-meeting one.
    const previousStatus = leads.find((l) => l.id === id)?.status ?? null;
    setLeads((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    const { error } = await supabase.from("leads").update(patch).eq("id", id);
    if (error) {
      alert(`Update failed: ${error.message}`);
      start(() => router.refresh());
      return;
    }
    // Mirror status changes back to Airtable (source of truth).
    if (patch.status) {
      const res = await pushDealStage(id, patch.status, previousStatus);
      if (!res.ok) alert(`Saved locally, but Airtable sync failed: ${res.error}`);
    }
    if ("notes" in patch || "call_recording_url" in patch) {
      const res = await pushDealNotes(id, {
        ...("notes" in patch ? { notes: patch.notes } : {}),
        ...("call_recording_url" in patch
          ? { call_recording_url: patch.call_recording_url }
          : {}),
      });
      if (!res.ok) alert(`Saved locally, but Airtable notes sync failed: ${res.error}`);
    }
  }

  async function deleteLead(id: string) {
    setLeads((ls) => ls.filter((l) => l.id !== id));
    const { error } = await supabase.rpc("admin_delete_lead", { p_lead_id: id });
    if (error) {
      alert(`Delete failed: ${error.message}`);
      start(() => router.refresh());
    }
  }

  const filtered = filter === "all" ? leads : leads.filter((l) => l.status === filter);

  const counts: Record<LeadStatus, number> = {
    "meeting booked": 0, rescheduled: 0, show: 0, "no show": 0, "not closed": 0,
    "next stage": 0, "proposal sent": 0, "verbal agreement": 0, won: 0, lost: 0,
    post_meeting_lost: 0, future: 0, cancelled: 0,
  };
  leads.forEach((l) => counts[l.status]++);

  const openLead = leads.find((l) => l.id === openLeadId) ?? null;

  return (
    <>
      <div className="card overflow-hidden">
        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b" style={{ borderColor: "var(--border)" }}>
          <div>
            <h3 className="text-[14px] font-semibold text-[var(--ink)]">Leads</h3>
            <p className="text-[12px] text-[var(--muted)] mt-0.5">
              {leads.length} total · click any row to edit
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <Pill active={filter === "all"} onClick={() => setFilter("all")}>
              All <span className="tabular text-[var(--muted)] ml-1">{leads.length}</span>
            </Pill>
            {LEAD_STATUSES.map((s) => (
              <Pill key={s} active={filter === s} onClick={() => setFilter(s)} dotColor={STATUS_STYLE[s].dot}>
                {STATUS_LABEL[s]} <span className="tabular text-[var(--muted)] ml-1">{counts[s]}</span>
              </Pill>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left">
                {(prMode
                  ? ["Source", "Name", "Company", "Email", "Phone", "Replied On", "Notes"]
                  : ["Status", "Name", "Company", "Email", "Call Booked On", "Call Booked For", "Upfront", "MRR", "Recording", "Notes"]
                ).map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)] whitespace-nowrap"
                    style={{ borderBottom: "1px solid var(--border)" }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-6 py-16 text-center text-[var(--muted)]">
                    {leads.length === 0
                      ? "No leads booked this month yet."
                      : "No leads match this filter."}
                  </td>
                </tr>
              )}
              {filtered.map((l) => {
                const s = STATUS_STYLE[l.status];
                return (
                  <tr
                    key={l.id}
                    onClick={() => setOpenLeadId(l.id)}
                    className="hover:bg-[var(--violet-50)]/40 transition cursor-pointer"
                    style={{ borderTop: "1px solid var(--border)" }}
                  >
                    <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                      {prMode ? (
                        <SourceBadge source={l.source} />
                      ) : (
                        <div className="relative inline-block">
                          <select
                            value={l.status}
                            onChange={(e) => {
                              const next = e.target.value as LeadStatus;
                              // Negative outcomes need a written reason, so hold
                              // the change until the prompt is filled in.
                              if (next === "cancelled") setPendingCancel(l.id);
                              else if (requiresReason(next)) setPendingDq({ id: l.id, status: next });
                              else patchLead(l.id, { status: next });
                            }}
                            className="appearance-none cursor-pointer rounded-full text-[11px] font-medium pl-7 pr-8 py-1.5 border-0 outline-none focus:ring-2 focus:ring-[var(--violet-200)]"
                            style={{ background: s.bg, color: s.fg }}
                          >
                            {LEAD_STATUSES.map((opt) => (
                              <option key={opt} value={opt}>{STATUS_LABEL[opt]}</option>
                            ))}
                          </select>
                          <span
                            className="absolute left-3 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full pointer-events-none"
                            style={{ background: s.dot }}
                          />
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: s.fg }}>
                            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                              <path d="M2 4l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap font-medium text-[var(--ink)]">
                      {l.full_name}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {l.company_name && <div>{l.company_name}</div>}
                      {l.website && (
                        <a
                          href={l.website.startsWith("http") ? l.website : `https://${l.website}`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="text-[11px] text-[var(--violet-600)] hover:underline"
                        >
                          {l.website}
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-[var(--text)]">{l.email}</td>
                    {prMode ? (
                      <>
                        <td className="px-4 py-2.5 whitespace-nowrap text-[var(--muted)] tabular">{l.phone}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular">{fmtDate(l.created_date)}</td>
                      </>
                    ) : (
                      <>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular">{fmtDate(l.date_of_meeting)}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular">
                          {l.call_scheduled_for ? fmtDateOnly(l.call_scheduled_for) : <span className="text-[var(--border-strong)]">—</span>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular text-right">
                          {Number(l.upfront_collected ?? 0) > 0 ? `$${Number(l.upfront_collected).toLocaleString()}` : <span className="text-[var(--border-strong)]"></span>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular text-right">
                          {Number(l.mrr_collected ?? 0) > 0 ? `$${Number(l.mrr_collected).toLocaleString()}` : <span className="text-[var(--border-strong)]"></span>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {l.call_recording_url ? (
                            <a
                              href={l.call_recording_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 text-[12px] text-[var(--violet-600)] hover:underline"
                            >
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <polygon points="5,3 19,12 5,21" />
                              </svg>
                              Play
                            </a>
                          ) : (
                            <span className="text-[var(--border-strong)]"></span>
                          )}
                        </td>
                      </>
                    )}
                    <td className="px-4 py-2.5 max-w-[240px]">
                      <div className="truncate text-[var(--muted)] text-[12px]">
                        {l.notes || <span className="text-[var(--border-strong)]"></span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pending && <div className="px-5 py-2 text-[11px] text-[var(--muted)] border-t" style={{ borderColor: "var(--border)" }}>Saving…</div>}
      </div>

      {pendingCancel && (
        <ConfirmPrompt
          title={`Mark ${leads.find((l) => l.id === pendingCancel)?.full_name || "this call"} as cancelled?`}
          body="The booked call will be marked Cancelled and the deal moves to Post Call Cancellation in Airtable."
          confirmLabel="Mark cancelled"
          onCancel={() => setPendingCancel(null)}
          onConfirm={async () => {
            const id = pendingCancel;
            setPendingCancel(null);
            await patchLead(id, { status: "cancelled" });
          }}
        />
      )}

      {pendingDq && (
        <ReasonPrompt
          leadName={leads.find((l) => l.id === pendingDq.id)?.full_name ?? null}
          status={pendingDq.status}
          onCancel={() => setPendingDq(null)}
          initial={pendingDq.initial}
          onConfirm={(reason) => {
            const { id, status } = pendingDq;
            setPendingDq(null);
            void saveNegativeStatus(id, status, reason);
          }}
        />
      )}

      {(savingCount > 0 || toast) && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[130] rounded-xl bg-[var(--ink)] px-4 py-2.5 text-[13px] font-medium text-white shadow-lg"
          style={toast?.kind === "error" && savingCount === 0 ? { background: "#BE123C" } : undefined}
        >
          {savingCount > 0 ? "Saving…" : toast?.text}
        </div>
      )}

      {openLead && (
        <LeadDrawer
          lead={openLead}
          onClose={() => setOpenLeadId(null)}
          onSave={(patch) => patchLead(openLead.id, patch)}
          onDelete={deleteLead}
          isAdmin={isAdmin}
          showOnboarding={showOnboarding}
        />
      )}
    </>
  );
}

function Pill({
  children,
  active,
  onClick,
  dotColor,
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
  dotColor?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full text-[11px] font-medium px-3 py-1.5 transition border ${
        active
          ? "bg-[var(--ink)] text-white border-[var(--ink)]"
          : "bg-white text-[var(--text)] hover:border-[var(--border-strong)]"
      }`}
      style={!active ? { borderColor: "var(--border)" } : undefined}
    >
      {dotColor && (
        <span
          className="w-1.5 h-1.5 rounded-full"
          style={{ background: dotColor }}
        />
      )}
      {children}
    </button>
  );
}

function SourceBadge({ source }: { source: Lead["source"] }) {
  if (!source) {
    return <span className="text-[var(--border-strong)]">—</span>;
  }
  const STYLE: Record<string, { bg: string; fg: string; dot: string }> = {
    email: { bg: "#E0F2FE", fg: "#075985", dot: "#0EA5E9" },
    sms:   { bg: "#D1FAE5", fg: "#065F46", dot: "#10B981" },
  };
  const s = STYLE[source];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full text-[11px] font-medium px-3 py-1"
      style={{ background: s.bg, color: s.fg }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.dot }} />
      {SOURCE_LABEL[source]}
    </span>
  );
}

function fmtDate(d: string | null) {
  if (!d) return "";
  return new Date(d).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// Date-only value (e.g. "2026-05-05"). Format without timezone conversion so
// the calendar date never shifts based on the viewer's locale.
function fmtDateOnly(d: string | null) {
  if (!d) return "";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  if (!y || !m || !day) return d;
  return new Date(y, m - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
