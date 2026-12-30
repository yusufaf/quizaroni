import { useEffect, useRef, useState } from 'react';
import { Box, Button, Divider, Paper, Stack, Typography } from '@mui/material';
import type { Textbook, TextbookChapter } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import AccountLinks from 'shared/components/AccountLinks/AccountLinks';
import CardText from 'components/CardText/CardText';
import ListenButton from 'components/CardMedia/ListenButton';
import { cardTextProps, listenTo } from 'shared/utilities/cardLanguage';
import { ENGLISH, unitOf } from './textbookSets';

type Props = {
    book: Textbook;
    cards: TextbookChapter['cards'];
    /** How many cards the whole chapter has. */
    total: number;
    /** The chapter's page, to come back to. */
    from: string;
    onClose: () => void;
};

/**
 * A few cards for a visitor without an account. It keeps its own state and
 * stores nothing: progress saved on the device would go to whichever account
 * signs in there next.
 */
const TryCards = ({ book, cards, total, from, onClose }: Props) => {
    const { t } = useTranslation();
    const [index, setIndex] = useState(0);
    const [isShown, setIsShown] = useState(false);
    const card = cards[index];
    const isDone = !card;
    const languages = book.languages ?? ENGLISH;
    const listen = (side: 'term' | 'definition') => {
        const reading = card && listenTo(languages, side, card[side]);
        return reading && <ListenButton {...reading} />;
    };
    const panelRef = useRef<HTMLDivElement>(null);
    // The buttons here come and go, and focus would go with them.
    useEffect(() => panelRef.current?.focus(), [isDone]);

    const goTo = (next: number) => {
        setIndex(next);
        setIsShown(false);
    };

    return (
        <Paper
            variant="outlined"
            ref={panelRef}
            tabIndex={-1}
            role="group"
            aria-label={t('textbooks.tryCards', { count: cards.length })}
            sx={{
                p: { xs: 2, sm: 3 },
                overflowWrap: 'anywhere',
                '&:focus': { outline: 'none' },
            }}
        >
            <Box aria-live="polite" sx={{ minHeight: card && '11rem' }}>
                {card ? (
                    <>
                        <Typography variant="body2" color="text.secondary">
                            {t('textbooks.tryPosition', {
                                number: index + 1,
                                total: cards.length,
                            })}
                        </Typography>
                        <Typography
                            variant="h6"
                            component="p"
                            {...cardTextProps(languages, 'term')}
                        >
                            <CardText text={card.term} />
                        </Typography>
                        {listen('term')}
                        {isShown && (
                            <>
                                <Divider sx={{ my: 1.5 }} />
                                <Typography
                                    {...cardTextProps(languages, 'definition')}
                                >
                                    <CardText text={card.definition} />
                                </Typography>
                                {listen('definition')}
                            </>
                        )}
                    </>
                ) : (
                    <Typography sx={{ mb: 2 }}>
                        {t('textbooks.tryDone', {
                            ...unitOf(book),
                            count: total,
                        })}
                    </Typography>
                )}
            </Box>
            {isDone && <AccountLinks from={from} finish />}
            <Stack
                direction="row"
                useFlexGap
                flexWrap="wrap"
                gap={1}
                sx={{
                    mt: isDone ? 1 : 2,
                    justifyContent: isDone ? 'center' : null,
                }}
            >
                {isDone ? (
                    <Button onClick={() => goTo(0)}>
                        {t('textbooks.tryAgain')}
                    </Button>
                ) : (
                    <Button
                        variant="contained"
                        onClick={() =>
                            isShown ? goTo(index + 1) : setIsShown(true)
                        }
                    >
                        {t(
                            isShown
                                ? 'textbooks.tryNext'
                                : 'textbooks.showAnswer'
                        )}
                    </Button>
                )}
                <Button onClick={onClose}>{t('textbooks.showAllCards')}</Button>
            </Stack>
        </Paper>
    );
};

export default TryCards;
