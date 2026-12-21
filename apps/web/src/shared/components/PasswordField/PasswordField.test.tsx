// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen } from '@testing-library/react';
import PasswordField from './PasswordField';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const toggles = () =>
    screen.getAllByRole<HTMLButtonElement>('button', {
        name: 'fields.showPassword',
    });

describe('PasswordField', () => {
    it('starts hidden, and the button shows and hides the text', () => {
        render(<PasswordField label="Password" />);
        const [toggle] = toggles();
        expect(input('Password').type).toBe('password');
        expect(toggle!.getAttribute('aria-pressed')).toBe('false');

        fireEvent.click(toggle!);
        expect(input('Password').type).toBe('text');
        expect(toggle!.getAttribute('aria-pressed')).toBe('true');

        fireEvent.click(toggle!);
        expect(input('Password').type).toBe('password');
        expect(toggle!.getAttribute('aria-pressed')).toBe('false');
    });

    it('keeps the value and does not submit the form', () => {
        const onSubmit = vi.fn();
        render(
            <form onSubmit={onSubmit}>
                <PasswordField label="Password" />
            </form>
        );
        fireEvent.change(input('Password'), { target: { value: 'secret' } });
        fireEvent.click(toggles()[0]!);
        expect(input('Password').value).toBe('secret');
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it('toggles each field on its own, described by its label', () => {
        render(
            <>
                <PasswordField id="new" label="New" />
                <PasswordField label="Confirm" />
            </>
        );
        const describedBy = toggles().map(
            (toggle) =>
                document.getElementById(
                    toggle.getAttribute('aria-describedby')!
                )?.textContent
        );
        expect(describedBy).toEqual(['New', 'Confirm']);

        fireEvent.click(toggles()[1]!);
        expect(input('New').type).toBe('password');
        expect(input('Confirm').type).toBe('text');
    });

    it('disables the button with the field', () => {
        render(<PasswordField label="Password" disabled />);
        expect(toggles()[0]!.disabled).toBe(true);
    });
});
