// Adds sample study sets to a preview instance, as its admin:
//   PREVIEW_URL=https://... PREVIEW_ADMIN_PASSWORD=... node deploy/preview/seed.mjs
// Safe to run again: sets that are already there are left alone.
import { randomUUID } from 'node:crypto';

const ORIGIN = new URL(process.env.PREVIEW_URL).origin;
const EMAIL = process.env.PREVIEW_ADMIN_EMAIL ?? 'preview@example.com';
const PASSWORD = process.env.PREVIEW_ADMIN_PASSWORD;
if (!PASSWORD) throw new Error('PREVIEW_ADMIN_PASSWORD is not set');

const SETS = [
    {
        title: 'Spanish basics',
        description: 'A short set',
        cards: [
            ['hola', 'hello'],
            ['gracias', 'thank you'],
            ['por favor', 'please'],
            ['adiós', 'goodbye'],
        ],
    },
    {
        title: 'Periodic table',
        description: 'A longer set with several lines per card',
        cards: [
            ['Hydrogen', 'H', 1],
            ['Helium', 'He', 2],
            ['Lithium', 'Li', 3],
            ['Beryllium', 'Be', 4],
            ['Boron', 'B', 5],
            ['Carbon', 'C', 6],
            ['Nitrogen', 'N', 7],
            ['Oxygen', 'O', 8],
            ['Fluorine', 'F', 9],
            ['Neon', 'Ne', 10],
            ['Sodium', 'Na', 11],
            ['Magnesium', 'Mg', 12],
            ['Aluminium', 'Al', 13],
            ['Silicon', 'Si', 14],
            ['Phosphorus', 'P', 15],
            ['Sulfur', 'S', 16],
            ['Chlorine', 'Cl', 17],
            ['Argon', 'Ar', 18],
            ['Potassium', 'K', 19],
            ['Calcium', 'Ca', 20],
        ].map(([name, symbol, number]) => [
            name,
            `Symbol: ${symbol}\nAtomic number: ${number}`,
        ]),
    },
    {
        title: 'World capitals',
        description: 'Published, so Explore has a set',
        subject: 'geography',
        cards: [
            ['France', 'Paris'],
            ['Japan', 'Tokyo'],
            ['Kenya', 'Nairobi'],
            ['Canada', 'Ottawa'],
            ['Brazil', 'Brasília'],
            ['Australia', 'Canberra'],
        ],
    },
];

let cookie = '';

async function post(path, body) {
    const res = await fetch(`${ORIGIN}/api/${path}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: ORIGIN,
            ...(cookie && { Cookie: cookie }),
        },
        body: JSON.stringify(body),
    });
    if (!res.ok) {
        const error = new Error(`${path} ${res.status}: ${await res.text()}`);
        error.status = res.status;
        throw error;
    }
    return res;
}

// Every visitor shares one sign-in limit (10 a minute) behind Fly's proxy, so
// wait a busy one out.
async function signIn() {
    for (let attempt = 1; ; attempt++) {
        try {
            const res = await post('auth/sign-in/email', {
                email: EMAIL,
                password: PASSWORD,
            });
            cookie = res.headers
                .getSetCookie()
                .map((c) => c.split(';')[0])
                .join('; ');
            return;
        } catch (err) {
            if (err.status !== 429 || attempt === 5) throw err;
            await new Promise((done) => setTimeout(done, 20_000));
        }
    }
}

// The entries of `sets` that `existing` (the account's study sets, as the API
// returns them) doesn't have yet.
function missingSets(sets, existing) {
    const titles = new Set(existing.map((set) => set.title));
    return sets.filter((set) => !titles.has(set.title));
}

async function createSet({ title, description, subject, cards }) {
    const studysetUUID = randomUUID();
    await post('studysets/create-studyset', {
        studyset: {
            studysetUUID,
            title,
            description,
            cards: cards.map(([term, definition]) => ({
                cardUUID: randomUUID(),
                term,
                definition,
                categories: [],
                files: [],
                important: false,
                notes: [],
            })),
        },
    });
    if (subject) {
        await post('studysets/publish-studyset', { studysetUUID, subject });
    }
}

await signIn();
const { studysets } = await (
    await post('studysets/get-all-studysets', {})
).json();
const missing = missingSets(SETS, studysets);
for (const set of missing) await createSet(set);
console.log(
    `Added ${missing.length} of ${SETS.length} sample sets to ${ORIGIN}`
);
