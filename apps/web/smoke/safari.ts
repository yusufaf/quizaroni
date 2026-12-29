/**
 * Opens a large set's editor in the Safari that comes with macOS, which
 * Playwright can't drive: its WebKit is a build of its own. Run by
 * .github/workflows/safari.yml, on a Mac after `sudo safaridriver --enable`:
 *
 *   pnpm --filter @quizaroni/web build && cd apps/web && node smoke/safari.ts
 *
 * The editor doesn't draw a card while it is off screen, so scrolling up over
 * cards moves the page if the browser has their heights wrong. This measures
 * how far, in steps made by a script. A trackpad flick scrolls differently and
 * isn't covered.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import sharp from 'sharp';

const PORT = 4318;
const DRIVER_PORT = 4319;
// Not 127.0.0.1: the server accepts sign-ins only from its public URL.
const APP = `http://localhost:${PORT}`;
const ADMIN = { email: 'smoke@example.com', password: 'smoke-only-admin' };
const CARDS = 1300;
const STEPS = 25;
const STEP = 150;
const OUT = 'test-results/safari';
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const BACKSPACE = '\uE003';
const ENTER = '\uE007';

/** Safari or its driver went away, which says nothing about the app. */
class LostSafari extends Error {}

const LOST = ['invalid session id', 'no such window', 'session not created'];

let session = '';
async function driver<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: unknown
): Promise<T> {
    let response: Response;
    let value: T & { error?: string; message?: string };
    try {
        response = await fetch(
            `http://127.0.0.1:${DRIVER_PORT}${session}${path}`,
            {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(150_000),
            }
        );
        ({ value } = await response.json());
    } catch (error) {
        throw new LostSafari(`${method} ${path}: ${String(error)}`);
    }
    if (response.ok) return value;
    const message = `${method} ${path}: ${value.error}: ${value.message}`;
    throw LOST.includes(value.error ?? '')
        ? new LostSafari(message)
        : new Error(message);
}

/** Runs the body of an async function in the page. */
async function inPage<T>(body: string, ...args: unknown[]): Promise<T> {
    const result = await driver<{ value: T; error?: string }>(
        'POST',
        '/execute/async',
        {
            script: `
                const done = arguments[arguments.length - 1];
                (async (...args) => {${body}})(...[...arguments].slice(0, -1))
                    .then((value) => done({ value }), (error) => done({ error: String(error) }));`,
            args,
        }
    );
    if (result.error) throw new Error(result.error);
    return result.value;
}

async function until(
    what: string,
    seconds: number,
    ready: () => Promise<boolean>
) {
    const end = Date.now() + seconds * 1000;
    while (!(await ready())) {
        if (Date.now() > end) {
            throw new Error(`${what}: not after ${seconds} s`);
        }
        await sleep(250);
    }
}

const answers = (url: string) => () =>
    fetch(url, { signal: AbortSignal.timeout(5000) }).then(
        (response) => response.ok,
        () => false
    );

const post = (path: string, body: unknown) =>
    inPage(
        `const response = await fetch('/api/' + args[0], {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(args[1]),
        });
        if (!response.ok) throw new Error(args[0] + ' ' + response.status + ': ' + await response.text());`,
        path,
        body
    );

/**
 * A picture of the page. Fails when it is a single colour: on some runner
 * images Safari lays pages out but draws nothing (actions/runner-images#15474).
 */
async function picture(name: string) {
    const png = Buffer.from(
        await driver<string>('GET', '/screenshot'),
        'base64'
    );
    writeFileSync(join(OUT, `${name}.png`), png);
    const { channels } = await sharp(png).removeAlpha().stats();
    if (Math.max(...channels.map(({ stdev }) => stdev)) < 3) {
        throw new Error(`${name}.png is blank: Safari didn't draw the page`);
    }
}

async function openLargeSet(title: string) {
    const studysetUUID = randomUUID();
    await post('studysets/create-studyset', {
        studyset: {
            studysetUUID,
            title,
            cards: Array.from({ length: CARDS }, (_, i) => ({
                cardUUID: randomUUID(),
                term: `term${i + 1}`,
                // One to four lines, so that cards differ in height.
                definition: Array(1 + (i % 4))
                    .fill('line')
                    .join('\n'),
                categories: [],
                files: [],
                important: false,
                notes: [],
            })),
        },
    });
    await driver('POST', '/url', { url: `${APP}/edit/${studysetUUID}` });
    await until(`${CARDS} cards in the editor`, 120, () =>
        inPage<boolean>(
            `return document.querySelectorAll('[aria-roledescription="sortable"]').length === args[0];`,
            CARDS
        )
    );
}

type Jumps = {
    /** The furthest a card was from where the scroll should have put it. */
    worst: number;
    /** The same, once each step had settled. */
    settled: number;
    /** Steps that ended more than 2 px off. */
    steps: number;
    /** Cards whose height changed when they were drawn. */
    resized: number;
};

/**
 * Scrolls up from the middle of the list, over cards not on screen yet. With
 * `wrongHeights`, the browser first learns that every card is 20rem tall.
 */
const scrollUp = (wrongHeights: boolean) =>
    inPage<Jumps>(
        `const [steps, step, wrongHeights] = args;
        const frame = () => new Promise(requestAnimationFrame);
        const slots = [...document.querySelectorAll('[aria-roledescription="sortable"]')]
            .map((handle) => handle.closest('.MuiCard-root').parentElement);
        // Browsers remember a card's height from when they last laid it out.
        const layOut = async (height) => {
            for (const { style } of slots) Object.assign(style, { contentVisibility: 'visible', height });
            for (let i = 0; i < 5; i++) await frame();
            for (const { style } of slots) Object.assign(style, { contentVisibility: '', height: '' });
        };
        if (wrongHeights) await layOut('20rem');
        const top = (slot) => slot.getBoundingClientRect().top;
        const heights = () => slots.map((slot) => slot.getBoundingClientRect().height);
        scrollTo({ top: document.documentElement.scrollHeight * 0.6, behavior: 'instant' });
        for (let i = 0; i < 30; i++) await frame();
        const before = heights();
        const furthest = (a, b) => (Math.abs(b) > Math.abs(a) ? b : a);
        const result = { worst: 0, settled: 0, steps: 0, resized: 0 };
        for (let i = 0; i < steps; i++) {
            // Already drawn, and still on screen after the step.
            const middle = innerHeight * 0.4;
            const slot = slots.reduce((a, b) =>
                Math.abs(top(b) - middle) < Math.abs(top(a) - middle) ? b : a);
            const from = top(slot);
            const scrolledFrom = scrollY;
            scrollBy({ top: -step, behavior: 'instant' });
            if (Math.abs(scrolledFrom - scrollY - step) > 1) throw new Error('The page did not scroll');
            let off = 0;
            for (let j = 0; j < 8; j++) {
                await frame();
                off = top(slot) - from - step;
                result.worst = furthest(result.worst, off);
            }
            result.settled = furthest(result.settled, off);
            if (Math.abs(off) > 2) result.steps++;
        }
        const after = heights();
        result.resized = after.filter((height, i) => Math.abs(height - before[i]) > 10).length;
        return result;`,
        STEPS,
        STEP,
        wrongHeights
    );

/** Types in a card and checks that its field grows to four lines and back. */
async function growField() {
    await inPage(`scrollTo({ top: 0, behavior: 'instant' });`);
    const field = await driver<Record<string, string>>('POST', '/element', {
        using: 'css selector',
        value: '.create-set-page textarea[placeholder="Enter a term"]',
    });
    const type = (text: string) =>
        driver('POST', `/element/${field[ELEMENT]}/value`, { text });
    const height = async (value: string) => {
        const read = () =>
            inPage<[string, number]>(
                `return [args[0].value, args[0].getBoundingClientRect().height];`,
                field
            );
        const end = Date.now() + 10_000;
        for (;;) {
            const [text, px] = await read();
            if (text === value) return Math.round(px);
            if (Date.now() > end) {
                throw new Error(
                    `The field holds ${JSON.stringify(text)}, not ${JSON.stringify(value)}`
                );
            }
            await sleep(100);
        }
    };
    // Safari's cursor starts at the front of a field.
    await inPage(
        `args[0].focus();
        args[0].setSelectionRange(args[0].value.length, args[0].value.length);`,
        field
    );
    const one = await height('term1');
    await type(`${ENTER}b`);
    const two = await height('term1\nb');
    await type(`${ENTER}c${ENTER}d`);
    const four = await height('term1\nb\nc\nd');
    await type(`${ENTER}e${ENTER}f`);
    const six = await height('term1\nb\nc\nd\ne\nf');
    await picture('field');
    const start = performance.now();
    await type(BACKSPACE.repeat(10));
    const perKey = Math.round((performance.now() - start) / 10);
    const again = await height('term1');
    const heights = { one, two, four, six, again };
    if (!(one < two && two < four && four === six && again === one)) {
        throw new Error(
            `The field has the wrong height: ${JSON.stringify(heights)}`
        );
    }
    return { heights, perKey };
}

async function stop(child: ChildProcess) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await Promise.race([exited, sleep(5000)]);
}

async function check() {
    const started: ChildProcess[] = [];
    const start = (
        command: string,
        args: string[],
        env: Record<string, string> = {}
    ) => {
        const child = spawn(command, args, {
            stdio: 'inherit',
            env: { ...process.env, ...env },
        });
        child.on('error', (error) => console.error(error));
        started.push(child);
    };
    session = '';
    try {
        const dataDir = mkdtempSync(join(tmpdir(), 'qz-safari-'));
        start(
            'bun',
            [
                '../server/src/index.ts',
                '--web-dir',
                'dist',
                '--port',
                String(PORT),
                '--data-dir',
                dataDir,
                '--open-browser',
                'false',
            ],
            {
                QZ_ADMIN_EMAIL: ADMIN.email,
                QZ_ADMIN_PASSWORD: ADMIN.password,
                // Safari drops Secure cookies on http://localhost (#339).
                QZ_INSECURE_COOKIES: 'true',
            }
        );
        start('safaridriver', ['--port', String(DRIVER_PORT)]);
        await until('The server', 60, answers(`${APP}/api/health`));
        await until(
            'safaridriver',
            30,
            answers(`http://127.0.0.1:${DRIVER_PORT}/status`)
        );
        const opened = await driver<{
            sessionId: string;
            capabilities: { browserVersion: string };
        }>('POST', '/session', {
            capabilities: { alwaysMatch: { browserName: 'safari' } },
        });
        session = `/session/${opened.sessionId}`;
        await driver('POST', '/timeouts', { script: 120_000 });
        await driver('POST', '/window/rect', { width: 1280, height: 900 });

        await driver('POST', '/url', { url: `${APP}/robots.txt` });
        await post('auth/sign-in/email', ADMIN);

        await openLargeSet('Large set');
        await picture('top');
        const normal = await scrollUp(false);
        await picture('scrolled');

        await openLargeSet('Large set with wrong heights');
        const control = await scrollUp(true);
        // Now, in case the next part fails.
        console.log('Jumps:', JSON.stringify({ normal, control }));
        const field = await growField();

        return {
            safari: opened.capabilities.browserVersion,
            viewport: await inPage<number[]>(
                'return [innerWidth, innerHeight];'
            ),
            normal,
            control,
            field,
        };
    } finally {
        if (session) await driver('DELETE', '').catch(() => {});
        await Promise.all(started.map(stop));
    }
}

async function checkWithRetry() {
    try {
        return await check();
    } catch (error) {
        if (!(error instanceof LostSafari)) throw error;
        console.log(`Lost Safari, trying once more. ${error.message}`);
        return check();
    }
}

mkdirSync(OUT, { recursive: true });
try {
    const result = await checkWithRetry();
    const row = (name: string, { worst, settled, steps, resized }: Jumps) =>
        `| ${name} | ${worst.toFixed(1)} | ${settled.toFixed(1)} | ${steps} of ${STEPS} | ${resized} |`;
    const summary = [
        `## Safari ${result.safari}, ${result.viewport.join(' x ')}`,
        '',
        `Scrolling up in the editor of a ${CARDS}-card set, ${STEP} px at a time. The jump is how far a card in view landed from where the scroll should have put it.`,
        '',
        '| | Worst jump (px) | Once settled (px) | Steps that jumped | Cards that changed height |',
        '|---|---|---|---|---|',
        row('As users get it', result.normal),
        row('Control, with wrong heights', result.control),
        '',
        `A field of 1, 2, 4 and 6 lines, then 1 again: ${Object.values(result.field.heights).join(', ')} px. Deleting took ${result.field.perKey} ms a key, driver included.`,
        '',
    ].join('\n');
    console.log(summary);
    writeFileSync(
        join(OUT, 'result.json'),
        `${JSON.stringify(result, null, 4)}\n`
    );
    if (process.env.GITHUB_STEP_SUMMARY) {
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    }
    // Without this, a jump of 0 wouldn't mean anything.
    if (Math.abs(result.control.settled) < 10) {
        throw new Error('Invalid: the control run should have shown a jump');
    }
    if (Math.abs(result.normal.settled) > 5) {
        throw new Error('Scrolling up moves the page');
    }
} catch (error) {
    console.error(
        error instanceof LostSafari
            ? `Safari or its driver failed, not the app. ${error.message}`
            : error
    );
    process.exitCode = 1;
}
