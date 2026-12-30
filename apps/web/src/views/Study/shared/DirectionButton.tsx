import { SwapHoriz } from '@mui/icons-material';
import { Box, Button, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { CardSide } from 'shared/types';

type Props = {
    names: Record<CardSide, string>;
    /** The side the next cards are answered with. */
    answerWith: CardSide;
    /** The card on screen still asks for the other side. */
    isWaiting: boolean;
    onSwitch: (answerWith: CardSide) => void;
};

/** Shows which language is asked for, and switches to the other one. */
const DirectionButton = ({ names, answerWith, isWaiting, onSwitch }: Props) => {
    const { t } = useTranslation('study');
    const other = answerWith === 'term' ? 'definition' : 'term';
    const direction = t('typeWriteStudy.direction', {
        from: names[other],
        to: names[answerWith],
    });
    return (
        <Box sx={{ textAlign: 'center', mb: '1.5rem' }}>
            <Button
                size="small"
                endIcon={<SwapHoriz />}
                aria-label={t('typeWriteStudy.switchDirection', {
                    direction,
                    language: names[other],
                })}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onSwitch(other)}
            >
                {direction}
            </Button>
            <Typography
                variant="caption"
                component="p"
                color="text.secondary"
                role="status"
            >
                {isWaiting && t('typeWriteStudy.startsNextCard')}
            </Typography>
        </Box>
    );
};

export default DirectionButton;
