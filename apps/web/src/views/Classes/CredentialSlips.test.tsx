// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import { render } from '@testing-library/react';
import CredentialSlips from './CredentialSlips';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

const styles = () =>
    [...document.querySelectorAll('style')]
        .map(
            (s) =>
                s.textContent +
                [...(s.sheet?.cssRules ?? [])].map((r) => r.cssText).join('')
        )
        .join('')
        .replace(/\s/g, '');

describe('CredentialSlips', () => {
    it('prints outside the app, with the slip margin', () => {
        render(
            <CredentialSlips
                className="Biology"
                students={[
                    {
                        userId: 'u1',
                        name: 'Ada',
                        username: 'ada',
                        password: 'pw-1',
                    },
                ]}
                signInUrl="http://localhost/login"
            />
        );
        const slips = document.querySelector('.qz-print-only');
        expect(slips?.parentElement).toBe(document.body);
        expect(slips?.textContent).toContain('pw-1');
        expect(styles()).toMatch(/@page\{margin:12mm;?\}/);
    });
});
