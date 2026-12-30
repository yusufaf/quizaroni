// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SessionProvider } from 'shared/auth/session/SessionProvider';

const providers = vi.hoisted(() => ({
    value: undefined as
        | { providers: string[]; registrationOpen: boolean }
        | undefined,
}));
const age = vi.hoisted(() => ({
    status: 'off',
    afterRefresh: 'needed',
    listeners: new Set<() => void>(),
    set(status: string) {
        age.status = status;
        for (const notify of age.listeners) notify();
    },
}));
vi.mock('state/api/authProvidersAPI', async () => {
    const { useSyncExternalStore } = await import('react');
    return {
        useAuthProviders: () => providers.value,
        useAgeCheck: () => ({
            status: useSyncExternalStore(
                (notify) => {
                    age.listeners.add(notify);
                    return () => age.listeners.delete(notify);
                },
                () => age.status
            ),
            record: async (passed: boolean) =>
                age.set(passed ? 'passed' : 'failed'),
            refresh: async () => age.set(age.afterRefresh),
        }),
    };
});

import SignupForm from './SignupForm';

vi.mock('state/api/brandingAPI', () => ({
    useBranding: () => ({ name: null, logo: null }),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

const fetchMock = vi.fn<typeof fetch>();

const Where = () => <p>at:{useLocation().pathname}</p>;

const Url = () => {
    const { pathname, search, state } = useLocation();
    return (
        <p data-testid="url">
            {pathname}
            {search}|{JSON.stringify(state ?? null)}
        </p>
    );
};

const renderSignup = async (
    search = '',
    state: unknown = { from: '/create' }
) => {
    render(
        <MemoryRouter initialEntries={[{ pathname: '/signUp', search, state }]}>
            <Url />
            <SessionProvider>
                <Routes>
                    <Route path="/signUp" element={<SignupForm />} />
                    <Route path="*" element={<Where />} />
                </Routes>
            </SessionProvider>
        </MemoryRouter>
    );
    if (age.status === 'off' || age.status === 'passed') {
        await screen.findByLabelText(/fields\.name/);
    } else {
        await screen.findByText('signup.title');
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    }
};

const fill = (o: {
    name?: string;
    email?: string;
    password?: string;
    confirm?: string;
}) => {
    const values = {
        name: 'Ada',
        email: 'ada@example.com',
        password: 'pw-123456',
        ...o,
    };
    const set = (label: RegExp, value: string) =>
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
    set(/fields\.name/, values.name);
    set(/fields\.email/, values.email);
    set(/^fields\.password/, values.password);
    set(/fields\.confirmPassword/, o.confirm ?? values.password);
    fireEvent.click(screen.getByRole('button', { name: 'signup.submit' }));
};

beforeEach(() => {
    providers.value = undefined;
    age.status = 'off';
    localStorage.clear();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(json(null));
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('SignupForm', () => {
    it('labels every input', async () => {
        await renderSignup();
        for (const label of [
            /fields\.name/,
            /fields\.email/,
            /^fields\.password/,
            /fields\.confirmPassword/,
        ]) {
            expect(screen.getByLabelText(label)).toBeTruthy();
        }
    });

    it('creates the account and goes to the return path', async () => {
        await renderSignup();
        fetchMock.mockResolvedValueOnce(
            json({
                token: 't',
                user: { id: 'u1', email: 'ada@example.com', name: 'Ada' },
            })
        );
        fill({ name: ' Ada ', email: ' ada@example.com ' });
        expect(await screen.findByText('at:/create')).toBeTruthy();
        const [url, init] = fetchMock.mock.calls[1]!;
        expect(url).toBe('/api/auth/sign-up/email');
        expect(JSON.parse(String(init?.body))).toEqual({
            name: 'Ada',
            email: 'ada@example.com',
            password: 'pw-123456',
        });
    });

    it('a new email account sends a signup event', async () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        await renderSignup();
        fetchMock.mockResolvedValueOnce(
            json({
                token: 't',
                user: { id: 'u1', email: 'ada@example.com', name: 'Ada' },
            })
        );
        fill({});
        expect(await screen.findByText('at:/create')).toBeTruthy();
        expect(track).toHaveBeenCalledTimes(1);
        expect(track).toHaveBeenCalledWith('signup', {
            method: 'email',
            source: 'other',
        });
    });

    it('a failed sign-up sends no event', async () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        await renderSignup();
        fetchMock.mockResolvedValueOnce(
            json({ code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' }, 422)
        );
        fill({});
        expect(await screen.findByRole('alert')).toBeTruthy();
        expect(track).not.toHaveBeenCalled();
    });

    it('carries the join flag back to a class join page', async () => {
        await renderSignup('', { from: '/join/ABCDEFGH', joinClass: true });
        fetchMock.mockResolvedValueOnce(
            json({
                token: 't',
                user: { id: 'u1', email: 'ada@example.com', name: 'Ada' },
            })
        );
        fill({ name: 'Ada', email: 'ada@example.com' });
        expect(await screen.findByText('at:/join/ABCDEFGH')).toBeTruthy();
        expect(screen.getByTestId('url').textContent).toBe(
            '/join/ABCDEFGH|{"joinClass":true}'
        );
    });

    it('catches a password mismatch without a request', async () => {
        await renderSignup();
        fill({ confirm: 'something-else' });
        expect(await screen.findByText('errors.passwordMismatch')).toBeTruthy();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('catches a short password without a request', async () => {
        await renderSignup();
        fill({ password: 'short' });
        expect(await screen.findByText('errors.passwordLength')).toBeTruthy();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
        [
            json({ code: 'REGISTRATION_CLOSED' }, 403),
            'errors.registrationClosed',
        ],
        [
            json({ code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' }, 422),
            'errors.emailTaken',
        ],
        [json({ code: 'INVITE_INVALID' }, 403), 'errors.inviteInvalid'],
    ])('shows a readable server error (%#)', async (response, message) => {
        await renderSignup();
        fetchMock.mockResolvedValueOnce(response);
        fill({});
        expect((await screen.findByRole('alert')).textContent).toBe(message);
    });

    it('sends the invite from the link and says so', async () => {
        await renderSignup('?invite=tok-123');
        expect(screen.getByText('signup.inviteNotice')).toBeTruthy();
        fetchMock.mockResolvedValueOnce(
            json({
                token: 't',
                user: { id: 'u1', email: 'ada@example.com', name: 'Ada' },
            })
        );
        fill({});
        expect(await screen.findByText('at:/create')).toBeTruthy();
        const [, init] = fetchMock.mock.calls[1]!;
        expect(JSON.parse(String(init?.body))).toEqual({
            name: 'Ada',
            email: 'ada@example.com',
            password: 'pw-123456',
            inviteToken: 'tok-123',
        });
    });

    it('shows no invite notice without an invite', async () => {
        await renderSignup();
        expect(screen.queryByText('signup.inviteNotice')).toBeNull();
    });

    it('offers the providers when registration is open', async () => {
        providers.value = {
            providers: ['google', 'github'],
            registrationOpen: true,
        };
        await renderSignup();
        expect(
            screen.getAllByRole('button', { name: /social\.continueWith/ })
        ).toHaveLength(2);
        expect(screen.getByText('social.or')).toBeTruthy();
    });

    it('hides the providers when registration is closed', async () => {
        providers.value = { providers: ['google'], registrationOpen: false };
        await renderSignup();
        expect(
            screen.queryByRole('button', { name: /social\.continueWith/ })
        ).toBeNull();
    });

    it('hides the providers on an invite link', async () => {
        providers.value = { providers: ['google'], registrationOpen: true };
        await renderSignup('?invite=tok-123');
        expect(
            screen.queryByRole('button', { name: /social\.continueWith/ })
        ).toBeNull();
        expect(screen.queryByText('social.or')).toBeNull();
    });

    it.each([
        ['signup_disabled', 'errors.noLinkedAccount'],
        ['SOCIAL_EMAIL_UNVERIFIED', 'errors.socialEmailUnverified'],
        ['REGISTRATION_CLOSED', 'errors.registrationClosed'],
        ['INVITE_INVALID', 'errors.inviteInvalid'],
        ['access_denied', 'errors.socialCancelled'],
        ['constructor', 'errors.socialFailed'],
    ])('shows the message for ?error=%s', async (code, message) => {
        await renderSignup(`?error=${code}`);
        expect((await screen.findByRole('alert')).textContent).toBe(message);
    });

    it('never shows the provider description, and clears the query keeping the state', async () => {
        await renderSignup(
            '?error=access_denied&error_description=Pwned%20by%20me&invite=tok-1'
        );
        expect(await screen.findByText('errors.socialCancelled')).toBeTruthy();
        // The URL probe shows the raw query until it is cleared; the page itself
        // must never show the description.
        expect(
            screen.queryByText(/Pwned/, {
                ignore: 'script, style, [data-testid="url"]',
            })
        ).toBeNull();
        await waitFor(() =>
            expect(screen.getByTestId('url').textContent).toBe(
                '/signUp?invite=tok-1|{"from":"/create"}'
            )
        );
        expect(screen.queryByText(/Pwned/)).toBeNull();
        expect(screen.getByText('errors.socialCancelled')).toBeTruthy();
    });
});

describe('the birth date question', () => {
    const month = () =>
        screen.findByLabelText<HTMLSelectElement>(/fields\.birthMonth/);
    const year = () =>
        screen.getByLabelText<HTMLSelectElement>(/fields\.birthYear/);
    const submit = () =>
        fireEvent.click(screen.getByRole('button', { name: 'signup.continue' }));
    const answer = async () => {
        fireEvent.change(await month(), { target: { value: '5' } });
        fireEvent.change(year(), { target: { value: '1990' } });
        submit();
    };

    beforeEach(() => {
        age.status = 'needed';
    });

    it('shows only the title and the log-in link until it is known whether to ask', async () => {
        age.status = 'loading';
        await renderSignup();
        expect(screen.queryByLabelText(/fields\./)).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.getByText('signup.loginLink')).toBeTruthy();
    });

    it('comes before everything else, with nothing chosen and no age named', async () => {
        providers.value = { providers: ['google'], registrationOpen: true };
        await renderSignup();
        expect((await month()).value).toBe('');
        expect(year().value).toBe('');
        expect(document.activeElement).toBe(await month());
        expect(
            screen.getByRole('group', { name: 'signup.birthQuestion' })
        ).toBeTruthy();
        expect(screen.queryByLabelText(/fields\.name/)).toBeNull();
        expect(screen.queryByLabelText(/fields\.email/)).toBeNull();
        expect(
            screen.queryByRole('button', { name: /social\.continueWith/ })
        ).toBeNull();
        const page = document.querySelector('form')!.cloneNode(true) as Element;
        for (const option of page.querySelectorAll('option')) option.remove();
        expect(page.textContent).not.toMatch(/\d/);
        expect(screen.getByText('signup.loginLink')).toBeTruthy();
    });

    it('an incomplete answer is marked, focused and not sent', async () => {
        await renderSignup();
        fireEvent.change(await month(), { target: { value: '5' } });
        submit();
        expect(screen.getByText('errors.birthDate')).toBeTruthy();
        expect(year().getAttribute('aria-invalid')).toBe('true');
        expect(document.activeElement).toBe(year());
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('a pass leads to the form, and leaves no trace of the answer', async () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        await renderSignup('?invite=tok-123');
        const url = screen.getByTestId('url').textContent;
        fetchMock.mockResolvedValueOnce(json({ passed: true }));
        await answer();
        expect(await screen.findByLabelText(/fields\.name/)).toBeTruthy();
        const [path, init] = fetchMock.mock.calls[1]!;
        expect(path).toBe('/api/auth/age-check');
        expect(JSON.parse(String(init?.body))).toEqual({
            year: 1990,
            month: 5,
        });
        expect(screen.getByText('signup.inviteNotice')).toBeTruthy();
        expect(screen.getByTestId('url').textContent).toBe(url);
        expect(track).not.toHaveBeenCalled();
        expect(Object.values(localStorage).join()).not.toContain('1990');
    });

    it('a refusal replaces the question and takes focus', async () => {
        await renderSignup();
        fetchMock.mockResolvedValueOnce(json({ passed: false }));
        await answer();
        const refusal = await screen.findByRole('alert');
        expect(refusal.textContent).toBe('signup.refused');
        expect(document.activeElement).toBe(refusal);
        expect(screen.queryByLabelText(/fields\./)).toBeNull();
    });

    it('an earlier refusal still stands when the page is opened again', async () => {
        age.status = 'failed';
        await renderSignup('?error=access_denied');
        expect((await screen.findByRole('alert')).textContent).toBe(
            'signup.refused'
        );
        expect(screen.queryByLabelText(/fields\./)).toBeNull();
        expect(screen.getByText('signup.loginLink')).toBeTruthy();
    });

    it('a failed request can be tried again with the same answer', async () => {
        await renderSignup();
        fetchMock.mockRejectedValueOnce(new TypeError('offline'));
        await answer();
        expect((await screen.findByRole('alert')).textContent).toBe(
            'errors.network'
        );
        expect((await month()).value).toBe('5');
        expect(year().value).toBe('1990');
        fetchMock.mockResolvedValueOnce(json({ passed: true }));
        submit();
        expect(await screen.findByLabelText(/fields\.name/)).toBeTruthy();
    });

    it('comes back when the pass has run out, keeping what was typed', async () => {
        age.status = 'passed';
        await renderSignup();
        fetchMock.mockResolvedValueOnce(
            json({ code: 'AGE_CHECK_REQUIRED' }, 403)
        );
        fill({ name: 'Ada' });
        expect(await month()).toBeTruthy();
        expect(screen.getByRole('alert').textContent).toBe('errors.birthDate');
        fetchMock.mockResolvedValueOnce(json({ passed: true }));
        await answer();
        const name =
            await screen.findByLabelText<HTMLInputElement>(/fields\.name/);
        expect(name.value).toBe('Ada');
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('explains a Google or GitHub sign-up without a pass', async () => {
        await renderSignup('?error=AGE_CHECK_REQUIRED');
        expect((await screen.findByRole('alert')).textContent).toBe(
            'errors.birthDate'
        );
    });
});
