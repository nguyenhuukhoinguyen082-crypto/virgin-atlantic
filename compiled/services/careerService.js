import { DEFAULT_DEPARTMENT_STATES, getDepartment, } from '../config/careerQuestions.js';
const CAREER_PANELS_COLLECTION = 'career_panels';
const CAREER_APPLICATIONS_COLLECTION = 'career_applications';
export const QUESTION_TIMEOUT_SECONDS = 600;
export const DENIAL_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export function evaluateApplicationEligibility(userApps, departmentKey, nowMs = Date.now()) {
    const active = userApps.find((app) => app.status === 'AWAITING_AGREEMENT' || app.status === 'IN_PROGRESS');
    if (active) {
        return { allowed: false, reason: 'ACTIVE_SESSION', existingApp: active };
    }
    const pendingSameDept = userApps.find((app) => app.departmentKey === departmentKey && app.status === 'PENDING_REVIEW');
    if (pendingSameDept) {
        return { allowed: false, reason: 'PENDING_REVIEW', existingApp: pendingSameDept };
    }
    const deniedSameDept = userApps
        .filter((app) => app.departmentKey === departmentKey &&
        app.status === 'DENIED' &&
        typeof app.reviewedAt === 'number')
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
export async function getCareerPanel(db, guildId) {
    const snap = await db.collection(CAREER_PANELS_COLLECTION).doc(guildId).get();
    if (!snap.exists) {
        return null;
    }
    return snap.data();
}
export async function saveCareerPanel(db, guildId, channelId, messageId, departments = { ...DEFAULT_DEPARTMENT_STATES }) {
    const record = {
        guildId,
        channelId,
        messageId,
        departments,
        updatedAt: Date.now(),
    };
    await db.collection(CAREER_PANELS_COLLECTION).doc(guildId).set(record);
    return record;
}
export async function setCareerDepartmentStatus(db, guildId, departmentKey, isOpen) {
    const ref = db.collection(CAREER_PANELS_COLLECTION).doc(guildId);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return null;
        }
        const existing = snap.data();
        const nextDepartments = {
            ...DEFAULT_DEPARTMENT_STATES,
            ...existing.departments,
            [departmentKey]: isOpen,
        };
        const updated = {
            ...existing,
            departments: nextDepartments,
            updatedAt: Date.now(),
        };
        tx.set(ref, updated);
        return updated;
    });
}
export async function getUserCareerApplications(db, userId) {
    const snap = await db
        .collection(CAREER_APPLICATIONS_COLLECTION)
        .where('userId', '==', userId)
        .get();
    return snap.docs.map((d) => d.data());
}
export async function getActiveInProgressApplication(db, userId) {
    const apps = await getUserCareerApplications(db, userId);
    return (apps
        .filter((a) => a.status === 'IN_PROGRESS')
        .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null);
}
export async function getCareerApplication(db, appId) {
    const snap = await db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId).get();
    if (!snap.exists)
        return null;
    return snap.data();
}
export async function updateCareerApplication(db, appId, patch) {
    const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
    await ref.update({
        ...patch,
        updatedAt: Date.now(),
    });
    const snap = await ref.get();
    return snap.exists ? snap.data() : null;
}
export async function createCareerApplication(db, userId, username, guildId, departmentKey) {
    const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc();
    const def = getDepartment(departmentKey);
    const nowMs = Date.now();
    const nowUnix = Math.floor(nowMs / 1000);
    const record = {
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
export async function agreeToCareerApplicationAtomic(db, appId, userId, nowUnix = Math.floor(Date.now() / 1000)) {
    const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return { status: 'INVALID_STATE', app: null };
        }
        const app = snap.data();
        if (app.userId !== userId || app.status !== 'AWAITING_AGREEMENT') {
            return { status: 'INVALID_STATE', app };
        }
        const updated = {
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
export async function disagreeToCareerApplicationAtomic(db, appId, userId) {
    const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return { status: 'INVALID_STATE', app: null };
        }
        const app = snap.data();
        if (app.userId !== userId || app.status !== 'AWAITING_AGREEMENT') {
            return { status: 'INVALID_STATE', app };
        }
        const updated = {
            ...app,
            status: 'DECLINED_AGREEMENT',
            updatedAt: Date.now(),
        };
        tx.set(ref, updated);
        return { status: 'DECLINED', app: updated };
    });
}
export async function cancelCareerApplicationAtomic(db, appId, userId) {
    const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return { status: 'INVALID_STATE', app: null };
        }
        const app = snap.data();
        if (app.userId !== userId ||
            (app.status !== 'AWAITING_AGREEMENT' && app.status !== 'IN_PROGRESS')) {
            return { status: 'INVALID_STATE', app };
        }
        const updated = {
            ...app,
            status: 'EXPIRED',
            reviewReason: 'Cancelled by applicant',
            updatedAt: Date.now(),
        };
        tx.set(ref, updated);
        return { status: 'CANCELLED', app: updated };
    });
}
export async function submitCareerAnswerAtomic(db, appId, userId, answerText, nowUnix = Math.floor(Date.now() / 1000)) {
    const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return { outcome: 'INVALID_STATE', app: null };
        }
        const app = snap.data();
        if (app.userId !== userId || app.status !== 'IN_PROGRESS') {
            return { outcome: 'INVALID_STATE', app };
        }
        if (nowUnix > app.questionExpiresAt) {
            const expiredApp = {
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
        const newAnswer = {
            questionNumber: idx + 1,
            question: questionText,
            answer: answerText,
            answeredAt: nowUnix,
        };
        const nextAnswers = [...app.answers, newAnswer];
        const nextIndex = idx + 1;
        if (nextIndex >= questions.length) {
            const completedApp = {
                ...app,
                answers: nextAnswers,
                status: 'PENDING_REVIEW',
                updatedAt: Date.now(),
            };
            tx.set(ref, completedApp);
            return { outcome: 'COMPLETED', app: completedApp };
        }
        const nextApp = {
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
export async function getInProgressCareerApplications(db) {
    const snap = await db
        .collection(CAREER_APPLICATIONS_COLLECTION)
        .where('status', '==', 'IN_PROGRESS')
        .get();
    return snap.docs.map((d) => d.data());
}
export async function expireCareerApplicationAtomic(db, appId, nowUnix = Math.floor(Date.now() / 1000)) {
    const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return { expired: false, app: null };
        }
        const app = snap.data();
        if (app.status !== 'IN_PROGRESS' || nowUnix <= app.questionExpiresAt) {
            return { expired: false, app };
        }
        const expiredApp = {
            ...app,
            status: 'EXPIRED',
            updatedAt: Date.now(),
        };
        tx.set(ref, expiredApp);
        return { expired: true, app: expiredApp };
    });
}
export async function reviewCareerApplicationAtomic(db, appId, reviewerId, decision, reason, nowMs = Date.now()) {
    const ref = db.collection(CAREER_APPLICATIONS_COLLECTION).doc(appId);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return { status: 'NOT_FOUND', app: null };
        }
        const app = snap.data();
        if (app.status !== 'PENDING_REVIEW') {
            return { status: 'ALREADY_REVIEWED', app };
        }
        const updated = {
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
