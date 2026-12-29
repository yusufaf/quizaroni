// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vite-plus/test';
import SetLanguageSelects from './SetLanguageSelects';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

it('reports only the side that changed, and can clear it', () => {
    const onChange = vi.fn();
    render(
        <SetLanguageSelects
            languages={{ termLanguage: 'es' }}
            onChange={onChange}
        />
    );
    const [term, definition] = screen.getAllByRole('combobox');
    expect(term!.textContent).toBe('Spanish');
    expect(definition!.textContent).toBe('setLanguages.notSet');

    fireEvent.mouseDown(definition!);
    fireEvent.click(screen.getByRole('option', { name: 'French' }));
    expect(onChange).toHaveBeenLastCalledWith({ definitionLanguage: 'fr' });

    fireEvent.mouseDown(term!);
    fireEvent.click(
        screen.getByRole('option', { name: 'setLanguages.notSet' })
    );
    expect(onChange).toHaveBeenLastCalledWith({ termLanguage: '' });
});
