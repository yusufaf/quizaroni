import { Dispatch, SetStateAction } from 'react';
import { Dialog } from '@mui/material/';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import ImportFlow from 'components/ImportFlow/ImportFlow';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { Card } from 'shared/types';
import type { ImportFormat } from 'utilities/importUtils';
import { trackEvent } from '../../../analytics/events';

type Props = {
    setShowImportModal: Dispatch<SetStateAction<boolean>>;
    onImportCards: (cards: Card[]) => void;
    existingCards?: Card[];
};

const ImportCardsModal = ({
    setShowImportModal,
    onImportCards,
    existingCards,
}: Props) => {
    const { t } = useTranslation();

    const onClose = () => setShowImportModal(false);

    const handleImport = (cards: Card[], format: ImportFormat) => {
        onImportCards(cards);
        // This dialog always appends to the set being edited. 'create' is for
        // the import page that makes new sets (#573).
        trackEvent('import-completed', { format, sets: 1, mode: 'append' });
        toast.success(
            t('create.successfullyImported', { count: cards.length })
        );
        setShowImportModal(false);
    };

    return (
        <Dialog open={true} onClose={onClose} fullWidth maxWidth="md">
            <StandardDialogTitle
                title={t('create.importCards')}
                onClose={onClose}
            />
            <ImportFlow
                mode="append"
                existingCards={existingCards}
                onImport={handleImport}
            />
        </Dialog>
    );
};

export default ImportCardsModal;
