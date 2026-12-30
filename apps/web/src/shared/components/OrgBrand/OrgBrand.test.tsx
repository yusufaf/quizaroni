// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vite-plus/test';
import { render, screen } from '@testing-library/react';
import { OrgBrandView } from './OrgBrand';

vi.mock('state/api/brandingAPI', () => ({ useBranding: vi.fn() }));

const NAME = 'XYZ School District';
const LOGO = 'data:image/png;base64,AAAA';

describe('OrgBrandView', () => {
    it('renders nothing without a name', () => {
        const { container } = render(
            <OrgBrandView branding={{ name: null, logo: null }} />
        );
        expect(container.childElementCount).toBe(0);
    });

    it('names the organization once, beside a decorative logo', () => {
        const { container } = render(
            <OrgBrandView branding={{ name: NAME, logo: LOGO }} />
        );
        expect(screen.getAllByText(NAME)).toHaveLength(1);
        expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
    });

    it('keeps the name for screen readers when only the logo shows', () => {
        render(
            <OrgBrandView
                branding={{ name: NAME, logo: LOGO }}
                hideName
                nameId="org"
            />
        );
        expect(getComputedStyle(screen.getByText(NAME)).width).toBe('1px');
        expect(document.getElementById('org')?.textContent).toBe(NAME);
    });

    it('shows the name when there is no logo to show instead', () => {
        render(<OrgBrandView branding={{ name: NAME, logo: null }} hideName />);
        expect(getComputedStyle(screen.getByText(NAME)).width).not.toBe('1px');
    });
});
