import { Lead } from "./types";

export type KpiSummary = {
  meetingsBooked: number;
  upcomingMeetings: number;
  shows: number;
  noShows: number;
  notClosed: number;
  nextStageOrBeyond: number;
  proposalsSent: number;
  won: number;
  closingRate: number;
  proposalsActive: number;
  bookedToProposal: number;
  newClients: number;
  totalMrr: number;
  avgMrr: number;
  totalUpfront: number;
};

export function computeKpis(leads: Lead[], now = new Date()): KpiSummary {
  // "Booked" = every lead EXCEPT normal "lost", which died before a meeting
  // happened; "cancelled" never took place either. "post_meeting_lost" and "future" both follow a real meeting
  // (lost afterwards / worth revisiting later), so they still count as booked.
  const total = leads.filter((l) => l.status !== "lost" && l.status !== "cancelled").length;
  const upcoming = leads.filter(
    (l) =>
      l.status === "meeting booked" &&
      l.date_of_meeting &&
      new Date(l.date_of_meeting) > now
  ).length;
  // Anyone who actually showed up to a call. "post_meeting_lost" and "future"
  // count here — both follow a meeting that happened (lost afterwards / worth
  // revisiting). Normal "lost" does NOT: it never became a real meeting.
  const shows = leads.filter((l) =>
    ["show", "not closed", "next stage", "proposal sent", "verbal agreement", "won", "post_meeting_lost", "future"].includes(l.status)
  ).length;
  const noShows = leads.filter((l) => l.status === "no show").length;
  // "not closed" is the DB value; UI labels it "Unqualified".
  const notClosed = leads.filter((l) => l.status === "not closed").length;
  // Proposals: anyone who got a proposal.
  const proposalsSent = leads.filter((l) =>
    ["proposal sent", "verbal agreement", "won"].includes(l.status)
  ).length;
  const won = leads.filter((l) => l.status === "won").length;
  // Reached "next stage" or beyond.
  const nextStageOrBeyond = leads.filter((l) =>
    ["next stage", "proposal sent", "verbal agreement", "won"].includes(l.status)
  ).length;
  // Active proposals = proposal sent and not yet decided.
  const proposalsActive = leads.filter((l) => l.status === "proposal sent").length;

  const closingRate = proposalsSent ? won / proposalsSent : 0;
  const bookedToProposal = total ? proposalsSent / total : 0;

  const wonLeads = leads.filter((l) => l.status === "won");
  const totalMrr = wonLeads.reduce((s, l) => s + Number(l.mrr_collected || 0), 0);
  const totalUpfront = wonLeads.reduce(
    (s, l) => s + Number(l.upfront_collected || 0),
    0
  );
  const avgMrr = wonLeads.length ? totalMrr / wonLeads.length : 0;

  return {
    meetingsBooked: total,
    upcomingMeetings: upcoming,
    shows,
    noShows,
    notClosed,
    nextStageOrBeyond,
    proposalsSent,
    won,
    closingRate,
    proposalsActive,
    bookedToProposal,
    newClients: won,
    totalMrr,
    avgMrr,
    totalUpfront,
  };
}

export function fmtPct(v: number) {
  return `${(v * 100).toFixed(1)}%`;
}
export function fmtMoney(v: number) {
  return `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
