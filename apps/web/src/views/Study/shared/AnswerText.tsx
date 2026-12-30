import { Typography } from '@mui/material';
import CardText from 'components/CardText/CardText';
import type { cardTextProps } from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';

type Props = {
    label: string;
    answer: string;
    textProps: ReturnType<typeof cardTextProps>;
    /** When something around it already has the label as its name. */
    isLabelHidden?: boolean;
};

/** A card's answer under its label, once Type & Write may show it. */
const AnswerText = ({ label, answer, textProps, isLabelHidden }: Props) => {
    return (
        <>
            <Typography
                variant="body2"
                color="text.secondary"
                textAlign="center"
                aria-hidden={isLabelHidden}
            >
                {label}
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
