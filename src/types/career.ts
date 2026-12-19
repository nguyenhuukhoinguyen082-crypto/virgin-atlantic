export type DepartmentKey =
  | 'flight_deck'
  | 'cabin_crew'
  | 'ground_crew'
  | 'flight_operator'
  | 'media_team'
  | 'human_resources'
  | 'public_relations';

export type CareerAppStatus =
  | 'AWAITING_AGREEMENT'
  | 'IN_PROGRESS'
  | 'DECLINED_AGREEMENT'
  | 'EXPIRED'
  | 'PENDING_REVIEW'
  | 'ACCEPTED'
  | 'DENIED';

export interface CareerAnswer {
  questionNumber: number;
  question: string;
  answer: string;
  answeredAt: number;
}

export interface CareerPanelRecord {
  guildId: string;
  channelId: string;
  messageId: string;
  departments: Record<DepartmentKey, boolean>;
  updatedAt: number;
}

export interface CareerApplicationRecord {
  appId: string;
  userId: string;
  username: string;
  guildId: string;
  departmentKey: DepartmentKey;
  departmentName: string;
  status: CareerAppStatus;
  currentQuestionIndex: number;
  questionStartedAt: number;
  questionExpiresAt: number;
  answers: CareerAnswer[];
  dmChannelId: string | null;
  lastQuestionMsgId: string | null;
  reviewChannelId: string | null;
  reviewMessageId: string | null;
  reviewThreadId: string | null;
  reviewedBy: string | null;
  reviewReason: string | null;
  reviewedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface DepartmentDefinition {
  key: DepartmentKey;
  name: string;
  hubHeading: string;
  hubDescription: string;
  group: 'flight_staff' | 'server_ops';
  defaultOpen: boolean;
  questions: readonly string[];
}
