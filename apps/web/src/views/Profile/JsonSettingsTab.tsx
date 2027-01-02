import {
    useState,
    useEffect,
    useMemo,
    useCallback,
    useRef,
    useId,
} from 'react';
import {
    Alert,
    Box,
    Chip,
    IconButton,
    Tooltip,
    Typography,
} from '@mui/material';
import { LoadingButton } from '@mui/lab';
import {
    Save as SaveIcon,
    Restore as RestoreIcon,
    FileDownload as DownloadIcon,
    FileUpload as UploadIcon,
} from '@mui/icons-material';
import { styled } from '@mui/system';
import { alpha } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { SERVER_MANAGED_USER_METADATA_KEYS } from '@quizaroni/shared-types';
import { User } from 'shared/types';
import { useUpdateUserMetadata } from 'state/api/usersAPI';
import { EditableUserMetadataSchema } from 'shared/schemas';
import { downloadFile } from 'utilities/general';
import { AccountViewContainer } from './ProfileStyles';
import { toast } from 'react-toastify';

const EditorContainer = styled(Box)(({ theme }) => ({
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
    height: '100%',
}));

const EditorHeader = styled(Box)({
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '0.5rem 1rem',
});

export const StyledTextarea = styled('textarea')<{ hasError: boolean }>(
    ({ theme, hasError }) => ({
        width: '100%',
        minHeight: '30rem',
        padding: '1rem',
        fontFamily:
            '"Fira Code", "Cascadia Code", "JetBrains Mono", "Consolas", monospace',
        fontSize: '0.875rem',
        lineHeight: '1.5',
        tabSize: 4,
        backgroundColor: theme.palette.other.codeBg,
        color: theme.palette.other.codeFg,
        border: `1px solid ${hasError ? theme.palette.error.main : theme.palette.divider}`,
        borderRadius: '0.5rem',
        outline: 'none',
        resize: 'vertical',
        transition: 'border-color 0.2s ease',
        '&:focus': {
            borderColor: hasError
                ? theme.palette.error.main
                : theme.palette.primary.main,
            boxShadow: `0 0 0 2px ${alpha(
                hasError
                    ? theme.palette.error.main
                    : theme.palette.primary.main,
                0.2
            )}`,
        },
        '&::selection': {
            backgroundColor: alpha(theme.palette.primary.main, 0.267),
        },
    })
);

export const ErrorList = styled(Box)(({ theme }) => ({
    maxHeight: '8rem',
    overflowY: 'auto',
    padding: '0.75rem',
    backgroundColor: alpha(theme.palette.error.main, 0.12),
    border: `1px solid ${theme.palette.error.main}`,
    borderRadius: '0.25rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
}));

const ButtonRow = styled(Box)({
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.75rem',
    alignItems: 'center',
});

// Shows only the keys the save schema accepts, so the two can't drift.
const formatMetadataForEditor = (metadata: User['metadata']): string => {
    const filtered = Object.fromEntries(
        Object.entries(metadata).filter(([key]) =>
            Object.hasOwn(EditableUserMetadataSchema.shape, key)
        )
    );
    return JSON.stringify(filtered, null, 4);
};

// Settings files exported before #207 include gamification and
// customAchievements, which the editor no longer accepts.
const withoutServerManagedKeys = (parsed: unknown): unknown =>
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? Object.fromEntries(
              Object.entries(parsed).filter(
                  ([key]) =>
                      !(
                          SERVER_MANAGED_USER_METADATA_KEYS as readonly string[]
                      ).includes(key)
              )
          )
        : parsed;

type ValidationError = {
    path: string;
    message: string;
};

const validateJson = (
    jsonString: string
): { data: Record<string, any> | null; errors: ValidationError[] } => {
    let parsed: any;
    try {
        parsed = JSON.parse(jsonString);
    } catch (e) {
        return {
            data: null,
            errors: [{ path: '', message: (e as Error).message }],
        };
    }

    if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
    ) {
        return {
            data: null,
            errors: [{ path: '', message: 'Root value must be an object' }],
        };
    }

    const result = EditableUserMetadataSchema.safeParse(parsed);

    if (result.success) {
        return { data: parsed, errors: [] };
    }

    const errors: ValidationError[] = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
    }));

    return { data: null, errors };
};

const indentJson = (editor: HTMLTextAreaElement) => {
    const {
        value,
        selectionStart: start,
        selectionEnd: end,
        selectionDirection,
    } = editor;
    const indent = '    ';
    const from =
        start === end ? start : value.slice(0, start).lastIndexOf('\n') + 1;
    const selected = value.slice(from, end);
    // A trailing newline puts the selection just before the next line.
    const text = indent + selected.replace(/\n(?!$)/g, '\n' + indent);

    // A native edit keeps the whole indent in the browser's undo history.
    editor.setSelectionRange(from, end);
    if (!document.execCommand?.('insertText', false, text)) {
        editor.setRangeText(text, from, end, 'end');
        editor.dispatchEvent(new Event('input', { bubbles: true }));
    }

    editor.setSelectionRange(
        start === from && start !== end ? start : start + indent.length,
        from + text.length,
        selectionDirection
    );
};

type Props = {
    userData: User;
};

const JsonSettingsTab = ({ userData }: Props) => {
    const { t } = useTranslation();
    const { mutateAsync: updateUserMetadata } = useUpdateUserMetadata();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const releaseTab = useRef(false);
    const hintId = useId();
    const errorsId = useId();

    const originalJson = useMemo(
        () => formatMetadataForEditor(userData.metadata),
        [userData.metadata]
    );

    const [editorValue, setEditorValue] = useState(originalJson);
    const [errors, setErrors] = useState<ValidationError[]>([]);
    const [isSaving, setIsSaving] = useState(false);

    // Sync when external data changes (e.g. after save invalidates cache)
    useEffect(() => {
        setEditorValue(formatMetadataForEditor(userData.metadata));
        setErrors([]);
    }, [userData.metadata]);

    const isDirty = editorValue !== originalJson;

    const handleChange = useCallback(
        (e: React.ChangeEvent<HTMLTextAreaElement>) => {
            const value = e.target.value;
            setEditorValue(value);

            // Live validation
            const { errors: newErrors } = validateJson(value);
            setErrors(newErrors);
        },
        []
    );

    const handleReset = useCallback(() => {
        setEditorValue(originalJson);
        setErrors([]);
    }, [originalJson]);

    const handleSave = useCallback(async () => {
        const { data, errors: validationErrors } = validateJson(editorValue);
        if (validationErrors.length > 0 || !data) {
            setErrors(validationErrors);
            return;
        }

        setIsSaving(true);
        try {
            await updateUserMetadata({ updates: data });
            toast.success(t('profile.jsonSettingsSaved'));
        } catch {
            toast.error(t('profile.jsonSettingsSaveFailed'));
        } finally {
            setIsSaving(false);
        }
    }, [editorValue, updateUserMetadata, t]);

    const handleDownload = useCallback(() => {
        downloadFile(
            editorValue,
            `quizaroni-settings.json`,
            'application/json'
        );
    }, [editorValue]);

    const handleImport = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = (event) => {
                const content = event.target?.result as string;

                // Try to pretty-print if valid JSON
                try {
                    const parsed = withoutServerManagedKeys(
                        JSON.parse(content)
                    );
                    const formatted = JSON.stringify(parsed, null, 4);
                    setEditorValue(formatted);
                    const { errors: newErrors } = validateJson(formatted);
                    setErrors(newErrors);
                } catch {
                    // Still load the raw content so the user sees the parse error
                    setEditorValue(content);
                    const { errors: newErrors } = validateJson(content);
                    setErrors(newErrors);
                }
            };
            reader.readAsText(file);

            // Reset so the same file can be re-imported
            e.target.value = '';
        },
        []
    );

    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
            // Escape lets the next Tab move focus instead of indenting.
            const leaveEditor = releaseTab.current;
            releaseTab.current = e.key === 'Escape';

            // Ctrl/Cmd+S to save
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                if (isDirty && errors.length === 0) {
                    handleSave();
                }
            }

            if (
                e.key === 'Tab' &&
                !leaveEditor &&
                !e.shiftKey &&
                !e.ctrlKey &&
                !e.altKey &&
                !e.metaKey
            ) {
                e.preventDefault();
                indentJson(e.currentTarget);
            }
        },
        [isDirty, errors, handleSave]
    );

    return (
        <AccountViewContainer>
            <EditorContainer>
                <EditorHeader>
                    <Box
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.75rem',
                        }}
                    >
                        <Typography variant="h6" component="h2">
                            {t('profile.jsonSettingsTitle')}
                        </Typography>
                        {isDirty && (
                            <Chip
                                label={t('profile.unsavedChanges')}
                                color="warning"
                                size="small"
                                variant="outlined"
                            />
                        )}
                    </Box>
                    <ButtonRow>
                        <Tooltip title={t('profile.importSettings')}>
                            <IconButton
                                size="small"
                                onClick={() => fileInputRef.current?.click()}
                            >
                                <UploadIcon />
                            </IconButton>
                        </Tooltip>
                        <Tooltip title={t('profile.downloadSettings')}>
                            <IconButton size="small" onClick={handleDownload}>
                                <DownloadIcon />
                            </IconButton>
                        </Tooltip>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".json"
                            hidden
                            onChange={handleImport}
                        />
                        <LoadingButton
                            variant="outlined"
                            startIcon={<RestoreIcon />}
                            onClick={handleReset}
                            disabled={!isDirty}
                            size="small"
                        >
                            {t('profile.resetChanges')}
                        </LoadingButton>
                        <LoadingButton
                            variant="contained"
                            startIcon={<SaveIcon />}
                            onClick={handleSave}
                            loading={isSaving}
                            disabled={!isDirty || errors.length > 0}
                            size="small"
                        >
                            {t('profile.saveSettings')}
                        </LoadingButton>
                    </ButtonRow>
                </EditorHeader>

                <Typography id={hintId} variant="body2" color="text.secondary">
                    {t('profile.jsonSettingsDescription')}
                </Typography>

                {errors.length > 0 && (
                    <ErrorList id={errorsId}>
                        {errors.map((error, i) => (
                            <Typography
                                key={i}
                                variant="caption"
                                color="error"
                                sx={{ fontFamily: 'monospace' }}
                            >
                                {error.path ? `${error.path}: ` : ''}
                                {error.message}
                            </Typography>
                        ))}
                    </ErrorList>
                )}

                <StyledTextarea
                    aria-label={t('profile.jsonSettingsTitle')}
                    aria-describedby={
                        errors.length > 0 ? `${hintId} ${errorsId}` : hintId
                    }
                    aria-invalid={errors.length > 0}
                    value={editorValue}
                    onChange={handleChange}
                    onKeyDown={handleKeyDown}
                    onBlur={() => {
                        releaseTab.current = false;
                    }}
                    hasError={errors.length > 0}
                    spellCheck={false}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                />

                <Alert severity="info" variant="outlined">
                    {t('profile.jsonSettingsExcludedNote')}
                </Alert>
            </EditorContainer>
        </AccountViewContainer>
    );
};

export default JsonSettingsTab;
