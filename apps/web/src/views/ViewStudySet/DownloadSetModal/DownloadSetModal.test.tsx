// @vitest-environment jsdom
import { expect, it, vi } from 'vite-plus/test';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import { createLightTheme } from 'shared/theme/themes';
import { Card, Studyset } from 'shared/types';
import { processImportedCards } from 'shared/utilities/importUtils';
import DownloadSetModal from './DownloadSetModal';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));

// Mocked wholesale for the reason given in ImportCardsModal.test.tsx.
vi.mock('react-router-dom', () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: DEFAULT_USER_RESPONSE }),
}));

const downloadFile = vi.hoisted(() => vi.fn());
vi.mock('shared/utilities/general', async (importOriginal) => ({
    ...(await importOriginal<typeof import('shared/utilities/general')>()),
    downloadFile,
}));

const card: Card = {
    term: 'bonjour',
    definition: 'hello',
    cardUUID: 'card-1',
    categories: ['greetings'],
    files: [],
    notes: [{ text: 'Used before evening', noteUUID: 'note-1' }],
    important: true,
    backgroundColor: '#112233',
    textColor: '#ffffff',
};

it('downloads a JSON set that imports back with its card data', () => {
    const studyset = {
        title: 'French',
        description: '',
        labels: [],
        cards: [card],
    } as unknown as Studyset;
    render(
        <ThemeProvider theme={createLightTheme()}>
            <DownloadSetModal open onClose={vi.fn()} studyset={studyset} />
        </ThemeProvider>
    );

    fireEvent.click(screen.getByLabelText('dialogs.download.includeNotes'));
    fireEvent.click(screen.getByRole('button', { name: 'buttons.download' }));

    const { cards, error } = processImportedCards(
        downloadFile.mock.calls[0]?.[0] as string
    );
    expect(error).toBeNull();
    expect(cards).toEqual([
        {
            ...card,
            cardUUID: expect.any(String),
            notes: [
                { text: 'Used before evening', noteUUID: expect.any(String) },
            ],
        },
    ]);
});
