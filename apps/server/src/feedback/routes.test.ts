import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { fakeTransport } from '../auth/testing';
import { user } from '../db/schema';
import type { MailTransport } from '../mail/mailer';
import {
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import { placeholderEmail } from '../users/placeholder-email';
import { type FeedbackDeps, FEEDBACK_MAX_CHARS } from './routes';

const OPS = 'ops@example.org';

let h: RouteHarness | undefined;
const spies: { mockRestore(): void }[] = [];
afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore();
    h?.close();
    h = undefined;
});

async function setup(
    feedback: FeedbackDeps = { to: OPS },
    transport?: MailTransport
) {
    const fake = fakeTransport();
    h = await createRouteHarness({
        feedback,
        mailTransport: transport ?? fake.transport,
    });
    return { h, sent: fake.sent };
}

function send(h: RouteHarness, cookie: string | undefined, body: unknown) {
    return apiRequest(h, '/api/feedback', { cookie, body });
}

function captureConsole() {
    const lines: string[] = [];
    for (const method of ['log', 'warn', 'error'] as const) {
        spies.push(
            spyOn(console, method).mockImplementation((...args: unknown[]) => {
                lines.push(args.map(String).join(' '));
            })
        );
    }
    return lines;
}

describe('GET /api/feedback/status', () => {
    test('is off by default', async () => {
        const { h } = await setup({});
        const res = await apiGet(h, '/api/feedback/status');
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ enabled: false });
    });

    test('is on when an address is set, uncached and without a session', async () => {
        const { h } = await setup();
        const res = await apiGet(h, '/api/feedback/status');
        expect(res.status).toBe(200);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ enabled: true });
    });
});

describe('POST /api/feedback', () => {
    test('answers 404 while feedback is off', async () => {
        const { h, sent } = await setup({});
        const { cookie } = await signUp(h);
        const res = await send(h, cookie, { message: 'Hello' });
        expect(res.status).toBe(404);
        expect(sent).toEqual([]);
    });

    test('needs a session', async () => {
        const { h, sent } = await setup();
        const res = await send(h, undefined, { message: 'Hello' });
        expect(res.status).toBe(401);
        expect(sent).toEqual([]);
    });

    test('emails the operator with the user as Reply-To', async () => {
        const { h, sent } = await setup();
        const { cookie, email } = await signUp(h);
        const res = await send(h, cookie, {
            message: '  The timer is too fast.  ',
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true });
        expect(sent).toHaveLength(1);
        const mail = sent[0]!;
        expect(mail.to).toBe(OPS);
        expect(mail.subject).toBe('New feedback on Quizaroni');
        expect(mail.replyTo).toBe(email);
        expect(mail.text).toContain('\nThe timer is too fast.\n');
        expect(mail.text).toContain('Name: Ada');
        expect(mail.text).toContain(`Email: ${email} (not verified)`);
        expect(mail.text).toContain('Server version: 0.0.0-test');
    });

    test('accepts a message at the length cap', async () => {
        const { h, sent } = await setup();
        const { cookie } = await signUp(h);
        const res = await send(h, cookie, {
            message: 'a'.repeat(FEEDBACK_MAX_CHARS),
        });
        expect(res.status).toBe(200);
        expect(sent).toHaveLength(1);
    });

    test.each([
        ['an empty message', { message: '   ' }],
        [
            'a message over the cap',
            { message: 'a'.repeat(FEEDBACK_MAX_CHARS + 1) },
        ],
        ['a missing message', {}],
        ['an extra field', { message: 'Hi', page: '/home' }],
        ['a non-string message', { message: 42 }],
    ])('rejects %s', async (_label, body) => {
        const { h, sent } = await setup();
        const { cookie } = await signUp(h);
        const res = await send(h, cookie, body);
        expect(res.status).toBe(400);
        expect(sent).toEqual([]);
    });

    test('rejects invalid JSON', async () => {
        const { h, sent } = await setup();
        const { cookie } = await signUp(h);
        const res = await apiRequest(h, '/api/feedback', {
            cookie,
            rawBody: '{not json',
        });
        expect(res.status).toBe(400);
        expect(sent).toEqual([]);
    });

    test('limits each user, and invalid requests use up nothing', async () => {
        const { h, sent } = await setup({
            to: OPS,
            userLimit: { windowMs: 60_000, max: 2 },
        });
        const { cookie } = await signUp(h);
        expect((await send(h, cookie, { message: '' })).status).toBe(400);
        expect((await send(h, cookie, { message: 'One' })).status).toBe(200);
        expect((await send(h, cookie, { message: 'Two' })).status).toBe(200);
        const limited = await send(h, cookie, { message: 'Three' });
        expect(limited.status).toBe(429);
        expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
        expect(sent).toHaveLength(2);

        const other = await signUp(h);
        expect((await send(h, other.cookie, { message: 'Hi' })).status).toBe(
            200
        );
    });

    test('caps the whole instance', async () => {
        const { h, sent } = await setup({
            to: OPS,
            userLimit: { windowMs: 60_000, max: 100 },
            totalLimit: { windowMs: 60_000, max: 2 },
        });
        const a = await signUp(h);
        const b = await signUp(h);
        const c = await signUp(h);
        expect((await send(h, a.cookie, { message: 'One' })).status).toBe(200);
        expect((await send(h, b.cookie, { message: 'Two' })).status).toBe(200);
        expect((await send(h, c.cookie, { message: 'Three' })).status).toBe(
            429
        );
        expect(sent).toHaveLength(2);
    });

    test('Retry-After is the longer wait when both limits block', async () => {
        const { h } = await setup({
            to: OPS,
            userLimit: { windowMs: 60_000, max: 1 },
            totalLimit: { windowMs: 3_600_000, max: 1 },
        });
        const { cookie } = await signUp(h);
        expect((await send(h, cookie, { message: 'One' })).status).toBe(200);
        const limited = await send(h, cookie, { message: 'Two' });
        expect(limited.status).toBe(429);
        expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(60);
    });

    test('a teacher-created account gets no Reply-To', async () => {
        const { h, sent } = await setup();
        const { cookie, email } = await signUp(h);
        const row = h.db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.email, email))
            .get()!;
        h.db
            .update(user)
            .set({ email: placeholderEmail(row.id) })
            .where(eq(user.id, row.id))
            .run();
        expect((await send(h, cookie, { message: 'Hi' })).status).toBe(200);
        expect(sent).toHaveLength(1);
        expect(sent[0]!.replyTo).toBeUndefined();
    });

    test('a failed send answers 502 and logs neither the message nor the email', async () => {
        const { h } = await setup(
            { to: OPS },
            {
                send: async () => {
                    throw Object.assign(new Error('boom'), {
                        code: 'ECONNECTION',
                    });
                },
            }
        );
        const { cookie, email } = await signUp(h);
        const lines = captureConsole();
        const res = await send(h, cookie, { message: 'Private words' });
        expect(res.status).toBe(502);
        const output = lines.join('\n');
        expect(output).toContain('Could not send feedback email over SMTP');
        expect(output).not.toContain('Private words');
        expect(output).not.toContain(email);
    });

    test('a failed send gives its slots back', async () => {
        let calls = 0;
        const { h } = await setup(
            {
                to: OPS,
                userLimit: { windowMs: 60_000, max: 1 },
                totalLimit: { windowMs: 60_000, max: 1 },
            },
            {
                send: async () => {
                    calls += 1;
                    if (calls === 1) throw new Error('down');
                },
            }
        );
        const { cookie } = await signUp(h);
        captureConsole();
        expect((await send(h, cookie, { message: 'One' })).status).toBe(502);
        expect((await send(h, cookie, { message: 'One' })).status).toBe(200);
    });

    test('a send that times out keeps the instance slot too', async () => {
        const { h } = await setup(
            {
                to: OPS,
                sendTimeoutMs: 20,
                userLimit: { windowMs: 60_000, max: 100 },
                totalLimit: { windowMs: 60_000, max: 1 },
            },
            { send: () => new Promise<void>(() => {}) }
        );
        const a = await signUp(h);
        const b = await signUp(h);
        captureConsole();
        expect((await send(h, a.cookie, { message: 'Hi' })).status).toBe(502);
        expect((await send(h, b.cookie, { message: 'Hi' })).status).toBe(429);
    });

    test('gives up on a send that never finishes, and keeps its slots', async () => {
        const { h } = await setup(
            {
                to: OPS,
                sendTimeoutMs: 20,
                userLimit: { windowMs: 60_000, max: 1 },
            },
            { send: () => new Promise<void>(() => {}) }
        );
        const { cookie } = await signUp(h);
        captureConsole();
        expect((await send(h, cookie, { message: 'Hi' })).status).toBe(502);
        expect((await send(h, cookie, { message: 'Hi' })).status).toBe(429);
    });
});
