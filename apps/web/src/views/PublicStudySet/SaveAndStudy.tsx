import { useEffect, useRef } from 'react';
import { BookmarkAddOutlined } from '@mui/icons-material';
import { Button, Paper, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { copyErrorKey } from 'shared/utilities/copyErrorKey';
import { useCopyPublicStudyset, useIsCopying } from 'state/api/studysetsAPI';

type Props = {
    studysetUUID: string;
    /** The copy, if this visit already saved one. */
    copyUUID?: string;
};

/**
 * For someone signed in on a set that isn't theirs: saves a copy and opens it,
 * where every study mode is. Never `disabled`, so keyboard focus stays put.
 */
const SaveAndStudy = ({ studysetUUID, copyUUID }: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { mutateAsync } = useCopyPublicStudyset();
    // Counts the page's other Save button, which can start by itself.
    const isCopying = useIsCopying();
    // isCopying only flips after a render, so a fast double click would
    // otherwise save two copies.
    const inFlight = useRef(false);
    // Someone who has moved on isn't pulled back to the copy.
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const saveAndStudy = async () => {
        if (inFlight.current) return;
        if (copyUUID) {
            void navigate(`/view/${copyUUID}`);
            return;
        }
        if (isCopying) return;
        inFlight.current = true;
        try {
            const { studyset } = await mutateAsync({ studysetUUID });
            toast.success(t('save.success'), {
                position: toast.POSITION.BOTTOM_LEFT,
            });
            if (mounted.current) {
                void navigate(`/view/${studyset.studysetUUID}`);
            }
        } catch (error) {
            toast.error(t(copyErrorKey(error)), {
                position: toast.POSITION.BOTTOM_LEFT,
            });
        } finally {
            inFlight.current = false;
        }
    };

    return (
        <Paper
            variant="outlined"
            sx={{ p: { xs: 2, sm: 3 }, mb: 3, textAlign: 'center' }}
        >
            <Typography sx={{ mb: 1.5 }}>{t('save.studyHint')}</Typography>
            <Button
                variant="contained"
                size="large"
                startIcon={<BookmarkAddOutlined />}
                onClick={() => void saveAndStudy()}
                aria-disabled={isCopying || undefined}
            >
                {t(
                    copyUUID
                        ? 'save.open'
                        : isCopying
                          ? 'save.saving'
                          : 'save.andStudy'
                )}
            </Button>
        </Paper>
    );
};

export default SaveAndStudy;
