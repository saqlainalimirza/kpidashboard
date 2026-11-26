// Where a lead deep link lands: the month view, with the drawer open.
export function leadMonthUrl(lead: {
  id: string;
  category: string | null;
  date_of_meeting: string | null;
  created_date: string | null;
}): string {
  // The month view is filtered by date_of_meeting, so open the month the lead
  // actually appears in. Fall back to created_date for leads with no meeting.
  const anchor = lead.date_of_meeting ?? lead.created_date;
  const d = anchor ? new Date(anchor) : new Date();
  const y = d.getFullYear();
  const m = d.getMonth() + 1;

  // Meetings and positive replies live on separate tabs; land on the one that
  // actually contains this lead, or the drawer silently won't open.
  const tab = lead.category === "pr" ? "&tab=pr" : "";
  return `/dashboard/month?y=${y}&m=${m}${tab}&lead=${lead.id}`;
}
