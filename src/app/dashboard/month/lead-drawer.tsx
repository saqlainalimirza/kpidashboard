"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Lead, LEAD_STATUSES, LeadStatus, STATUS_LABEL, requiresReason } from "@/lib/types";
import { useRouter } from "next/navigation";
import { pushDealStatusWithReason, saveOnboardingFields } from "../lead-actions";
import { ACCOUNT_MANAGERS, readyLine, onboardingMissing } from "@/lib/onboarding";

export default function LeadDrawer({
  lead,
  onClose,
  onSave,
  onDelete,
  isAdmin = false,
  showOnboarding = false,
}: {
  lead: Lead;
  onClose: () => void;
  onSave: (patch: Partial<Lead>) => Promise<void> | void;
  onDelete?: (id: string) => Promise<void> | void;
  isAdmin?: boolean;
  // Admins on the Scaletopia tenant only. The server action checks this too.
  showOnboarding?: boolean;
}) {
  const [status, setStatus] = useState<LeadStatus>(lead.status);
  // A negative outcome cannot be saved without a written reason.
  const [dqReason, setDqReason] = useState(lead.dq_reason ?? "");
  const [upfront, setUpfront] = useState(
    lead.upfront_collected ? String(lead.upfront_collected) : ""
  );
  const [mrr, setMrr] = useState(
    lead.mrr_collected ? String(lead.mrr_collected) : ""
  );
  const [dealMonthly, setDealMonthly] = useState(
    lead.deal_size_monthly ? String(lead.deal_size_monthly) : ""
  );
  const [dealAnnual, setDealAnnual] = useState(
    lead.deal_size_annual ? String(lead.deal_size_annual) : ""
  );
  const [recording, setRecording] = useState(lead.call_recording_url ?? "");
  const [notes, setNotes] = useState(lead.notes ?? "");
  const router = useRouter();
  const [ob, setOb] = useState({
    am: lead.responsible_account_manager ?? "",
    retainer: lead.retainer != null ? String(lead.retainer) : "",
    pilot: lead.pilot_amount != null ? String(lead.pilot_amount) : "",
    kpi: lead.pilot_kpi_qualified_shows != null ? String(lead.pilot_kpi_qualified_shows) : "",
    link: lead.proposal_link ?? "",
  });
  const [obSaving, setObSaving] = useState(false);
  const [obMsg, setObMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Lock body scroll while drawer is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const needsReason = requiresReason(status) && status !== lead.status;
  const reasonMissing = needsReason && !dqReason.trim();

  async function save() {
    if (reasonMissing) return;
    if (status === "cancelled" && lead.status !== "cancelled" &&
        !window.confirm("Mark this call as cancelled?")) return;
    setSaving(true);
    // Status + reason go to Airtable together, so a disqualification can never
    // land there unexplained.
    if (needsReason) {
      // lead.status is still the pre-edit value at this point.
      const res = await pushDealStatusWithReason(
        lead.id,
        status,
        dqReason.trim(),
        lead.status
      );
      if (!res.ok) {
        alert(`Could not save: ${res.error}`);
        setSaving(false);
        return;
      }
    }
    await onSave({
      status,
      upfront_collected: Number(upfront) || 0,
      mrr_collected: Number(mrr) || 0,
      deal_size_monthly: dealMonthly === "" ? null : Number(dealMonthly),
      deal_size_annual: dealAnnual === "" ? null : Number(dealAnnual),
      call_recording_url: recording.trim() || null,
      notes: notes.trim() || null,
    });
    setSaving(false);
    setSavedAt(Date.now());
    setTimeout(() => setSavedAt(null), 1500);
  }

  const obNum = (v: string) => (v.trim() === "" ? null : Number(v));
  const obValue = {
    responsible_account_manager: ob.am || null,
    retainer: obNum(ob.retainer),
    pilot_amount: obNum(ob.pilot),
    pilot_kpi_qualified_shows: obNum(ob.kpi),
    proposal_link: ob.link.trim() || null,
  };

  async function saveOnboarding() {
    setObSaving(true);
    setObMsg(null);
    const res = await saveOnboardingFields(lead.id, obValue);
    setObSaving(false);
    if (!res.ok) {
      setObMsg({ ok: false, text: res.error });
      return;
    }
    setObMsg({ ok: true, text: "Saved to Airtable" });
    router.refresh();
  }

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <aside
        className="relative ml-auto h-full w-full max-w-[540px] flex flex-col rise-right"
        style={{
          background: "#FBFAFC",
          boxShadow: "-32px 0 80px -20px rgba(15,11,26,0.25)",
        }}
      >
        {/* Header */}
        <div
          className="px-7 pt-6 pb-5 relative"
          style={{
            background: "white",
            borderBottom: "1px solid var(--border-strong)",
          }}
        >
          {/* Violet accent bar on the left edge of the header */}
          <div
            className="absolute left-0 top-0 bottom-0 w-1"
            style={{
              background:
                "linear-gradient(180deg, var(--violet) 0%, #A78BFA 100%)",
            }}
          />
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] uppercase tracking-[0.22em] text-[var(--muted)] font-semibold">
              Lead
            </span>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 hover:bg-slate-100 text-[var(--muted)] hover:text-[var(--ink)] transition -mr-1.5"
              aria-label="Close"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 6l12 12M18 6l-12 12" />
              </svg>
            </button>
          </div>
          <h2 className="text-[22px] font-semibold text-[var(--ink)] tracking-tight truncate leading-tight">
            {lead.full_name || "Unnamed"}
          </h2>
          {lead.company_name && (
            <div className="text-[13px] text-[var(--muted)] truncate mt-0.5">
              {lead.company_name}
            </div>
          )}
          {lead.campaign_name && (
            <div
              className="inline-block mt-2.5 rounded-full text-[11px] px-2.5 py-1 font-medium"
              style={{
                background: "var(--violet-50)",
                color: "var(--violet-700)",
              }}
            >
              {lead.campaign_name}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-7 py-6 space-y-5">
          {/* Read-only meta */}
          <div
            className="rounded-xl border bg-white p-4 grid grid-cols-2 gap-x-5 gap-y-3.5 text-[13px]"
            style={{ borderColor: "var(--border)" }}
          >
            <Meta label="Email" value={lead.email} />
            <Meta label="Phone" value={lead.phone} />
            <Meta label="Website" value={lead.website} link />
            <Meta label="Created Date" value={fmtDate(lead.created_date)} />
            <Meta label="Call Booked On" value={fmtDate(lead.date_of_meeting)} />
            <Meta
              label="Call Booked For"
              value={fmtDateOnly(lead.call_scheduled_for)}
            />
            <Meta label="Closed Date" value={fmtDateOnly(lead.closed_date)} />
            <Meta label="Reason" value={lead.dq_reason} wide />
          </div>

          {/* Status */}
          <Field label="Status">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as LeadStatus)}
              className="w-full rounded-lg border bg-white px-3.5 py-2.5 text-[13px] outline-none focus:border-[var(--violet)] focus:ring-4 focus:ring-[var(--violet-50)]"
              style={{ borderColor: "var(--border-strong)" }}
            >
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          </Field>

          {needsReason && (
            <Field label="Reason (required)">
              <textarea
                value={dqReason}
                onChange={(e) => setDqReason(e.target.value)}
                rows={3}
                placeholder="Why is this lead being marked as such? Be specific — this decides whether the meeting counts as qualified."
                className="w-full rounded-lg border bg-white px-3.5 py-2.5 text-[13px] outline-none resize-none focus:border-[var(--violet)] focus:ring-4 focus:ring-[var(--violet-50)]"
                style={{ borderColor: reasonMissing ? "#F43F5E" : "var(--border-strong)" }}
              />
              {reasonMissing && (
                <span className="text-[11px]" style={{ color: "#9F1239" }}>
                  A reason is required before this can be saved.
                </span>
              )}
            </Field>
          )}

          {/* Forecasted deal size */}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Deal Size (Monthly)">
              <Money value={dealMonthly} onChange={setDealMonthly} />
            </Field>
            <Field label="Deal Size (Annual)">
              <Money value={dealAnnual} onChange={setDealAnnual} />
            </Field>
          </div>

          {/* Actually collected */}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Upfront Collected">
              <Money value={upfront} onChange={setUpfront} />
            </Field>
            <Field label="MRR Collected">
              <Money value={mrr} onChange={setMrr} />
            </Field>
          </div>

          {showOnboarding && (
            <div
              className="rounded-xl border bg-white p-4 space-y-3.5"
              style={{ borderColor: "var(--border-strong)" }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-[0.22em] text-[var(--muted)] font-semibold">
                  Onboarding
                </span>
                <span
                  className="text-[12px] font-medium"
                  style={{
                    color: onboardingMissing(obValue).length ? "#9A3412" : "#065F46",
                  }}
                >
                  {readyLine(obValue)}
                </span>
              </div>
              <Field label="Account Manager">
                <select
                  value={ob.am}
                  onChange={(e) => setOb({ ...ob, am: e.target.value })}
                  className="w-full rounded-lg border bg-white px-3.5 py-2.5 text-[13px] outline-none focus:border-[var(--violet)] focus:ring-4 focus:ring-[var(--violet-50)]"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  <option value="">Choose...</option>
                  {ACCOUNT_MANAGERS.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Retainer (per month)">
                  <Money value={ob.retainer} onChange={(v) => setOb({ ...ob, retainer: v })} />
                </Field>
                <Field label="Pilot Amount">
                  <Money value={ob.pilot} onChange={(v) => setOb({ ...ob, pilot: v })} />
                </Field>
              </div>
              <Field label="Pilot KPI - Qualified Shows">
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={ob.kpi}
                  onChange={(e) => setOb({ ...ob, kpi: e.target.value })}
                  className="w-full rounded-lg border bg-white px-3.5 py-2.5 text-[13px] tabular outline-none focus:border-[var(--violet)] focus:ring-4 focus:ring-[var(--violet-50)]"
                  style={{ borderColor: "var(--border)" }}
                />
              </Field>
              <Field label="Proposal Link (optional)">
                <input
                  type="url"
                  placeholder="https://..."
                  value={ob.link}
                  onChange={(e) => setOb({ ...ob, link: e.target.value })}
                  className="w-full rounded-lg border bg-white px-3.5 py-2.5 text-[13px] outline-none focus:border-[var(--violet)] focus:ring-4 focus:ring-[var(--violet-50)]"
                  style={{ borderColor: "var(--border-strong)" }}
                />
              </Field>
              <div className="flex items-center gap-3">
                <button
                  onClick={saveOnboarding}
                  disabled={obSaving}
                  className="rounded-lg text-white font-medium px-4 py-2 text-[13px] disabled:opacity-50"
                  style={{ background: "var(--violet)" }}
                >
                  {obSaving ? "Saving..." : "Save onboarding"}
                </button>
                {obMsg && (
                  <span
                    className="text-[12px]"
                    style={{ color: obMsg.ok ? "#047857" : "#9F1239" }}
                  >
                    {obMsg.ok ? "✓ " : ""}{obMsg.text}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Recording */}
          <Field label="Call Recording URL">
            <input
              type="url"
              placeholder="https://..."
              value={recording}
              onChange={(e) => setRecording(e.target.value)}
              className="w-full rounded-lg border bg-white px-3.5 py-2.5 text-[13px] outline-none focus:border-[var(--violet)] focus:ring-4 focus:ring-[var(--violet-50)]"
              style={{ borderColor: "var(--border-strong)" }}
            />
            {recording && (
              <a
                href={recording}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-[var(--violet-600)] hover:underline"
              >
                ▶ Open recording
              </a>
            )}
          </Field>

          {/* Conversation history (read-only) */}
          {lead.conversation_history && (
            <Field label="Conversation history">
              <div
                className="rounded-lg border bg-white p-3.5 max-h-[320px] overflow-y-auto"
                style={{ borderColor: "var(--border-strong)" }}
              >
                <pre className="whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--text)] font-sans">
                  {lead.conversation_history}
                </pre>
              </div>
            </Field>
          )}

          {/* Notes */}
          <Field label="Notes">
            <textarea
              rows={6}
              placeholder="Anything worth remembering about this lead. Talking points, objections, next steps."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border bg-white px-3.5 py-2.5 text-[13px] outline-none resize-y focus:border-[var(--violet)] focus:ring-4 focus:ring-[var(--violet-50)]"
              style={{ borderColor: "var(--border-strong)" }}
            />
          </Field>

          {/* Save controls — directly under Notes */}
          <div className="flex items-center gap-3">
            <button
              onClick={save}
              disabled={saving || reasonMissing}
              title={reasonMissing ? "Enter a reason first" : undefined}
              className="rounded-lg text-white font-medium px-5 py-2.5 text-[13px] transition-all disabled:opacity-50 hover:translate-y-[-1px] hover:shadow-lg"
              style={{
                background: "var(--violet)",
                boxShadow: "0 4px 14px -4px rgba(105,56,239,0.45)",
              }}
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button
              onClick={onClose}
              className="rounded-lg border px-4 py-2.5 text-[13px] hover:bg-slate-50"
              style={{ borderColor: "var(--border-strong)" }}
            >
              Close
            </button>
            {savedAt && (
              <span className="text-[12px] text-emerald-700">✓ Saved</span>
            )}

            {isAdmin && onDelete && (
              <button
                onClick={async () => {
                  if (!confirm(`Delete ${lead.full_name || "this lead"}? This cannot be undone.`)) return;
                  await onDelete(lead.id);
                  onClose();
                }}
                className="ml-auto rounded-lg border text-[13px] px-4 py-2.5 transition hover:text-rose-700 hover:border-rose-300 hover:bg-rose-50"
                style={{
                  borderColor: "var(--border-strong)",
                  color: "#9F1239",
                }}
              >
                Delete lead
              </button>
            )}
          </div>
        </div>
      </aside>

      <style>{`
        @keyframes riseRight {
          from { transform: translateX(20px); opacity: 0.6; }
          to { transform: translateX(0); opacity: 1; }
        }
        .rise-right { animation: riseRight 0.22s cubic-bezier(0.2, 0.7, 0.2, 1) both; }
      `}</style>
    </div>,
    document.body
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[10px] uppercase tracking-[0.18em] text-[var(--muted)] mb-1.5">
        {label}
      </span>
      <div>{children}</div>
    </label>
  );
}

function Meta({
  label,
  value,
  link,
  wide,
}: {
  label: string;
  value: string | null | undefined;
  link?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
      <div className="text-[10px] uppercase tracking-[0.18em] text-[var(--muted)] mb-1">
        {label}
      </div>
      <div className="text-[var(--ink)] truncate">
        {value ? (
          link ? (
            <a
              href={value.startsWith("http") ? value : `https://${value}`}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--violet-600)] hover:underline"
            >
              {value}
            </a>
          ) : (
            value
          )
        ) : (
          <span className="text-[var(--border-strong)]"></span>
        )}
      </div>
    </div>
  );
}

function Money({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [focused, setFocused] = useState(false);
  const showDollar = value !== "" || focused;
  return (
    <div className="relative">
      {showDollar && (
        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[13px] text-[var(--muted)] pointer-events-none transition-opacity">
          $
        </span>
      )}
      <input
        type="number"
        step="0.01"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className={`w-full rounded-lg border bg-white py-2.5 text-[13px] tabular outline-none focus:border-[var(--violet)] focus:ring-4 focus:ring-[var(--violet-50)] ${
          showDollar ? "pl-7 pr-3 text-right" : "px-3.5 text-left"
        }`}
        style={{ borderColor: "var(--border)" }}
      />
    </div>
  );
}

function fmtDate(d: string | null) {
  if (!d) return null;
  return new Date(d).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// Date-only value (e.g. "2026-05-05") — format without timezone shift.
function fmtDateOnly(d: string | null) {
  if (!d) return null;
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  if (!y || !m || !day) return d;
  return new Date(y, m - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
