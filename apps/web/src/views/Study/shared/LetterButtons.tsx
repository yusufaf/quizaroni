import { useMemo, type MouseEvent, type RefObject } from 'react';
import { Button, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { accentedLetters } from 'shared/utilities/accentedLetters';

type Props = {
    /** Every answer of the set on this side, so the letters give nothing away. */
    answers: string[];
    lang: string | undefined;
    fieldRef: RefObject<HTMLTextAreaElement>;
};

/** Types the accented letters a set's answers need, for keyboards without. */
const LetterButtons = ({ answers, lang, fieldRef }: Props) => {
    const { t } = useTranslation('study');
    const letters = useMemo(
        () => accentedLetters(answers, lang),
        [answers, lang]
    );
    if (letters.length === 0) return null;

    const insert = (letter: string) => (e: MouseEvent) => {
        const field = fieldRef.current;
        if (!field) return;
        field.setRangeText(
            letter,
            field.selectionStart,
            field.selectionEnd,
            'end'
        );
        // React takes it as typing, and keeps the cursor where it is.
        field.dispatchEvent(new Event('input', { bubbles: true }));
        // With the keyboard, focus stays for the next letter.
        if (e.detail > 0) field.focus();
    };
    return (
        <Stack
            direction="row"
            flexWrap="wrap"
            useFlexGap
            gap="0.5rem"
            mb="1rem"
            role="group"
            aria-label={t('typeWriteStudy.accentedLetters')}
        >
            {letters.map((letter) => (
                <Button
                    key={letter}
                    variant="outlined"
                    lang={lang}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={insert(letter)}
                    sx={{
                        minWidth: '2.75rem',
                        minHeight: '2.75rem',
                        p: 0,
                        fontSize: '1.125rem',
                        textTransform: 'none',
                    }}
                >
                    {letter}
                </Button>
            ))}
        </Stack>
    );
};

export default LetterButtons;
