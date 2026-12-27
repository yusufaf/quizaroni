import { Box, Button, ButtonBase, TextField, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { stringSimilarity } from 'shared/utilities/stringSimilarity';
import { FIRST_REVIEW_DAYS } from '../reviewDays';

type Message = { text: string; attempt: number };

const useMessage = () => {
    const [message, setMessage] = useState<Message>({ text: '', attempt: 0 });
    const say = (text: string) =>
        setMessage(({ attempt }) => ({ text, attempt: attempt + 1 }));
    return [message, say] as const;
};

const Status = ({ message }: { message: Message }) => (
    <Typography
        role="status"
        sx={{ minHeight: '1.5em', fontWeight: 600, textAlign: 'center' }}
    >
        {/* A new element each time, so the same answer twice in a row is
            still announced. */}
        <span key={message.attempt}>{message.text}</span>
    </Typography>
);

const CardText = ({
    children,
    lang,
    plain,
}: {
    children: string;
    lang?: string;
    plain?: boolean;
}) => (
    <Typography
        lang={lang}
        sx={{
            fontWeight: plain ? 400 : 700,
            fontSize: { xs: '1.65em', md: '2.1em' },
            lineHeight: 1.15,
            textAlign: 'center',
            overflowWrap: 'anywhere',
        }}
    >
        {children}
    </Typography>
);

const Middle = ({ children }: { children: ReactNode }) => (
    <Box
        sx={{
            flex: '1 1 auto',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: '0.375rem',
            minHeight: '7.5rem',
        }}
    >
        {children}
    </Box>
);

const Choice = ({
    children,
    on,
    filled = on,
    lang,
    onClick,
}: {
    children: string;
    on: boolean;
    filled?: boolean;
    lang?: string;
    onClick: () => void;
}) => {
    const { accentFill } = useTheme().palette.other;
    return (
        <ButtonBase
            aria-pressed={on}
            lang={lang}
            onClick={onClick}
            sx={{
                minHeight: '3.25rem',
                width: '100%',
                padding: '0.375rem 0.5rem',
                border: '2px solid',
                borderColor: on ? 'text.primary' : 'text.disabled',
                borderRadius: '0.625rem',
                fontFamily: 'inherit',
                fontWeight: 600,
                fontSize: { xs: '1.0625rem', md: '1.1875rem' },
                lineHeight: 1.2,
                overflowWrap: 'anywhere',
                color: filled ? accentFill.contrastText : 'text.primary',
                backgroundColor: filled ? accentFill.main : 'transparent',
                boxShadow:
                    on && !filled ? 'inset 0 0 0 1px currentColor' : 'none',
                '&:hover': filled ? {} : { borderColor: 'text.primary' },
            }}
        >
            {children}
        </ButtonBase>
    );
};

const Grid = ({
    columns,
    children,
}: {
    columns: number;
    children: ReactNode;
}) => (
    <Box
        sx={{
            display: 'grid',
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            gap: '0.625rem',
        }}
    >
        {children}
    </Box>
);

const Term = () => {
    const { t } = useTranslation();
    return (
        <Middle>
            <CardText lang={t('landing.sample.termLanguage')}>
                {t('landing.sample.term')}
            </CardText>
        </Middle>
    );
};

export const FlashcardDemo = () => {
    const { t } = useTranslation();
    const [turned, setTurned] = useState(false);
    return (
        <>
            <Box aria-live="polite" sx={{ flex: '1 1 auto', display: 'grid' }}>
                <Middle>
                    <CardText
                        plain={turned}
                        lang={
                            turned
                                ? undefined
                                : t('landing.sample.termLanguage')
                        }
                    >
                        {turned
                            ? t('landing.sample.definition')
                            : t('landing.sample.term')}
                    </CardText>
                </Middle>
            </Box>
            <Button
                variant="contained"
                size="large"
                onClick={() => setTurned(!turned)}
            >
                {turned
                    ? t('landing.card.showTerm')
                    : t('landing.card.showDefinition')}
            </Button>
        </>
    );
};

export const MultipleChoiceDemo = () => {
    const { t } = useTranslation();
    const [picked, setPicked] = useState<number>();
    const [message, say] = useMessage();
    const right = 1;
    const pick = (i: number) => {
        setPicked(i);
        say(i === right ? t('landing.modes.right') : t('landing.modes.wrong'));
    };
    const options = [
        t('landing.sample.wrong1'),
        t('landing.sample.definition'),
        t('landing.sample.wrong2'),
        t('landing.sample.wrong3'),
    ];
    return (
        <>
            <Term />
            <Grid columns={2}>
                {options.map((option, i) => (
                    <Choice
                        key={option}
                        on={picked === i}
                        filled={picked === i && i === right}
                        onClick={() => pick(i)}
                    >
                        {option}
                    </Choice>
                ))}
            </Grid>
            <Status message={message} />
        </>
    );
};

const DEFINITION_ORDER = [2, 0, 1];

export const MatchingDemo = () => {
    const { t } = useTranslation();
    const [picked, setPicked] = useState<number>();
    const [matched, setMatched] = useState<number[]>([]);
    const [message, say] = useMessage();
    const pairs = [
        [t('landing.sample.pair1Term'), t('landing.sample.pair1Definition')],
        [t('landing.sample.pair2Term'), t('landing.sample.pair2Definition')],
        [t('landing.sample.pair3Term'), t('landing.sample.pair3Definition')],
    ] as const;

    const pickTerm = (i: number) => {
        if (matched.includes(i)) return;
        setPicked(i);
        say('');
    };

    const pickDefinition = (i: number) => {
        if (matched.includes(i)) return;
        if (picked === undefined) {
            say(t('landing.modes.match'));
        } else if (picked !== i) {
            say(t('landing.modes.wrong'));
        } else {
            const next = [...matched, i];
            setMatched(next);
            setPicked(undefined);
            say(
                next.length === pairs.length
                    ? t('landing.modes.matched')
                    : t('landing.modes.right')
            );
        }
    };

    return (
        <>
            <Typography>{t('landing.modes.match')}</Typography>
            <Middle>
                <Grid columns={2}>
                    {DEFINITION_ORDER.flatMap((definition, term) => [
                        <Choice
                            key={`term-${term}`}
                            lang={t('landing.sample.termLanguage')}
                            on={picked === term || matched.includes(term)}
                            filled={matched.includes(term)}
                            onClick={() => pickTerm(term)}
                        >
                            {pairs[term]![0]}
                        </Choice>,
                        <Choice
                            key={`definition-${definition}`}
                            on={matched.includes(definition)}
                            onClick={() => pickDefinition(definition)}
                        >
                            {pairs[definition]![1]}
                        </Choice>,
                    ])}
                </Grid>
            </Middle>
            <Status message={message} />
        </>
    );
};

// The same allowance for typos as Type & Write on its easy setting.
const CLOSE_ENOUGH = 0.75;

export const TypeWriteDemo = () => {
    const { t } = useTranslation();
    const [answer, setAnswer] = useState('');
    const [message, say] = useMessage();
    const inputId = useId();

    const check = (event: FormEvent) => {
        event.preventDefault();
        const typed = answer.trim().toLowerCase();
        if (!typed) return;
        const accepted = [
            t('landing.sample.definition'),
            ...t('landing.sample.accepted').split('|'),
        ];
        const right = accepted.some(
            (text) =>
                stringSimilarity(typed, text.toLowerCase()) >= CLOSE_ENOUGH
        );
        say(right ? t('landing.modes.right') : t('landing.modes.wrong'));
    };

    return (
        <>
            <Term />
            <Box
                component="form"
                onSubmit={check}
                sx={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
            >
                <Box>
                    <Typography
                        component="label"
                        htmlFor={inputId}
                        sx={{ display: 'block', marginBottom: '0.5rem' }}
                    >
                        {t('landing.modes.type')}
                    </Typography>
                    <TextField
                        id={inputId}
                        fullWidth
                        autoComplete="off"
                        value={answer}
                        onChange={(event) => {
                            setAnswer(event.target.value);
                            say('');
                        }}
                    />
                </Box>
                <Button type="submit" variant="contained" size="large">
                    {t('landing.modes.check')}
                </Button>
            </Box>
            <Status message={message} />
        </>
    );
};

const GRADES = ['again', 'hard', 'good', 'easy'] as const;

export const ReviewDemo = () => {
    const { t } = useTranslation();
    const { t: tStudy } = useTranslation('study');
    const [grade, setGrade] = useState<(typeof GRADES)[number]>();
    const [message, say] = useMessage();
    const days = grade && FIRST_REVIEW_DAYS[grade];
    const rate = (key: (typeof GRADES)[number]) => {
        setGrade(key);
        say(t('landing.modes.back', { count: FIRST_REVIEW_DAYS[key] }));
    };
    return (
        <>
            <Middle>
                <Typography
                    lang={t('landing.sample.termLanguage')}
                    sx={{
                        textAlign: 'center',
                        fontSize: '1.2em',
                        color: 'text.secondary',
                    }}
                >
                    {t('landing.sample.term')}
                </Typography>
                <CardText>{t('landing.sample.definition')}</CardText>
            </Middle>
            <Typography sx={{ textAlign: 'center' }}>
                {t('landing.modes.rate')}
            </Typography>
            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: {
                        xs: 'repeat(2, minmax(0, 1fr))',
                        sm: 'repeat(4, minmax(0, 1fr))',
                    },
                    gap: '0.5rem',
                }}
            >
                {GRADES.map((key) => (
                    <Choice
                        key={key}
                        on={grade === key}
                        onClick={() => rate(key)}
                    >
                        {tStudy(`ratings.${key}`)}
                    </Choice>
                ))}
            </Box>
            {/* A noodle as long as the wait until the next review. */}
            <Box aria-hidden="true" sx={{ height: '1rem' }}>
                {days && (
                    <Box
                        data-testid="review-noodle"
                        sx={{
                            boxSizing: 'border-box',
                            height: '0.875rem',
                            width: `${(days / FIRST_REVIEW_DAYS.easy) * 100}%`,
                            border: '2px solid',
                            borderColor: 'text.primary',
                            borderRadius: '0.4375rem',
                            backgroundColor: 'other.accentFill.main',
                            '@media (prefers-reduced-motion: no-preference)': {
                                transition:
                                    'width 420ms cubic-bezier(0.2, 0.7, 0.2, 1)',
                            },
                        }}
                    />
                )}
            </Box>
            <Status message={message} />
        </>
    );
};
