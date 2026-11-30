"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  updateDealStage,
  updateDealNotes,
  updateDealOnboarding,
  updateDealStageAndReason,
} from "@/lib/airtable";
import { ONBOARDING_TENANT_SLUG, validateOnboarding } from "@/lib/onboarding";
import { syncCurrentMonth, type MonthSyncSummary } from "@/lib/sync";
import { getActiveTenant } from "@/lib/active-tenant";
import { LeadStatus } from "@/lib/types";

export type SyncMonthResult =
  | { ok: true; summary: MonthSyncSummary }
  | { ok: false; error: string };

// "Sync deals" button — pulls the active client's deals for the month being
// viewed (defaults to the current month) from Airtable and upserts them.
export async function syncActiveClientMonth(
  yyyymm?: string
): Promise<SyncMonthResult> {
  const active = await getActiveTenant();
  if (!active) return { ok: false, error: "Not authenticated." };
  if (!active.clientId) return { ok: false, error: "No client selected." };
  try {
    const summary = await syncCurrentMonth(active.clientId, yyyymm);
    revalidatePath("/dashboard/month");
    revalidatePath("/dashboard");
    return { ok: true, summary };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export type PushStageResult =
  | { ok: true }
  | { ok: false; error: string };

// Called after a dashboard status change is written to Supabase. Mirrors the
// new status back to the deal's Airtable "Pipeline stage" so Airtable stays the
// source of truth. Best-effort: the Supabase write already succeeded, so a
// failure here is surfaced but does not roll anything back.
export async function pushDealStage(
  leadId: string,
  status: LeadStatus,
  // The status the lead held before this change. Supplied by the caller because
  // the dashboard writes Supabase first, so the stored row already holds the new
  // status by the time we get here. Only affects which DQ stage is written.
  previousStatus?: LeadStatus | null
): Promise<PushStageResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  // Look the record id up server-side (don't trust the client for it). RLS
  // ensures the caller can only read leads they have access to.
  const { data: lead, error } = await supabase
    .from("leads")
    .select("airtable_record_id")
    .eq("id", leadId)
    .single();

  if (error) return { ok: false, error: error.message };
  if (!lead?.airtable_record_id) {
    return { ok: false, error: "Lead has no airtable_record_id — nothing to sync." };
  }

  return updateDealStage(lead.airtable_record_id, status, previousStatus);
}

// Set a lead's status AND its disqualification reason in one call. Used when a
// negative status is chosen: the reason is mandatory, so both must land together.
//
// Order matters: Airtable first (stage + reason in ONE patch), Supabase second.
// The Supabase status change fires a trigger that makes n8n write the stage into
// Airtable too; writing Supabase first would let a disqualification reach Airtable
// without its reason if the reason write then failed.
//
// No explicit auth.getUser() here: the proxy already authenticated the request,
// and the leads RLS policies hide every row from an unauthenticated caller, so
// the select below fails for them. That saves a cross-region round trip.
export async function pushDealStatusWithReason(
  leadId: string,
  status: LeadStatus,
  reason: string,
  previousStatus?: LeadStatus | null
): Promise<PushStageResult> {
  const trimmed = reason.trim();
  if (!trimmed) return { ok: false, error: "A reason is required." };

  const supabase = await createClient();
  const { data: lead, error } = await supabase
    .from("leads")
    .select("airtable_record_id")
    .eq("id", leadId)
    .single();
  if (error) return { ok: false, error: error.message };
  if (!lead?.airtable_record_id) {
    return { ok: false, error: "Lead has no airtable_record_id — nothing to sync." };
  }

  const at = await updateDealStageAndReason(
    lead.airtable_record_id,
    status,
    trimmed,
    previousStatus
  );
  if (!at.ok) return at;

  const { data: updated, error: upErr } = await supabase
    .from("leads")
    .update({ status })
    .eq("id", leadId)
    .select("id");
  if (upErr) {
    return { ok: false, error: `Saved to Airtable, but the dashboard copy failed (${upErr.message}).` };
  }
  if (!updated?.length) {
    return { ok: false, error: "Saved to Airtable, but the dashboard copy was not updated (no access)." };
  }
  return { ok: true };
}

// Mirror dashboard-edited notes / recording link back to Airtable so the next
// sync (which pulls Notes + Recordings) doesn't overwrite them.
export async function pushDealNotes(
  leadId: string,
  fields: { notes?: string | null; call_recording_url?: string | null }
): Promise<PushStageResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };

  const { data: lead, error } = await supabase
    .from("leads")
    .select("airtable_record_id")
    .eq("id", leadId)
    .single();

  if (error) return { ok: false, error: error.message };
  if (!lead?.airtable_record_id) {
    return { ok: false, error: "Lead has no airtable_record_id — nothing to sync." };
  }

  return updateDealNotes(lead.airtable_record_id, fields);
}

// Save the 5 onboarding fields (account manager, retainer, pilot amount, pilot
// KPI, proposal link) on a Scaletopia deal. Checked on the server, not just
// hidden in the UI: caller must be an admin and the lead must belong to the
// Scaletopia tenant. Airtable Deals is the source of truth, so it is written
// first; the Supabase copy is only updated if that succeeded.
export async function saveOnboardingFields(
  leadId: string,
  input: Record<string, unknown>
): Promise<PushStageResult> {
  const active = await getActiveTenant();
  if (!active) return { ok: false, error: "Not authenticated." };
  if (!active.isAdmin) return { ok: false, error: "Admins only." };

  const v = validateOnboarding(input);
  if (!v.ok) return v;

  const supabase = await createClient();
  const { data: lead, error } = await supabase
    .from("leads")
    .select("airtable_record_id, client_id")
    .eq("id", leadId)
    .single();
  if (error) return { ok: false, error: error.message };
  if (!lead?.airtable_record_id) {
    return { ok: false, error: "Lead has no airtable_record_id — nothing to sync." };
  }

  const tenant = active.allTenants.find((t) => t.id === lead.client_id);
  if (tenant?.slug !== ONBOARDING_TENANT_SLUG) {
    return { ok: false, error: "Onboarding fields are only for Scaletopia deals." };
  }

  const at = await updateDealOnboarding(lead.airtable_record_id, v.value);
  if (!at.ok) return at;

  const { error: upErr } = await supabase.from("leads").update(v.value).eq("id", leadId);
  if (upErr) {
    return {
      ok: false,
      error: `Saved to Airtable, but the dashboard copy failed (${upErr.message}). It will fix itself on the next sync.`,
    };
  }
  revalidatePath("/dashboard/month");
  revalidatePath("/dashboard/pipeline");
  return { ok: true };
}
