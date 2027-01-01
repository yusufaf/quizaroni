// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen } from '@testing-library/react';
import ClampedText from './ClampedText';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// jsdom has no layout: text over 20 characters stands for more than two lines.
const layOut = () => {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(40);
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
        function (this: Element) {
            return this.textContent!.length > 20 ? 100 : 40;
        }
    );
};
const LONG = 'A description that takes more than two lines';

describe('ClampedText', () => {
    afterEach(() => vi.restoreAllMocks());

    it('has no button when the text fits', () => {
        layOut();
        render(<ClampedText text="Short" />);
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('shows the rest and hides it again', () => {
        layOut();
        render(<ClampedText text={LONG} />);
        const button = screen.getByRole('button', {
            name: 'viewStudySet.showMore',
        });
        expect(button.getAttribute('aria-expanded')).toBe('false');
        expect(button.getAttribute('aria-controls')).toBe(
            screen.getByText(LONG).id
        );
        fireEvent.click(button);
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(button.textContent).toBe('viewStudySet.showLess');
        fireEvent.click(button);
        expect(button.textContent).toBe('viewStudySet.showMore');
    });

    it('starts over for another text', () => {
        layOut();
        const { rerender } = render(<ClampedText text={LONG} />);
        fireEvent.click(screen.getByRole('button'));
        rerender(<ClampedText text={`${LONG}, and another`} />);
        expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe(
            'false'
        );
        fireEvent.click(screen.getByRole('button'));
        rerender(<ClampedText text="Short" />);
        expect(screen.queryByRole('button')).toBeNull();
    });
});
