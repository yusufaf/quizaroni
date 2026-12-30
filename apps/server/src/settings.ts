import { randomBytes } from 'node:crypto';
import {
    type AssignmentStudySettings,
    DEFAULT_ASSIGNMENT_SETTINGS,
    resolveAssignmentSettings,
} from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import type { Db } from './db';
import { instanceSettings } from './db/schema';

export const SETTING = {
    registrationMode: 'registration_mode',
    teacherPolicy: 'teacher_policy',
    publicUrl: 'public_url',
    setupCompletedAt: 'setup_completed_at',
    authSecret: 'auth_secret',
    // JSON, partial: what a new assignment gets for fields its teacher leaves
    // out (#280). No admin UI sets it yet (#285).
    assignmentDefaults: 'assignment_defaults',
    // JSON: the organization name and logo (branding/branding.ts).
    branding: 'branding',
} as const;

export type SettingName = keyof typeof SETTING;
export type SettingKey = (typeof SETTING)[SettingName];

export function getSetting(
    db: Pick<Db, 'select'>,
    key: SettingKey
): string | undefined {
    return db
        .select({ value: instanceSettings.value })
        .from(instanceSettings)
        .where(eq(instanceSettings.key, key))
        .get()?.value;
}

// Unreadable JSON or fields are ignored, never fatal.
export function getAssignmentDefaults(
    db: Pick<Db, 'select'>
): AssignmentStudySettings {
    const raw = getSetting(db, SETTING.assignmentDefaults);
    let parsed: unknown;
    if (raw !== undefined) {
        try {
            parsed = JSON.parse(raw);
        } catch {
            parsed = undefined;
        }
    }
    return resolveAssignmentSettings(DEFAULT_ASSIGNMENT_SETTINGS, parsed);
}

// A plain insert, not an upsert: the primary key keeps settings such as
// setup_completed_at write-once.
export function insertSettings(
    tx: Pick<Db, 'insert'>,
    entries: Partial<Record<SettingName, string>>,
    now: Date
): void {
    const rows = Object.entries(entries).flatMap(([name, value]) =>
        value === undefined
            ? []
            : [{ key: SETTING[name as SettingName], value, updatedAt: now }]
    );
    if (rows.length > 0) tx.insert(instanceSettings).values(rows).run();
}

// For settings an admin can change after setup.
export function putSetting(
    tx: Pick<Db, 'insert'>,
    key: SettingKey,
    value: string,
    now: Date
): void {
    tx.insert(instanceSettings)
        .values({ key, value, updatedAt: now })
        .onConflictDoUpdate({
            target: instanceSettings.key,
            set: { value, updatedAt: now },
        })
        .run();
}

// Insert-if-absent, then read back: concurrent boots agree on one secret.
export function ensureAuthSecret(db: Db): string {
    db.insert(instanceSettings)
        .values({
            key: SETTING.authSecret,
            value: randomBytes(32).toString('base64url'),
            updatedAt: new Date(),
        })
        .onConflictDoNothing()
        .run();
    return getSetting(db, SETTING.authSecret)!;
}
