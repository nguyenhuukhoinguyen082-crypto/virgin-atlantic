import type { Firestore } from 'firebase-admin/firestore';
import {
  DEFAULT_DEPARTMENT_STATES,
  getDepartment,
} from '../config/careerQuestions.js';
import type {
  CareerAnswer,
  CareerApplicationRecord,
  CareerPanelRecord,
  DepartmentKey,
} from '../types/career.js';

const CAREER_PANELS_COLLECTION = 'career_panels';
const CAREER_APPLICATIONS_COLLECTION = 'career_applications';

export const QUESTION_TIMEOUT_SECONDS = 600;
export const DENIAL_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export type EligibilityResult =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'ACTIVE_SESSION' | 'PENDING_REVIEW' | 'COOLDOWN';
      existingApp: CareerApplicationRecord;
      retryAtUnix?: number;
    };

export function evaluateApplicationEligibility(
  userApps: readonly CareerApplicationRecord[],
  departmentKey: DepartmentKey,
  nowMs: number = Date.now(),
): EligibilityResult {
  const active = userApps.find(
    (app) => app.status === 'AWAITING_AGREEMENT' || app.status === 'IN_PROGRESS',
  );
  if (active) {
    return { allowed: false, reason: 'ACTIVE_SESSION', existingApp: active };
  }

  const pendingSameDept = userApps.find(
    (app) => app.departmentKey === departmentKey && app.status === 'PENDING_REVIEW',
  );
  if (pendingSameDept) {
    return { allowed: false, reason: 'PENDING_REVIEW', existingApp: pendingSameDept };
  }

  const deniedSameDept = userApps
    .filter(
      (app) =>
        app.departmentKey === departmentKey &&
        app.status === 'DENIED' &&
        typeof app.reviewedAt === 'number',
    )
    .sort((a, b) => (b.reviewedAt ?? 0) - (a.reviewedAt ?? 0))[0];

  if (deniedSameDept && deniedSameDept.reviewedAt) {
    const unlockAtMs = deniedSameDept.reviewedAt + DENIAL_COOLDOWN_MS;
    if (nowMs < unlockAtMs) {
      return {
        allowed: false,
        reason: 'COOLDOWN',
        existingApp: deniedSameDept,
        retryAtUnix: Math.ceil(unlockAtMs / 1000),
      };
    }
  }

  return { allowed: true };
}

export async function getCareerPanel(
  db: Firestore,
  guildId: string,
): Promise<CareerPanelRecord | null> {
  const snap = await db.collection(CAREER_PANELS_COLLECTION).doc(guildId).get();
  if (!snap.exists) {
    return null;
  }
  return snap.data() as CareerPanelRecord;
}

export async function saveCareerPanel(
  db: Firestore,
  guildId: string,
  channelId: string,
  messageId: string,
  departments: Record<DepartmentKey, boolean> = { ...DEFAULT_DEPARTMENT_STATES },
): Promise<CareerPanelRecord> {
  const record: CareerPanelRecord = {
    guildId,
    channelId,
    messageId,
    departments,
    updatedAt: Date.now(),
  };
  await db.collection(CAREER_PANELS_COLLECTION).doc(guildId).set(record);
  return record;
}

export async function setCareerDepartmentStatus(
  db: Firestore,
  guildId: string,
  departmentKey: DepartmentKey,
  isOpen: boolean,
): Promise<CareerPanelRecord | null> {
  const ref = db.collection(CAREER_PANELS_COLLECTION).doc(guildId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      return null;
    }
    const existing = snap.data() as CareerPanelRecord;
    const nextDepartments: Record<DepartmentKey, boolean> = {
      ...DEFAULT_DEPARTMENT_STATES,
      ...existing.departments,
      [departmentKey]: isOpen,
    };
    const updated: CareerPanelRecord = {
      ...existing,
      departments: nextDepartments,
      updatedAt: Date.now(),
    };
    tx.set(ref, updated);
    return updated;
  });
}

export async function getUserCareerApplications(
  db: Firestore,
  userId: string,
): Promise<CareerApplicationRecord[]> {
  const snap = await db
    .collection(CAREER_APPLICATIONS_COLLECTION)
    .where('userId', '==', userId)
    .get();
  return snap.docs.map((d) => d.data() as CareerApplicationRecord);
}

export async function getActiveInProgressApplication(
  db: Firestore,
  userId: string,
): Promise<CareerApplicationRecord | null> {
  const apps = await getUserCareerApplications(db, userId);
  return (
    apps
      .filter((a) => a.status === 'IN_PROGRESS')
      .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null
  );
}

export async function getCareerApplication(
  db: Firestore,
  appId: string,
): Promise<CareerApplicationRecord | null> {
  const snap = await db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId).get();
  if (!snap.exists) return null;
  return snap.data() as CareerApplicationRecord;
}

export async function updateCareerApplication(
  db: Firestore,
  appId: string,
  patch: Partial<Omit<CareerApplicationRecord, 'appId' | 'createdAt'>>,
): Promise<CareerApplicationRecord | null> {
  const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
  await ref.update({
    ...patch,
    updatedAt: Date.now(),
  });
  const snap = await ref.get();
  return snap.exists ? (snap.data() as CareerApplicationRecord) : null;
}

export async function createCareerApplication(
  db: Firestore,
  userId: string,
  username: string,
  guildId: string,
  departmentKey: DepartmentKey,
): Promise<CareerApplicationRecord> {
  const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc();
  const def = getDepartment(departmentKey);
  const nowMs = Date.now();
  const nowUnix = Math.floor(nowMs / 1000);

  const record: CareerApplicationRecord = {
    appId: ref.id,
    userId,
    username,
    guildId,
    departmentKey,
    departmentName: def.name,
    status: 'AWAITING_AGREEMENT',
    currentQuestionIndex: 0,
    questionStartedAt: nowUnix,
    questionExpiresAt: nowUnix + QUESTION_TIMEOUT_SECONDS,
    answers: [],
    dmChannelId: null,
    lastQuestionMsgId: null,
    reviewChannelId: null,
    reviewMessageId: null,
    reviewThreadId: null,
    reviewedBy: null,
    reviewReason: null,
    reviewedAt: null,
    createdAt: nowMs,
    updatedAt: nowMs,
  };

  await ref.set(record);
  return record;
}

export async function agreeToCareerApplicationAtomic(
  db: Firestore,
  appId: string,
  userId: string,
  nowUnix: number = Math.floor(Date.now() / 1000),
): Promise<{ status: 'STARTED' | 'INVALID_STATE'; app: CareerApplicationRecord | null }> {
  const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      return { status: 'INVALID_STATE', app: null };
    }
    const app = snap.data() as CareerApplicationRecord;
    if (app.userId !== userId || app.status !== 'AWAITING_AGREEMENT') {
      return { status: 'INVALID_STATE', app };
    }
    const updated: CareerApplicationRecord = {
      ...app,
      status: 'IN_PROGRESS',
      currentQuestionIndex: 0,
      questionStartedAt: nowUnix,
      questionExpiresAt: nowUnix + QUESTION_TIMEOUT_SECONDS,
      updatedAt: Date.now(),
    };
    tx.set(ref, updated);
    return { status: 'STARTED', app: updated };
  });
}

export async function disagreeToCareerApplicationAtomic(
  db: Firestore,
  appId: string,
  userId: string,
): Promise<{ status: 'DECLINED' | 'INVALID_STATE'; app: CareerApplicationRecord | null }> {
  const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      return { status: 'INVALID_STATE', app: null };
    }
    const app = snap.data() as CareerApplicationRecord;
    if (app.userId !== userId || app.status !== 'AWAITING_AGREEMENT') {
      return { status: 'INVALID_STATE', app };
    }
    const updated: CareerApplicationRecord = {
      ...app,
      status: 'DECLINED_AGREEMENT',
      updatedAt: Date.now(),
    };
    tx.set(ref, updated);
    return { status: 'DECLINED', app: updated };
  });
}

export async function cancelCareerApplicationAtomic(
  db: Firestore,
  appId: string,
  userId: string,
): Promise<{ status: 'CANCELLED' | 'INVALID_STATE'; app: CareerApplicationRecord | null }> {
  const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      return { status: 'INVALID_STATE', app: null };
    }
    const app = snap.data() as CareerApplicationRecord;
    if (
      app.userId !== userId ||
      (app.status !== 'AWAITING_AGREEMENT' && app.status !== 'IN_PROGRESS')
    ) {
      return { status: 'INVALID_STATE', app };
    }
    const updated: CareerApplicationRecord = {
      ...app,
      status: 'EXPIRED',
      reviewReason: 'Cancelled by applicant',
      updatedAt: Date.now(),
    };
    tx.set(ref, updated);
    return { status: 'CANCELLED', app: updated };
  });
}

export type AnswerSubmitOutcome =
  | { outcome: 'INVALID_STATE'; app: CareerApplicationRecord | null }
  | { outcome: 'EXPIRED'; app: CareerApplicationRecord }
  | { outcome: 'NEXT_QUESTION'; app: CareerApplicationRecord }
  | { outcome: 'COMPLETED'; app: CareerApplicationRecord };

export async function submitCareerAnswerAtomic(
  db: Firestore,
  appId: string,
  userId: string,
  answerText: string,
  nowUnix: number = Math.floor(Date.now() / 1000),
): Promise<AnswerSubmitOutcome> {
  const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      return { outcome: 'INVALID_STATE', app: null };
    }
    const app = snap.data() as CareerApplicationRecord;
    if (app.userId !== userId || app.status !== 'IN_PROGRESS') {
      return { outcome: 'INVALID_STATE', app };
    }

    if (nowUnix > app.questionExpiresAt) {
      const expiredApp: CareerApplicationRecord = {
        ...app,
        status: 'EXPIRED',
        updatedAt: Date.now(),
      };
      tx.set(ref, expiredApp);
      return { outcome: 'EXPIRED', app: expiredApp };
    }

    const questions = getDepartment(app.departmentKey).questions;
    const idx = app.currentQuestionIndex;
    const questionText = questions[idx] ?? `Question ${idx + 1}`;
    const newAnswer: CareerAnswer = {
      questionNumber: idx + 1,
      question: questionText,
      answer: answerText,
      answeredAt: nowUnix,
    };
    const nextAnswers = [...app.answers, newAnswer];
    const nextIndex = idx + 1;

    if (nextIndex >= questions.length) {
      const completedApp: CareerApplicationRecord = {
        ...app,
        answers: nextAnswers,
        status: 'PENDING_REVIEW',
        updatedAt: Date.now(),
      };
      tx.set(ref, completedApp);
      return { outcome: 'COMPLETED', app: completedApp };
    }

    const nextApp: CareerApplicationRecord = {
      ...app,
      answers: nextAnswers,
      currentQuestionIndex: nextIndex,
      questionStartedAt: nowUnix,
      questionExpiresAt: nowUnix + QUESTION_TIMEOUT_SECONDS,
      updatedAt: Date.now(),
    };
    tx.set(ref, nextApp);
    return { outcome: 'NEXT_QUESTION', app: nextApp };
  });
}

export async function getInProgressCareerApplications(
  db: Firestore,
): Promise<CareerApplicationRecord[]> {
  const snap = await db
    .collection(CAREER_APPLICATIONS_COLLECTION)
    .where('status', '==', 'IN_PROGRESS')
    .get();
  return snap.docs.map((d) => d.data() as CareerApplicationRecord);
}

export async function expireCareerApplicationAtomic(
  db: Firestore,
  appId: string,
  nowUnix: number = Math.floor(Date.now() / 1000),
): Promise<{ expired: boolean; app: CareerApplicationRecord | null }> {
  const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      return { expired: false, app: null };
    }
    const app = snap.data() as CareerApplicationRecord;
    if (app.status !== 'IN_PROGRESS' || nowUnix <= app.questionExpiresAt) {
      return { expired: false, app };
    }
    const expiredApp: CareerApplicationRecord = {
      ...app,
      status: 'EXPIRED',
      updatedAt: Date.now(),
    };
    tx.set(ref, expiredApp);
    return { expired: true, app: expiredApp };
  });
}

export async function reviewCareerApplicationAtomic(
  db: Firestore,
  appId: string,
  reviewerId: string,
  decision: 'ACCEPTED' | 'DENIED',
  reason: string,
  nowMs: number = Date.now(),
): Promise<{ status: 'REVIEWED' | 'ALREADY_REVIEWED' | 'NOT_FOUND'; app: CareerApplicationRecord | null }> {
  const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      return { status: 'NOT_FOUND', app: null };
    }
    const app = snap.data() as CareerApplicationRecord;
    if (app.status !== 'PENDING_REVIEW') {
      return { status: 'ALREADY_REVIEWED', app };
    }
    const updated: CareerApplicationRecord = {
      ...app,
      status: decision,
      reviewedBy: reviewerId,
      reviewReason: reason,
      reviewedAt: nowMs,
      updatedAt: nowMs,
    };
    tx.set(ref, updated);
    return { status: 'REVIEWED', app: updated };
  });
}
