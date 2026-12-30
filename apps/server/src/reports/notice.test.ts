import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { fakeTransport } from '../auth/testing';
import { studysetReport } from '../db/schema';
import type { MailTransport } from '../mail/mailer';
import {
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import { addListedSet, addUser } from '../testing/studysets';
import { reportNoticeMessage } from './notice';
import { deleteReports } from './reports';
import type { ReportDeps } from './routes';

const OPS = 'ops@example.org';
const ID = '0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f';

let h: RouteHarness | undefined;
const spies: { mockRestore(): void }[] = [];
afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore();
    h?.close();
    h = undefined;
});

const message = (
    change: Partial<Parameters<typeof reportNoticeMessage>[0]> = {}
) =>
    reportNoticeMessage({
        to: OPS,
        publicUrl: 'https://quiz.example.org',
        studysetUUID: ID,
        ref: ID,
        title: 'Bones',
        reason: 'copyright',
        details: 'Copied from a textbook.',
        at: new Date('2026-12-01T10:00:00.000Z'),
        ...change,
    });

describe('reportNoticeMessage', () => {
    test('says what was reported, why and where to handle it', () => {
        const mail = message();
        expect(mail.to).toBe(OPS);
        expect(mail.subject).toBe('A study set was reported on Quizaroni');
        expect(mail.text.split('\n')).toEqual([
            'A study set was reported on the Quizaroni server at https://quiz.example.org.',
            '',
            'Title: Bones',
            `Link: https://quiz.example.org/view/${ID}`,
            `Study set id: ${ID}`,
            'Reason: Copyright infringement',
            'Details: Copied from a textbook.',
            'Time: 2026-12-01T10:00:00.000Z',
            '',
            'Review it on the admin page: https://quiz.example.org/admin',
            'More reports on this set send no email until you hide it, unpublish it or dismiss its reports.',
            '',
            'You get this email because QZ_REPORT_NOTIFY_EMAIL is set on this server.',
        ]);
    });

    test('a set opened by its share link is named by its id too', () => {
        const token = 'ab'.repeat(16);
        const { text } = message({ ref: token });
        expect(text).toContain(`/view/${token}\nStudy set id: ${ID}\n`);
    });

    test('a title or details cannot add lines', () => {
        const lines = message().text.split('\n').length;
        const mail = message({
            title: 'Bones\r\nReason: none',
            details: 'a\nLink: https://evil.example\u2028b',
        });
        expect(mail.text.split('\n')).toHaveLength(lines);
        expect(mail.text).not.toMatch(/[\r\u2028]/);
    });

    test('names an untitled set and leaves out missing details', () => {
        const mail = message({ title: ' \n ', details: null });
        expect(mail.text).toContain('Title: (untitled)');
        expect(mail.text).not.toContain('Details:');
    });
});

describe('report emails', () => {
    async function setup(reports: ReportDeps, transport?: MailTransport) {
        const fake = fakeTransport();
        h = await createRouteHarness({
            reports,
            mailTransport: transport ?? fake.transport,
        });
        const harness = h;
        const owner = addUser(h.db, 'owner');
        const { cookie } = await signUp(h);
        const report = (studysetUUID: string, as = cookie) =>
            apiRequest(harness, '/api/reports', {
                cookie: as,
                body: { studysetUUID, reason: 'spam' },
            });
        const addSet = () => addListedSet(harness.db, owner);
        return { h, report, addSet, sent: fake.sent };
    }

    // notify() sends on a later tick.
    const settle = () => Bun.sleep(20);

    test('go out for a set’s first open report only', async () => {
        const { h, report, addSet, sent } = await setup({ notifyTo: OPS });
        const id = addSet();
        const other = await signUp(h);
        expect((await report(id)).status).toBe(200);
        expect((await report(id, other.cookie)).status).toBe(200);
        await settle();
        expect(sent).toHaveLength(1);
        expect(sent[0]?.to).toBe(OPS);
        expect(sent[0]?.text).toContain(`/view/${id}`);

        deleteReports(h.db, id);
        expect((await report(id)).status).toBe(200);
        await settle();
        expect(sent).toHaveLength(2);
    });

    test('are off without an address', async () => {
        const { report, addSet, sent } = await setup({});
        expect((await report(addSet())).status).toBe(200);
        await settle();
        expect(sent).toEqual([]);
    });

    test('a failed send does not fail the report', async () => {
        const { h, report, addSet } = await setup(
            { notifyTo: OPS },
            { send: () => Promise.reject(new Error('down')) }
        );
        const error = spyOn(console, 'error').mockImplementation(() => {});
        spies.push(error);
        expect((await report(addSet())).status).toBe(200);
        await settle();
        expect(h.db.select().from(studysetReport).all()).toHaveLength(1);
        expect(String(error.mock.calls[0]?.[0])).toContain(
            'Could not send report notice email over SMTP'
        );
    });

    test('over the cap, reports are stored and the drop is logged once', async () => {
        const { h, report, addSet, sent } = await setup({
            notifyTo: OPS,
            noticeLimit: { windowMs: 60_000, max: 1 },
        });
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        spies.push(warn);
        for (const id of [addSet(), addSet(), addSet()]) {
            expect((await report(id)).status).toBe(200);
        }
        await settle();
        expect(sent).toHaveLength(1);
        expect(h.db.select().from(studysetReport).all()).toHaveLength(3);
        expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
            'Report notices are capped at 1 per 1 minutes; dropping the rest until the window passes.',
        ]);
    });
});
