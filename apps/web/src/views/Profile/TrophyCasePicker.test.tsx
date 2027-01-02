// @vitest-environment jsdom
import { expect, it } from 'vite-plus/test';
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import 'i18n';
import TrophyCasePicker from './TrophyCasePicker';

const SETS = ['Cells', 'Rivers', 'Verbs', 'Verbs'].map((title, i) => ({
    studysetUUID: `set-${i}`,
    title,
}));

const Harness = ({ initial }: { initial: string[] }) => {
    const [value, setValue] = useState(initial);
    return (
        <>
            <TrophyCasePicker sets={SETS} value={value} onChange={setValue} />
            <output data-testid="value">{value.join()}</output>
        </>
    );
};

const show = (...initial: string[]) => render(<Harness initial={initial} />);
const value = () => screen.getByTestId('value').textContent;
const button = (name: string) => screen.getByRole('button', { name });
const said = () =>
    screen.getAllByRole('status').map((status) => status.textContent);
const input = () =>
    screen.getByRole('combobox', { name: 'Add a set to your trophy case' });

it('moves a set, keeps focus on its button and says where it went', () => {
    show('set-0', 'set-1');
    const down = button('Move Cells down');
    down.focus();
    fireEvent.click(down);
    expect(value()).toBe('set-1,set-0');
    expect(said()).toContain('Cells moved to 2 of 2');
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
        'Move Cells down'
    );
    expect(button('Move Cells down').getAttribute('aria-disabled')).toBe(
        'true'
    );
    fireEvent.click(button('Move Cells down'));
    expect(value()).toBe('set-1,set-0');
});

it('removing moves focus to the next set, then to the field', () => {
    show('set-0', 'set-1');
    fireEvent.click(button('Remove Cells from your trophy case'));
    expect(value()).toBe('set-1');
    expect(document.activeElement).toBe(
        button('Remove Rivers from your trophy case')
    );
    fireEvent.click(button('Remove Rivers from your trophy case'));
    expect(value()).toBe('');
    expect(document.activeElement).toBe(input());
});

it('adds from the sets not picked yet, and takes no more than three', () => {
    show('set-0', 'set-1');
    input().focus();
    fireEvent.change(input(), { target: { value: 'v' } });
    const options = within(screen.getByRole('listbox')).getAllByRole('option');
    // Two sets with one title are two choices.
    expect(options.map((o) => o.textContent)).toEqual(
        ['Rivers', 'Verbs', 'Verbs'].slice(1)
    );
    fireEvent.click(options[1]!);
    expect(value()).toBe('set-0,set-1,set-3');
    expect(said()).toContain('Verbs added to your trophy case');
    expect((input() as HTMLInputElement).value).toBe('');
    expect(screen.getByText('3 of 3 sets')).toBeTruthy();
    fireEvent.change(input(), { target: { value: 'v' } });
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.getAllByText(/Your trophy case is full/)).not.toHaveLength(0);
});

it('leaves out a picked set that is no longer public', () => {
    show('gone', 'set-0');
    expect(screen.getByText('1 of 3 sets')).toBeTruthy();
});
