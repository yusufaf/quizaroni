// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { MotionConfig } from 'framer-motion';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import i18n from 'i18n';
import { createLightTheme } from 'shared/theme/themes';
import Landing from './Landing';

const SignUpProbe = () => (
    <p data-testid="from">{String(useLocation().state?.from)}</p>
);

const press = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));

const chooseMode = (name: string) =>
    fireEvent.click(
        within(screen.getByRole('group', { name: 'Study modes' })).getByRole(
            'button',
            { name: new RegExp(`^${name}`) }
        )
    );

const status = () => screen.getByRole('status').textContent;

describe('Landing', () => {
    beforeAll(async () => {
        await i18n.changeLanguage('en');
    });

    beforeEach(() => {
        render(
            <MotionConfig reducedMotion="always">
                <ThemeProvider theme={createLightTheme()}>
                    <MemoryRouter initialEntries={['/']}>
                        <Routes>
                            <Route path="/" element={<Landing />} />
                            <Route path="/signUp" element={<SignUpProbe />} />
                        </Routes>
                    </MemoryRouter>
                </ThemeProvider>
            </MotionConfig>
        );
    });

    it.each([
        ['Import a deck', '/import'],
        ['Make a study set', '/create'],
    ])('sends "%s" to sign-up, then %s', (name, from) => {
        fireEvent.click(screen.getAllByRole('link', { name })[0]!);
        expect(screen.getByTestId('from').textContent).toBe(from);
    });

    it('links to the comparison pages and the self-hosting guide', () => {
        for (const [name, path] of [
            [/^Compare with Quizlet/, 'compare/quizlet/'],
            [/^Compare with Anki/, 'compare/anki/'],
            [/^Read the self-hosting guide/, 'self-host/'],
        ] as const) {
            expect(
                screen.getByRole('link', { name }).getAttribute('href')
            ).toBe(`https://docs.quizaroni.com/${path}`);
        }
    });

    it('shows a focus ring on the closing button', () => {
        const button = screen
            .getAllByRole('link', { name: 'Make a study set' })
            .at(-1)!;
        button.classList.add('Mui-focusVisible');
        const section = getComputedStyle(button.closest('section')!);
        expect(getComputedStyle(button).outlineColor).toBe(section.color);
        expect(section.color).not.toBe(section.backgroundColor);
    });

    it('turns the hero card over, then moves to the next one', async () => {
        const card = () => screen.getByTestId('hero-card');
        expect(card().textContent).toBe('la mariposa');
        expect(card().getAttribute('lang')).toBe('es');

        fireEvent.click(
            screen.getAllByRole('button', { name: 'Show definition' })[0]!
        );
        await waitFor(() => expect(card().textContent).toBe('the butterfly'));
        expect(card().getAttribute('lang')).toBeNull();

        press('Next card');
        await waitFor(() => expect(card().textContent).toBe('H₂SO₄'));
    });

    it('marks a multiple choice answer', () => {
        chooseMode('Multiple Choice');
        press('the moth');
        expect(status()).toBe('Not that one. Try again.');
        press('the butterfly');
        expect(status()).toBe('Right.');
    });

    it('announces a second wrong answer', () => {
        chooseMode('Multiple Choice');
        press('the moth');
        const first = screen.getByRole('status').firstChild;
        press('the bee');
        expect(status()).toBe('Not that one. Try again.');
        expect(screen.getByRole('status').firstChild).not.toBe(first);
    });

    it('clears the verdict while the answer is edited', () => {
        chooseMode('Type & Write');
        const input = screen.getByLabelText('Type the definition');
        fireEvent.change(input, { target: { value: 'the bee' } });
        press('Check');
        expect(status()).toBe('Not that one. Try again.');
        fireEvent.change(input, { target: { value: 'the be' } });
        expect(status()).toBe('');
    });

    it('matches three pairs', () => {
        chooseMode('Matching Game');
        press('el perro');
        press('the cat');
        expect(status()).toBe('Not that one. Try again.');
        press('the dog');
        expect(status()).toBe('Right.');
        press('el gato');
        press('the cat');
        press('la casa');
        press('the house');
        expect(status()).toBe('All three matched.');
    });

    it.each([
        ['The butterfly', 'Right.'],
        ['butterfly', 'Right.'],
        ['the buterfly', 'Right.'],
        ['the bee', 'Not that one. Try again.'],
    ])('checks the typed answer "%s"', (value, expected) => {
        chooseMode('Type & Write');
        fireEvent.change(screen.getByLabelText('Type the definition'), {
            target: { value },
        });
        press('Check');
        expect(status()).toBe(expected);
    });

    it('says when a rated card comes back', () => {
        chooseMode('Review Due');
        press('Again');
        expect(status()).toBe('Back tomorrow.');
        press('Easy');
        expect(status()).toBe('Back in 8 days.');
        expect(screen.getByTestId('review-noodle')).toBeTruthy();
    });
});
