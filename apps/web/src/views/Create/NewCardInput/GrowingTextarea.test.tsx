// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import GrowingTextarea from './GrowingTextarea';

afterEach(cleanup);

const field = () => screen.getByRole<HTMLTextAreaElement>('textbox');
const sizer = () => field().parentElement!.getAttribute('data-value');

it('hands out the textarea and reports typing', () => {
    const ref = createRef<HTMLTextAreaElement>();
    const onChange = vi.fn();
    render(<GrowingTextarea ref={ref} value="one" onChange={onChange} />);
    expect(ref.current).toBe(field());
    fireEvent.change(field(), { target: { value: 'two' } });
    expect(onChange).toHaveBeenCalledTimes(1);
});

it('sizes itself by its text, or by the placeholder when empty', () => {
    const show = (value: string) => (
        <GrowingTextarea
            value={value}
            placeholder="Enter a term"
            onChange={vi.fn()}
        />
    );
    const { rerender } = render(show('one\ntwo'));
    expect(sizer()).toBe('one\ntwo');
    rerender(show(''));
    expect(sizer()).toBe('Enter a term');
});
