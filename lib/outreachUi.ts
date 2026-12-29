// Small helpers shared by the admin Outreach page and the founder dashboard.

export interface LeadLike {
  lead_status: number | null;
  interest_status: number | null;
  contacted: boolean;
  replied: boolean;
}

// Same wording the database gives founders (see founder_dashboard in
// add-founder-dashboard.sql), plus the two states only the admin sees.
export function leadStatus(l: LeadLike): string {
  if (l.lead_status === -1) return 'Bounced';
  if (!l.contacted) return 'Scheduled';
  switch (l.interest_status) {
    case 4: return 'Closed';
    case 3: return 'Meeting completed';
    case 2: return 'Meeting booked';
    case 1: return 'Interested';
    case -1: return 'Not interested';
    case -2: return 'Wrong contact';
    case -3: return 'Lost';
  }
  if (l.lead_status === -2) return 'Opted out';
  if (l.interest_status === 0) return 'Out of office';
  if (l.replied) return 'Replied';
  return 'Awaiting reply';
}

const GREEN = { bg: '#e6f7ef', fg: '#0c8a5b' };
const PURPLE = { bg: '#eaf2fb', fg: '#1380f0' };
const GREY = { bg: '#eef2f7', fg: '#5b6b82' };
const AMBER = { bg: '#FDF0E4', fg: '#B4650F' };
const RED = { bg: '#FBE9E7', fg: '#C0392B' };

export function statusColors(status: string): { bg: string; fg: string } {
  switch (status) {
    case 'Interested':
    case 'Meeting booked':
    case 'Meeting completed':
    case 'Closed':
      return GREEN;
    case 'Replied':
      return PURPLE;
    case 'Not interested':
    case 'Wrong contact':
    case 'Lost':
    case 'Opted out':
      return AMBER;
    case 'Bounced':
      return RED;
    default:
      return GREY; // Awaiting reply, Out of office, Scheduled
  }
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '—';
  return t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return 'never';
  return t.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export const CAMPAIGN_STATUS: Record<string, string> = {
  '0': 'Draft',
  '1': 'Active',
  '2': 'Paused',
  '3': 'Completed',
  '4': 'Running follow-ups',
  '-99': 'Account suspended',
  '-1': 'Mailboxes unhealthy',
  '-2': 'Bounce protection',
};
