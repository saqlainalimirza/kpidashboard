import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getActiveTenant, ACTIVE_TENANT_COOKIE } from "@/lib/active-tenant";
import { leadMonthUrl } from "@/lib/lead-link";

export const dynamic = "force-dynamic";

// Second half of the lead deep link (see ../page.tsx). Cookies can only be set
// in a route handler, so an admin whose active tenant differs from the lead's
// is sent here: point the session at the lead's tenant, then open the lead.
// Everything is re-derived server-side from the record id; nothing in the URL
// decides which tenant is selected.
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ recordId: string }> }
) {
  const { recordId } = await ctx.params;

  const active = await getActiveTenant();
  if (!active?.isAdmin) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  // User-scoped client: RLS decides what this admin may see.
  const supabase = await createClient();
  const { data: lead } = await supabase
    .from("leads")
    .select("id, client_id, category, date_of_meeting, created_date")
    .eq("airtable_record_id", recordId)
    .maybeSingle();
  if (!lead) {
    return NextResponse.redirect(
      new URL(`/dashboard/lead/${encodeURIComponent(recordId)}`, req.url)
    );
  }

  const res = NextResponse.redirect(new URL(leadMonthUrl(lead), req.url));
  res.cookies.set(ACTIVE_TENANT_COOKIE, lead.client_id, {
    path: "/",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}
