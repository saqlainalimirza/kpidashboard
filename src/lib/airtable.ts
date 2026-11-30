import { LeadStatus } from "./types";
import {
  AIRTABLE_FIELD,
  ONBOARDING_KEYS,
  type OnboardingInput,
} from "./onboarding";

// SERVER-ONLY. Never import into a client component — it uses the Airtable
// secret. Used to write dashboard status changes back to the Airtable Deals
// table so Airtable stays the source of truth (and n8n won't clobber edits).

export const BASE_ID = "appgezzL6Uqr0xgBa";
export const DEALS_TABLE_ID = "tblpcwgO0EguL7K98";
// The Clients table — note there are several client-ish tables in the base;
// this is the one whose DashboardID drives the sync (Deals link to it).
export const CLIENTS_TABLE_ID = "tbl2yIyegDzYARc5X";
const STAGE_FIELD = "Pipeline stage";
const CALL_CANCELLED_FIELD = "Call Cancelled";

// Reverse of STATUS_TO_STAGE: Airtable "Pipeline stage" → Supabase lead_status.
// Stages not listed here (e.g. "Positive Reply", "Maybe") are pre-meeting and
// are intentionally NOT synced as meeting leads.
export const STAGE_TO_STATUS: Record<string, LeadStatus> = {
  "Meeting Booked": "meeting booked",
  Rescheduled: "rescheduled",
  Show: "show",
  "No Show": "no show",
  "Next Stage": "next stage",
  "Proposal Sent": "proposal sent",
  "Verbal Agreement": "verbal agreement",
  Won: "won",
  Lost: "lost",
  "Post Meeting Lost": "post_meeting_lost",
  // Only POST-meeting disqualification reaches the dashboard, labelled
  // "Unqualified". Plain "Disqualified" is the inbox manager's pre-meeting call;
  // like "Maybe" it is deliberately not synced, so clients never see it.
  "Post Meeting Disqualified": "not closed",
  // "Future Potential" is a POST-meeting outcome: the call happened and the lead
  // is worth revisiting. Airtable's older "Future Qualified" is a pre-meeting
  // stage, so it is deliberately not synced (like "Maybe" / "Positive Reply").
  "Future Potential": "future",
  // Client (or Slack "Cancelled" button) marked a booked call cancelled.
  "Post Call Cancellation": "cancelled",
};

// Pull one Deal record straight from Airtable (source of truth).
export async function fetchDeal(recordId: string) {
  const key = process.env.AIRTABLE_API_KEY;
  if (!key) throw new Error("AIRTABLE_API_KEY not set");
  const res = await fetch(
    `https://api.airtable.com/v0/${BASE_ID}/${DEALS_TABLE_ID}/${recordId}`,
    { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" }
  );
  if (!res.ok) {
    throw new Error(`Airtable fetch ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return (await res.json()) as { id: string; fields: Record<string, unknown> };
}

// Airtable lookup fields come back as arrays; scalar fields as-is.
export function first(v: unknown): string | null {
  if (Array.isArray(v)) return v.length ? String(v[0]) : null;
  if (v === undefined || v === null || v === "") return null;
  return String(v);
}

// Supabase lead_status → Airtable "Pipeline stage" single-select option name.
// These MUST match the Airtable choice names exactly or the PATCH is rejected.
const STATUS_TO_STAGE: Record<LeadStatus, string> = {
  "meeting booked": "Meeting Booked",
  rescheduled: "Rescheduled",
  show: "Show",
  "no show": "No Show",
  "not closed": "Post Meeting Disqualified", // UI labels this "Unqualified"
  "next stage": "Next Stage",
  "proposal sent": "Proposal Sent",
  "verbal agreement": "Verbal Agreement",
  won: "Won",
  lost: "Lost",
  post_meeting_lost: "Post Meeting Lost",
  future: "Future Potential",
  cancelled: "Post Call Cancellation",
};

export type AirtableWriteResult =
  | { ok: true }
  | { ok: false; error: string };

// Patch arbitrary fields on a Deal.
async function patchDeal(
  airtableRecordId: string,
  fields: Record<string, unknown>
): Promise<AirtableWriteResult> {
  const key = process.env.AIRTABLE_API_KEY;
  if (!key) return { ok: false, error: "AIRTABLE_API_KEY not set" };
  if (!Object.keys(fields).length) return { ok: true };

  const res = await fetch(
    `https://api.airtable.com/v0/${BASE_ID}/${DEALS_TABLE_ID}/${airtableRecordId}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ fields }),
    }
  );

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return { ok: false, error: `Airtable ${res.status}: ${text.slice(0, 200)}` };
  }
  return { ok: true };
}

// Anything a client marks Unqualified in the dashboard is written as "Post Meeting
// Disqualified". Plain "Disqualified" is reserved for the inbox manager's
// pre-meeting call, and the sync no longer pulls it into the dashboard, so
// writing it here would make the lead vanish on the next sync.
export async function updateDealStage(
  airtableRecordId: string,
  status: LeadStatus,
  // Stage no longer depends on it; only used to clear "Call Cancelled".
  _previousStatus?: LeadStatus | null
): Promise<AirtableWriteResult> {
  const stage = STATUS_TO_STAGE[status];
  if (!stage) return { ok: false, error: `No Airtable stage mapped for "${status}"` };
  const fields: Record<string, unknown> = { [STAGE_FIELD]: stage };
  // Cancelled also ticks the Deal's "Call Cancelled" checkbox (same as the
  // Slack Cancelled button). Moving a cancelled lead to any other status
  // clears it again; other transitions leave the checkbox untouched.
  if (status === "cancelled") fields[CALL_CANCELLED_FIELD] = true;
  else if (_previousStatus === "cancelled") fields[CALL_CANCELLED_FIELD] = false;
  return patchDeal(airtableRecordId, fields);
}

// Stage + disqualification reason in ONE Airtable PATCH. A single-record PATCH
// is all-or-nothing, so a disqualification can never land without its reason,
// and it costs one round trip instead of two.
export async function updateDealStageAndReason(
  airtableRecordId: string,
  status: LeadStatus,
  reason: string,
  previousStatus?: LeadStatus | null
): Promise<AirtableWriteResult> {
  const stage = STATUS_TO_STAGE[status];
  if (!stage) return { ok: false, error: `No Airtable stage mapped for "${status}"` };
  const fields: Record<string, unknown> = {
    [STAGE_FIELD]: stage,
    "Not closed-reason-feedback": reason,
  };
  if (status === "cancelled") fields[CALL_CANCELLED_FIELD] = true;
  else if (previousStatus === "cancelled") fields[CALL_CANCELLED_FIELD] = false;
  return patchDeal(airtableRecordId, fields);
}

// Write a newly-created Supabase client id into the matching Airtable Clients
// record's DashboardID. That field is what links Deals to a dashboard tenant —
// without it, a client's deals never sync. Matched on exact "Client Name".
export async function linkClientDashboardId(
  clientName: string,
  uuid: string
): Promise<AirtableWriteResult & { recordId?: string }> {
  const key = process.env.AIRTABLE_API_KEY;
  if (!key) return { ok: false, error: "AIRTABLE_API_KEY not set" };

  const escaped = clientName.replace(/'/g, "\\'");
  const url = new URL(`https://api.airtable.com/v0/${BASE_ID}/${CLIENTS_TABLE_ID}`);
  url.searchParams.set("filterByFormula", `{Client Name}='${escaped}'`);
  url.searchParams.set("maxRecords", "1");

  const findRes = await fetch(url, {
    headers: { Authorization: `Bearer ${key}` },
    cache: "no-store",
  });
  if (!findRes.ok) {
    return { ok: false, error: `Airtable lookup ${findRes.status}` };
  }
  const found = (await findRes.json()) as { records?: { id: string }[] };
  const recordId = found.records?.[0]?.id;
  if (!recordId) {
    return { ok: false, error: `No Airtable client named "${clientName}"` };
  }

  const res = await fetch(
    `https://api.airtable.com/v0/${BASE_ID}/${CLIENTS_TABLE_ID}/${recordId}`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { DashboardID: uuid } }),
    }
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return { ok: false, error: `Airtable ${res.status}: ${text.slice(0, 200)}` };
  }
  return { ok: true, recordId };
}

// Mirror dashboard-edited post-meeting fields back to Airtable, so the sync
// (which pulls Notes/Recordings) never overwrites what a client typed here.
export async function updateDealNotes(
  airtableRecordId: string,
  fields: {
    notes?: string | null;
    call_recording_url?: string | null;
    closed_date?: string | null;
    dq_reason?: string | null;
  }
): Promise<AirtableWriteResult> {
  const patch: Record<string, unknown> = {};
  // Disqualification reason lives in the existing "Not closed-reason-feedback"
  // field on Deals — the same place the team already records why a lead did not
  // close. No new field; Airtable stays the source of truth.
  if (fields.dq_reason !== undefined)
    patch["Not closed-reason-feedback"] = fields.dq_reason ?? "";
  if (fields.closed_date !== undefined) patch["Closed date"] = fields.closed_date ?? null;
  if (fields.notes !== undefined) patch["Notes"] = fields.notes ?? "";
  // Recording links live in "Meeting URL" — must match what the sync reads,
  // or a write-back would be invisible and then overwritten on the next pull.
  if (fields.call_recording_url !== undefined)
    patch["Meeting URL"] = fields.call_recording_url ?? "";
  return patchDeal(airtableRecordId, patch);
}

// Write onboarding fields to a Deal (only the keys present in `value`). It must
// already have passed validateOnboarding (account manager in ACCOUNT_MANAGERS, numbers or null, link
// http(s)). null clears a field in Airtable (single select and URL included).
export async function updateDealOnboarding(
  airtableRecordId: string,
  value: Partial<OnboardingInput>
): Promise<AirtableWriteResult> {
  const patch: Record<string, unknown> = {};
  for (const k of ONBOARDING_KEYS) if (k in value) patch[AIRTABLE_FIELD[k]] = value[k] ?? null;
  return patchDeal(airtableRecordId, patch);
}

// --- Clients table -------------------------------------------------------

export type AirtableClient = {
  recordId: string;
  name: string;
  dashboardId: string | null;
  accountManager: string | null;
  website: string | null;
  contactEmail: string | null;
  status: string | null;
};

// Every row of the Airtable Clients table. Small table (~50 rows), so one
// unfiltered pass is cheaper than filtering per client.
export async function fetchAirtableClients(): Promise<AirtableClient[]> {
  const key = process.env.AIRTABLE_API_KEY;
  if (!key) throw new Error("AIRTABLE_API_KEY not set");

  const out: AirtableClient[] = [];
  let offset: string | undefined;
  do {
    const url = new URL(`https://api.airtable.com/v0/${BASE_ID}/${CLIENTS_TABLE_ID}`);
    url.searchParams.set("pageSize", "100");
    if (offset) url.searchParams.set("offset", offset);
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Airtable clients ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    const json = (await res.json()) as {
      records: { id: string; fields: Record<string, unknown> }[];
      offset?: string;
    };
    for (const r of json.records) {
      const f = r.fields;
      out.push({
        recordId: r.id,
        name: (first(f["Client Name"]) ?? "").trim(),
        dashboardId: first(f["DashboardID"]),
        // "Account Manager" is a multi-select; first() takes the first choice.
        accountManager: first(f["Account Manager"]),
        website: first(f["Website"]),
        contactEmail: first(f["Client's Email"]),
        status: first(f["Client Status"]),
      });
    }
    offset = json.offset;
  } while (offset);
  return out;
}

// Push a dashboard-side account manager change back to Airtable, so the two
// never disagree (same write-back rule as deal status).
export async function updateClientAccountManager(
  airtableRecordId: string,
  accountManager: string | null
): Promise<AirtableWriteResult> {
  const key = process.env.AIRTABLE_API_KEY;
  if (!key) return { ok: false, error: "AIRTABLE_API_KEY not set" };
  const res = await fetch(
    `https://api.airtable.com/v0/${BASE_ID}/${CLIENTS_TABLE_ID}/${airtableRecordId}`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      // Multi-select: an empty array clears it.
      body: JSON.stringify({
        fields: { "Account Manager": accountManager ? [accountManager] : [] },
      }),
    }
  );
  if (!res.ok) {
    return { ok: false, error: `Airtable ${res.status}: ${(await res.text()).slice(0, 200)}` };
  }
  return { ok: true };
}
