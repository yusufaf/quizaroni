import { Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import CardText from 'components/CardText/CardText';
import type { cardTextProps } from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';

type Props = {
    answer: string;
    textProps: ReturnType<typeof cardTextProps>;
    /** When something around it already has the label as its name. */
    isLabelHidden?: boolean;
};

/** A card's answer under its label, once Type & Write may show it. */
const AnswerText = ({ answer, textProps, isLabelHidden }: Props) => {
    const { t } = useTranslation('study');
    return (
        <>
            <Typography
                variant="body2"
                color="text.secondary"
                textAlign="center"
                aria-hidden={isLabelHidden}
            >
                {t('typeWriteStudy.correctAnswer')}
            </Typography>
            <Typography
                variant="h6"
                component="p"
                {...textProps}
                sx={{ textAlign: 'center', ...cardTextSx }}
            >
                <CardText text={answer} />
            </Typography>
        </>
    );
};

export default AnswerText;
