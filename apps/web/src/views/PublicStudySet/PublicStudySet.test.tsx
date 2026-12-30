// @vitest-environment jsdom
import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from 'vite-plus/test';
import { render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createLightTheme } from 'shared/theme/themes';
import PublicStudySet from './PublicStudySet';

// #128: the public page now renders the allowlisted payload from
// toPublicStudyset, which has no labels, owner ids or storage keys.

const muiTheme = createLightTheme();

const ID = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-10-01T12:00:00.000Z';
const TERM_URL = 'https://bucket.s3.amazonaws.com/term.png?X-Amz-Signature=a';
const DEFINITION_URL =
    'https://bucket.s3.amazonaws.com/definition.png?X-Amz-Signature=b';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// The Save and Report buttons read auth themselves (#140).
vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated: false, signOut: vi.fn() }),
}));

// Mocked like the other component tests until #102 moves them to MemoryRouter.
vi.mock('react-router-dom', () => {
    const FakeLink = ({
        to,
        state,
        children,
        ...rest
    }: {
        to: string;
        state?: unknown;
        children: React.ReactNode;
    }) => (
        <a href={to} data-state={JSON.stringify(state)} {...rest}>
            {children}
        </a>
    );
    return {
        useParams: () => ({ id: ID }),
        useNavigate: () => vi.fn(),
        Link: FakeLink,
    };
});

const publicSet = (overrides: Record<string, unknown> = {}) => ({
    title: 'Cell biology',
    description: 'Organelles',
    username: 'turtles',
    subject: null,
    publishedAt: null,
    updatedAt: NOW,
    cards: [
        {
            term: 'Mitochondria',
            definition: 'Powerhouse of the cell',
            files: [
                { association: 'term', signedURL: TERM_URL },
                { association: 'definition', signedURL: DEFINITION_URL },
            ],
        },
    ],
    ...overrides,
});

const json = (status: number, body: unknown) =>
    Promise.resolve(
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        })
    );

let response: () => Promise<Response>;

let providers: Record<string, unknown>;

const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith(`/public/studyset/${ID}`)) return response();
    if (url.endsWith('/auth/providers')) return json(200, providers);
    return json(404, { message: 'not found' });
});

const renderView = (props: { showSignupCta?: boolean } = {}) => {
    const qc = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    return render(
        <ThemeProvider theme={muiTheme}>
            <QueryClientProvider client={qc}>
                <PublicStudySet {...props} />
            </QueryClientProvider>
        </ThemeProvider>
    );
};

describe('PublicStudySet', () => {
    beforeEach(() => {
        fetchMock.mockClear();
        localStorage.clear();
        providers = { providers: [], registrationOpen: true, ageCheck: 'off' };
        vi.stubGlobal('fetch', fetchMock);
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('credits the textbook its cards came from', async () => {
        const credit = {
            provider: 'openstax',
            title: 'Biology 2e',
            license: 'CC BY-NC-SA 4.0',
            licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
            url: 'https://openstax.org/books/biology-2e/pages/1-introduction',
        };
        response = () =>
            json(200, { studyset: publicSet({ credits: [credit] }) });
        renderView();
        await screen.findByText('Access for free at');
        const links = screen
            .getAllByRole('link')
            .map((link) => link.getAttribute('href'));
        expect(links).toContain(credit.url);
        expect(links).toContain(credit.licenseUrl);
    });

    it('keeps line breaks and wraps long words in card text (#413)', async () => {
        const cards = [
            {
                term: 't one\nt two\nt three',
                definition: 'd one\nd two\nd three',
                files: [],
            },
        ];
        response = () => json(200, { studyset: publicSet({ cards }) });
        renderView();

        for (const text of [/t one t two t three/, /d one d two d three/]) {
            const style = getComputedStyle(await screen.findByText(text));
            expect(style.whiteSpace).toBe('pre-wrap');
            expect(style.wordBreak).toBe('break-word');
        }
    });

    it('renders card images from their signed URLs', async () => {
        response = () => json(200, { studyset: publicSet() });
        renderView();

        const images = await screen.findAllByRole('img');

        expect(images.map((img) => img.getAttribute('src'))).toEqual([
            TERM_URL,
            DEFINITION_URL,
        ]);
        expect(images.map((img) => img.getAttribute('alt'))).toEqual([
            'publicView.termImage',
            'publicView.definitionImage',
        ]);
    });

    it('sends a logged-out visitor who clicks Save to login and back', async () => {
        response = () => json(200, { studyset: publicSet() });
        renderView();

        const save = await screen.findByRole('link', { name: 'save.action' });

        expect(save.getAttribute('href')).toBe('/login');
        expect(JSON.parse(save.getAttribute('data-state') ?? '{}')).toEqual({
            from: `/view/${ID}`,
            finish: true,
        });
    });

    it('sends a logged-out visitor who clicks Report to login and back', async () => {
        response = () => json(200, { studyset: publicSet() });
        renderView();

        const report = await screen.findByRole('link', {
            name: 'report.action',
        });

        expect(report.getAttribute('href')).toBe('/login');
        expect(JSON.parse(report.getAttribute('data-state') ?? '{}')).toEqual({
            from: `/view/${ID}`,
        });
    });

    it('does not render labels, even if an old API still sends them', async () => {
        response = () =>
            json(200, { studyset: publicSet({ labels: ['Private folder'] }) });
        renderView();

        await screen.findByText('Cell biology');

        expect(screen.queryByText('Private folder')).toBeNull();
    });

    it('renders no attribution and no validation error for a null username', async () => {
        response = () => json(200, { studyset: publicSet({ username: null }) });
        renderView();

        await screen.findByText('Cell biology');

        expect(screen.queryByText('publicView.createdBy')).toBeNull();
        expect(console.error).not.toHaveBeenCalledWith(
            expect.stringContaining('validation failed'),
            expect.anything()
        );
    });

    it('accepts a null updatedAt from records that predate it', async () => {
        response = () =>
            json(200, { studyset: publicSet({ updatedAt: null }) });
        renderView();

        await screen.findByText('Cell biology');

        expect(console.error).not.toHaveBeenCalledWith(
            expect.stringContaining('validation failed'),
            expect.anything()
        );
    });

    it('shows the sign-up call to action by default', async () => {
        response = () => json(200, { studyset: publicSet() });
        renderView();

        // By the study modes, and under the cards.
        const ctas = await screen.findAllByRole('link', {
            name: 'publicView.ctaButton',
        });
        expect(ctas).toHaveLength(2);
        for (const cta of ctas) {
            expect(cta.getAttribute('href')).toBe('/signUp');
            // Sign-up comes back to this set (#139).
            expect(cta.getAttribute('data-state')).toBe(
                JSON.stringify({ from: `/view/${ID}` })
            );
        }
    });

    it.each([
        ['an invite-only server', { registrationOpen: false }],
        ['a refused age check', { ageCheck: 'failed' }],
    ])('offers only login after %s', async (_, overrides) => {
        providers = { ...providers, ...overrides };
        response = () => json(200, { studyset: publicSet() });
        renderView();

        await screen.findByRole('link', { name: 'nav.login' });
        await waitFor(() =>
            expect(
                fetchMock.mock.calls.some(([url]) =>
                    String(url).endsWith('/auth/providers')
                )
            ).toBe(true)
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(screen.queryByText('publicView.ctaButton')).toBeNull();
    });

    it('links to every study mode but Review', async () => {
        response = () => json(200, { studyset: publicSet() });
        renderView();

        await screen.findByRole('heading', { name: 'publicView.studyTitle' });
        const links = screen
            .getAllByRole('link')
            .map((link) => link.getAttribute('href'))
            .filter((href) => href?.startsWith('/study/'));
        expect(links).toEqual(
            ['flashcards', 'multiple-choice', 'matching', 'type-write'].map(
                (mode) => `/study/${ID}/${mode}`
            )
        );
    });

    it('offers no study modes for a set with no cards', async () => {
        response = () => json(200, { studyset: publicSet({ cards: [] }) });
        renderView();

        await screen.findByText('Cell biology');
        expect(screen.queryByText('publicView.studyTitle')).toBeNull();
    });

    it('offers someone signed in a copy to study instead', async () => {
        response = () => json(200, { studyset: publicSet() });
        renderView({ showSignupCta: false });

        await screen.findByRole('button', { name: 'save.andStudy' });
        expect(screen.queryByText('publicView.studyTitle')).toBeNull();
    });

    it('hides the sign-up call to action when showSignupCta is false', async () => {
        response = () => json(200, { studyset: publicSet() });
        renderView({ showSignupCta: false });

        await screen.findByText('Cell biology');

        expect(screen.queryByText('publicView.ctaButton')).toBeNull();
        expect(screen.queryByText('publicView.ctaTitle')).toBeNull();
    });
});
