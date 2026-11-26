// Onboarding fields Aaman (sales) fills on a Scaletopia deal. They live on the
// Airtable Deals table; the n8n "Onboarding auto-start" workflow reads them when
// a contract is signed. Pure module (no server imports) so the drawer, the
// server action and the offline tests can all share it.

// Must match the options of Deals "Responsible Account Manager" (single select)
// in Airtable exactly, or the PATCH is rejected. Add a name here only after it
// exists in Airtable and in the n8n role map (onboarding_people).
export const ACCOUNT_MANAGERS = ["Aaman", "Khizar"] as const;
export type AccountManager = (typeof ACCOUNT_MANAGERS)[number];

// Only this tenant (Scaletopia's own sales pipeline) gets the Onboarding block.
export const ONBOARDING_TENANT_SLUG = "scaletopia";

export type OnboardingInput = {
  responsible_account_manager: string | null;
  retainer: number | null;
  pilot_amount: number | null;
  pilot_kpi_qualified_shows: number | null;
  proposal_link: string | null;
};

export const ONBOARDING_KEYS = [
  "responsible_account_manager",
  "retainer",
  "pilot_amount",
  "pilot_kpi_qualified_shows",
  "proposal_link",
] as const;

// Airtable Deals field names (exact; see agents/CONTRACT.md).
export const AIRTABLE_FIELD: Record<keyof OnboardingInput, string> = {
  responsible_account_manager: "Responsible Account Manager",
  retainer: "Retainer",
  pilot_amount: "Pilot Amount",
  pilot_kpi_qualified_shows: "Pilot KPI - Qualified Shows",
  proposal_link: "Proposal Link",
};

export type OnboardingResult =
  | { ok: true; value: OnboardingInput }
  | { ok: false; error: string };

function money(v: unknown, label: string): { ok: true; v: number | null } | { ok: false; error: string } {
  if (v === null || v === undefined || v === "") return { ok: true, v: null };
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    return { ok: false, error: `${label} must be a number of 0 or more, or empty.` };
  }
  return { ok: true, v: Math.round(v * 100) / 100 };
}

// Validate a full set of the 5 fields. Every key must be present (null = blank),
// so a save always writes all 5 and the dashboard row can never half-update.
export function validateOnboarding(input: Record<string, unknown>): OnboardingResult {
  const unknown = Object.keys(input).filter(
    (k) => !(ONBOARDING_KEYS as readonly string[]).includes(k)
  );
  if (unknown.length) return { ok: false, error: `Unknown field: ${unknown.join(", ")}` };

  const am = input.responsible_account_manager;
  let manager: string | null = null;
  if (am !== null && am !== undefined && am !== "") {
    if (typeof am !== "string" || !(ACCOUNT_MANAGERS as readonly string[]).includes(am)) {
      return {
        ok: false,
        error: `Account manager must be one of: ${ACCOUNT_MANAGERS.join(", ")}.`,
      };
    }
    manager = am;
  }

  const retainer = money(input.retainer, "Retainer");
  if (!retainer.ok) return retainer;
  const pilot = money(input.pilot_amount, "Pilot amount");
  if (!pilot.ok) return pilot;

  const kpiRaw = input.pilot_kpi_qualified_shows;
  let kpi: number | null = null;
  if (kpiRaw !== null && kpiRaw !== undefined && kpiRaw !== "") {
    if (typeof kpiRaw !== "number" || !Number.isInteger(kpiRaw) || kpiRaw < 0) {
      return { ok: false, error: "Pilot KPI must be a whole number of 0 or more, or empty." };
    }
    kpi = kpiRaw;
  }

  const linkRaw = input.proposal_link;
  let link: string | null = null;
  if (linkRaw !== null && linkRaw !== undefined && linkRaw !== "") {
    if (typeof linkRaw !== "string") return { ok: false, error: "Proposal link must be text." };
    const t = linkRaw.trim();
    if (t) {
      let u: URL;
      try {
        u = new URL(t);
      } catch {
        return { ok: false, error: "Proposal link must start with http:// or https://" };
      }
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        return { ok: false, error: "Proposal link must start with http:// or https://" };
      }
      link = t;
    }
  }

  return {
    ok: true,
    value: {
      responsible_account_manager: manager,
      retainer: retainer.v,
      pilot_amount: pilot.v,
      pilot_kpi_qualified_shows: kpi,
      proposal_link: link,
    },
  };
}

// Which required fields are still blank. Required: account manager, retainer,
// pilot amount, pilot KPI. The proposal link is optional. A value of 0 counts
// as filled (a deal can have no pilot fee).
export function onboardingMissing(v: Partial<OnboardingInput>): string[] {
  const missing: string[] = [];
  if (!v.responsible_account_manager) missing.push("account manager");
  if (v.retainer === null || v.retainer === undefined) missing.push("retainer");
  if (v.pilot_amount === null || v.pilot_amount === undefined) missing.push("pilot amount");
  if (v.pilot_kpi_qualified_shows === null || v.pilot_kpi_qualified_shows === undefined)
    missing.push("pilot KPI");
  return missing;
}

export function readyLine(v: Partial<OnboardingInput>): string {
  const m = onboardingMissing(v);
  return m.length ? `Missing: ${m.join(", ")}` : "Ready to onboard: yes";
}

// Remove the onboarding fields from leads before they are handed to the page.
// RLS lets any user of the tenant read every column, and the page would
// otherwise serialise these values to their browser even though the drawer
// hides them. Call with show = (admin on the Scaletopia tenant).
export function withoutOnboarding<T extends object>(leads: T[], show: boolean): T[] {
  if (show) return leads;
  return leads.map((l) => {
    const copy = { ...(l as Record<string, unknown>) };
    for (const k of ONBOARDING_KEYS) delete copy[k];
    return copy as T;
  });
}
