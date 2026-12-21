import {
    Box,
    Button,
    Dialog,
    DialogContent,
    DialogContentText,
    Paper,
    Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { cardTextSx } from 'shared/styles/cardText';
import type { Card } from 'shared/types';
import type { StudysetConflict } from 'shared/utilities/mergeStudyset';
import { StyledDialogActions } from 'styles/AppStyles';

type Props = {
    conflicts: StudysetConflict[];
    onKeep: (prefer: 'mine' | 'theirs') => void;
    onClose: () => void;
};

const colorsDiffer = (mine: Card, theirs: Card) =>
    (mine.backgroundColor ?? '') !== (theirs.backgroundColor ?? '') ||
    (mine.textColor ?? '') !== (theirs.textColor ?? '');

const conflictKey = (conflict: StudysetConflict) => {
    if (conflict.kind === 'card') return conflict.cardUUID;
    return conflict.kind === 'field' ? conflict.field : conflict.kind;
};

/** Asks which version to keep where this save and another both changed a set. */
const SaveConflictDialog = ({ conflicts, onKeep, onClose }: Props) => {
    const { t } = useTranslation();

    const cardText = (card: Card | null) =>
        card ? (
            <>
                <Typography fontWeight="bold" sx={cardTextSx}>
                    {card.term}
                </Typography>
                <Typography variant="body2" sx={cardTextSx}>
                    {card.definition}
                </Typography>
            </>
        ) : (
            <Typography fontStyle="italic">
                {t('create.conflict.deleted')}
            </Typography>
        );

    const versions = (mine: React.ReactNode, theirs: React.ReactNode) => (
        <Box
            sx={{
                display: 'grid',
                gap: 2,
                gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
            }}
        >
            {(
                [
                    ['create.conflict.yours', mine],
                    ['create.conflict.theirs', theirs],
                ] as const
            ).map(([label, version]) => (
                <div key={label}>
                    <Typography variant="caption" color="text.secondary">
                        {t(label)}
                    </Typography>
                    {version}
                </div>
            ))}
        </Box>
    );

    const describe = (conflict: StudysetConflict) => {
        if (conflict.kind === 'order') {
            return <Typography>{t('create.conflict.order')}</Typography>;
        }
        if (conflict.kind === 'field') {
            return (
                <>
                    <Typography variant="subtitle2">
                        {t(`create.${conflict.field}`)}
                    </Typography>
                    {versions(
                        <Typography sx={cardTextSx}>{conflict.mine}</Typography>,
                        <Typography sx={cardTextSx}>
                            {conflict.theirs}
                        </Typography>
                    )}
                </>
            );
        }
        return (
            <>
                {versions(cardText(conflict.mine), cardText(conflict.theirs))}
                {conflict.mine &&
                    conflict.theirs &&
                    colorsDiffer(conflict.mine, conflict.theirs) && (
                        <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mt: 1 }}
                        >
                            {t('create.conflict.colorsDiffer')}
                        </Typography>
                    )}
            </>
        );
    };

    return (
        <Dialog
            open
            onClose={onClose}
            aria-describedby="save-conflict-body"
            fullWidth
            maxWidth="sm"
        >
            <StandardDialogTitle
                title={t('create.conflict.title')}
                onClose={onClose}
            />
            <DialogContent>
                <DialogContentText id="save-conflict-body">
                    {t('create.conflict.body')}
                </DialogContentText>
                <Box component="ul" sx={{ listStyle: 'none', p: 0, mb: 0 }}>
                    {conflicts.map((conflict) => (
                        <Paper
                            key={conflictKey(conflict)}
                            component="li"
                            variant="outlined"
                            sx={{ p: 2, mt: 1 }}
                        >
                            {describe(conflict)}
                        </Paper>
                    ))}
                </Box>
            </DialogContent>
            <StyledDialogActions sx={{ flexWrap: 'wrap' }}>
                <Button variant="text" onClick={onClose}>
                    {t('buttons.cancel')}
                </Button>
                <Button variant="outlined" onClick={() => onKeep('theirs')}>
                    {t('create.conflict.keepTheirs')}
                </Button>
                <Button variant="contained" onClick={() => onKeep('mine')}>
                    {t('create.conflict.keepMine')}
                </Button>
            </StyledDialogActions>
        </Dialog>
    );
};

export default SaveConflictDialog;
