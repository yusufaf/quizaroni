import { Stop, VolumeUp } from '@mui/icons-material';
import { Link, Tooltip, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import {
    docsLinkProps,
    docsUrl,
    NewTabHint,
} from 'components/DocsLink/DocsLink';
import { dateLocale } from 'i18n/languages';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listen, stopCardAudio, useIsListening } from 'shared/audio/cardAudio';
import type { GetUserResponse } from 'shared/types';
import type { ListenText } from 'shared/utilities/cardLanguage';
import { languageName } from 'shared/utilities/languageNames';
import { Item, PlayButton } from './playButton';

/** Reads one side of a card aloud in the side's own language. */
const ListenButton = ({ text, lang }: ListenText) => {
    const { t } = useTranslation();
    // Read on click: subscribing here would re-render every card of a set when
    // the user loads.
    const queryClient = useQueryClient();
    const listening = useIsListening({ text, lang });
    const [problem, setProblem] = useState<'noVoice' | 'failed'>();
    const mine = useRef(false);
    useEffect(() => {
        setProblem(undefined);
        return () => {
            if (mine.current) stopCardAudio();
            mine.current = false;
        };
    }, [text, lang]);

    const start = async () => {
        setProblem(undefined);
        mine.current = true;
        const outcome = await listen(
            { text, lang },
            queryClient.getQueryData<GetUserResponse>(['user'])?.user?.metadata
                ?.ttsVoice
        );
        // Something else is playing by now, or another card is shown.
        if (outcome === 'stopped') return;
        const shown = mine.current;
        mine.current = false;
        if (shown && (outcome === 'noVoice' || outcome === 'failed')) {
            setProblem(outcome);
        }
    };

    const label = listening
        ? t('cardAudio.stopListening')
        : t('cardAudio.listen', { text });
    return (
        <Item>
            <Tooltip title={listening ? label : t('cardAudio.listenShort')}>
                <PlayButton
                    type="button"
                    aria-label={label}
                    onClick={() => {
                        if (listening) stopCardAudio();
                        else void start();
                    }}
                >
                    {listening ? <Stop /> : <VolumeUp />}
                </PlayButton>
            </Tooltip>
            <Typography
                variant="caption"
                component="span"
                role="status"
                sx={{ '&:not(:empty)': { ml: '0.5rem' } }}
            >
                {problem === 'failed' && t('cardAudio.failed')}
                {problem === 'noVoice' && (
                    <>
                        {t('cardAudio.noVoice', {
                            language: languageName(lang, dateLocale()),
                        })}{' '}
                        <Link
                            href={docsUrl('/guide/add-a-voice/')}
                            {...docsLinkProps}
                            color="inherit"
                        >
                            {t('cardAudio.addVoice')}
                            <NewTabHint />
                        </Link>
                    </>
                )}
            </Typography>
        </Item>
    );
};

export default ListenButton;
