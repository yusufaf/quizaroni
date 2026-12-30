import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    Alert,
    Box,
    Button,
    Stack,
    TextField,
    ThemeProvider,
    Typography,
} from '@mui/material';
import { OrgBrandView } from 'shared/components/OrgBrand/OrgBrand';
import UnsavedChangesDialog from 'shared/components/UnsavedChangesDialog/UnsavedChangesDialog';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';
import { useUnsavedChangesGuard } from 'shared/hooks/useUnsavedChangesGuard';
import { dark, light } from 'shared/theme/themes';
import { prepareImageForUpload } from 'utilities/avatarUtils';
import {
    type Branding,
    useBrandingQuery,
    useUpdateBranding,
} from 'state/api/brandingAPI';

const NAME_MAX = 60;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
// The server's limit. The target is lower, because shrinking stops near it.
const LOGO_MAX_BYTES = 128 * 1024;
const LOGO_TARGET_MB = 0.11;
const LOGO_MAX_SIDE = 256;

const PREVIEW_THEMES = [
    { key: 'light', theme: light },
    { key: 'dark', theme: dark },
] as const;

type LogoError = 'logoType' | 'logoUnreadable' | 'logoTooLarge';

const base64Of = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);

const Previews = ({ branding }: { branding: Branding }) => {
    const { t } = useTranslation('admin');
    return (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            {PREVIEW_THEMES.map(({ key, theme }) => (
                <Box key={key} sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="caption" color="text.secondary">
                        {key === 'light'
                            ? t('branding.previewLight')
                            : t('branding.previewDark')}
                    </Typography>
                    <ThemeProvider theme={theme}>
                        <Box
                            sx={{
                                bgcolor: 'background.paper',
                                color: 'text.primary',
                                border: 1,
                                borderColor: 'divider',
                                borderRadius: 1,
                                p: 2,
                                minHeight: 66,
                            }}
                        >
                            <OrgBrandView branding={branding} compact />
                        </Box>
                    </ThemeProvider>
                </Box>
            ))}
        </Stack>
    );
};

const BrandingForm = ({ initial }: { initial: Branding }) => {
    const { t } = useTranslation(['admin', 'common']);
    const [saved, setSaved] = useState(initial);
    const [name, setName] = useState(initial.name ?? '');
    const [logo, setLogo] = useState(initial.logo);
    const [nameMissing, setNameMissing] = useState(false);
    const [logoError, setLogoError] = useState<LogoError | null>(null);
    const [preparing, setPreparing] = useState(false);
    const nameRef = useRef<HTMLInputElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const chooseRef = useRef<HTMLButtonElement>(null);
    const update = useUpdateBranding();

    const trimmed = name.trim();
    const logoChanged = logo !== saved.logo;
    const dirty = trimmed !== (saved.name ?? '') || logoChanged;
    const busy = preparing || update.isPending;
    const { blocker } = useUnsavedChangesGuard(dirty);

    const onChange = () => {
        setNameMissing(false);
        update.reset();
    };

    const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        // Or choosing the same file again wouldn't count as a change.
        event.target.value = '';
        if (!file) return;
        onChange();
        setLogoError(null);
        if (!LOGO_TYPES.includes(file.type)) {
            setLogoError('logoType');
            return;
        }
        setPreparing(true);
        try {
            const { base64, contentType } = await prepareImageForUpload(
                file,
                LOGO_TARGET_MB,
                LOGO_MAX_SIDE
            );
            if (atob(base64).length > LOGO_MAX_BYTES) {
                setLogoError('logoTooLarge');
            } else {
                setLogo(`data:${contentType};base64,${base64}`);
            }
        } catch {
            setLogoError('logoUnreadable');
        } finally {
            setPreparing(false);
        }
    };

    const onRemove = () => {
        onChange();
        setLogoError(null);
        setLogo(null);
        // The button that had focus is gone.
        chooseRef.current?.focus();
    };

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy || !dirty) return;
        if (trimmed === '' && logo) {
            setNameMissing(true);
            nameRef.current?.focus();
            return;
        }
        try {
            const result = await update.mutateAsync({
                name: trimmed,
                ...(logoChanged && { logo: logo && base64Of(logo) }),
            });
            setSaved(result);
            setName(result.name ?? '');
            setLogo(result.logo);
        } catch {
            // Shown from update.isError below; the draft stays.
        }
    };

    return (
        <Stack
            component="form"
            noValidate
            onSubmit={onSubmit}
            spacing={2}
            sx={{ alignItems: 'stretch' }}
        >
            <TextField
                id="branding-name"
                inputRef={nameRef}
                label={t('branding.name')}
                value={name}
                size="small"
                inputProps={{ maxLength: NAME_MAX }}
                // Typing during a save would be overwritten by its answer.
                InputProps={{ readOnly: update.isPending }}
                onChange={(e) => {
                    onChange();
                    setName(e.target.value);
                }}
                error={nameMissing}
                helperText={nameMissing ? t('branding.nameMissing') : undefined}
            />
            <Box>
                <Stack direction="row" spacing={1}>
                    {/* aria-disabled, not disabled: disabling the focused
                        button would drop focus to the body. */}
                    <Button
                        ref={chooseRef}
                        variant="outlined"
                        aria-disabled={busy}
                        aria-describedby="branding-logo-hint"
                        onClick={() => !busy && fileRef.current?.click()}
                    >
                        {t('branding.chooseLogo')}
                    </Button>
                    {logo && (
                        <Button
                            aria-disabled={busy}
                            onClick={() => !busy && onRemove()}
                        >
                            {t('branding.removeLogo')}
                        </Button>
                    )}
                </Stack>
                <Typography
                    id="branding-logo-hint"
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: 'block', mt: 1 }}
                >
                    {t('branding.logoHint')}
                </Typography>
                <input
                    ref={fileRef}
                    type="file"
                    accept={LOGO_TYPES.join(',')}
                    onChange={onFile}
                    data-testid="branding-file"
                    hidden
                />
            </Box>
            {logoError && (
                <Alert severity="error" role="alert">
                    {logoError === 'logoType' && t('branding.logoType')}
                    {logoError === 'logoTooLarge' && t('branding.logoTooLarge')}
                    {logoError === 'logoUnreadable' &&
                        t('branding.logoUnreadable')}
                </Alert>
            )}
            {trimmed !== '' && (
                <Box>
                    <Typography variant="body2" sx={{ mb: 1 }}>
                        {dirty
                            ? t('branding.previewUnsaved')
                            : t('branding.preview')}
                    </Typography>
                    <Previews branding={{ name: trimmed, logo }} />
                </Box>
            )}
            {update.isError && (
                <Alert severity="error" role="alert">
                    {t('branding.saveFailed')}
                </Alert>
            )}
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Button
                    type="submit"
                    variant="contained"
                    aria-disabled={busy || !dirty}
                >
                    {t('common:buttons.save')}
                </Button>
                <Typography variant="body2" role="status">
                    {update.isSuccess && !dirty ? t('branding.saved') : ''}
                    {busy && <VisuallyHidden>{t('loading')}</VisuallyHidden>}
                </Typography>
            </Stack>
            {blocker.state === 'blocked' && (
                <UnsavedChangesDialog
                    onStay={blocker.reset}
                    onLeave={blocker.proceed}
                />
            )}
        </Stack>
    );
};

const BrandingSection = () => {
    const { t } = useTranslation('admin');
    const { data, dataUpdatedAt, isError } = useBrandingQuery();
    // 0 until the server has answered: the copy kept in this browser may be
    // old, and saving it back would undo someone's change.
    const fresh = dataUpdatedAt > 0 ? data : undefined;
    return (
        <Stack spacing={2} component="section" aria-labelledby="admin-branding">
            <Typography variant="h5" component="h2" id="admin-branding">
                {t('branding.title')}
            </Typography>
            <Typography variant="body2">{t('branding.intro')}</Typography>
            {fresh ? (
                <BrandingForm initial={fresh} />
            ) : isError ? (
                <Alert severity="error">{t('loadFailed')}</Alert>
            ) : (
                <Typography variant="body2">{t('loading')}</Typography>
            )}
        </Stack>
    );
};

export default BrandingSection;
