export type AuditCategory = 'FLIGHT' | 'BOOKING' | 'CREW' | 'CAREER';

export type AuditAction =
  | 'FLIGHT_CREATED'
  | 'FLIGHT_EDITED'
  | 'FLIGHT_DELAYED'
  | 'FLIGHT_COMPLETED'
  | 'FLIGHT_CANCELLED'
  | 'FLIGHT_MILESTONE_REMINDER'
  | 'FLIGHT_MILESTONE_CREW_ALERT'
  | 'FLIGHT_MILESTONE_CHECKIN_OPEN'
  | 'FLIGHT_MILESTONE_MISSING_LINK'
  | 'FLIGHT_MILESTONE_LINK_CLOSED'
  | 'FLIGHT_CANCEL_NOTICE_DELETED'
  | 'BOOKING_CREATED'
  | 'BOOKING_CANCELLED'
  | 'BOOKING_HOST_REMOVED'
  | 'CREW_CLAIMED'
  | 'CREW_BACKUP_OVERFLOW'
  | 'CREW_DROPPED'
  | 'CREW_AUTO_PROMOTED'
  | 'CREW_HOST_REMOVED'
  | 'CAREER_PANEL_SETUP'
  | 'CAREER_DEPARTMENT_TOGGLED'
  | 'CAREER_STARTED'
  | 'CAREER_AGREED'
  | 'CAREER_DISAGREED'
  | 'CAREER_CANCELLED'
  | 'CAREER_EXPIRED'
  | 'CAREER_SUBMITTED'
  | 'CAREER_ACCEPTED'
  | 'CAREER_DENIED';

export type AuditDetailValue = string | number | boolean | null;

export interface AuditLogRecord {
  logId: string;
  category: AuditCategory;
  action: AuditAction;
  guildId: string;
  actorId: string | null;
  targetUserId: string | null;
  flightId: string | null;
  appId: string | null;
  summary: string;
  details: Record<string, AuditDetailValue>;
  channelMsgId: string | null;
  createdAt: number;
}

export interface AuditMarkdownAttachment {
  filename: string;
  content: string;
}

export interface AuditLogInput {
  category: AuditCategory;
  action: AuditAction;
  guildId?: string;
  actorId?: string | null;
  targetUserId?: string | null;
  flightId?: string | null;
  appId?: string | null;
  summary: string;
  details?: Record<string, AuditDetailValue | undefined>;
  markdownFile?: AuditMarkdownAttachment | null;
}
