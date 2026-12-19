import { Alert, AlertTitle, Box, Typography } from '@mui/material/';
import { useTranslation } from 'react-i18next';
import type { ParseKeys } from 'i18next';
import type {
    ImportRowError,
    ImportRowErrorReason,
} from 'utilities/importUtils';

type Props = {
    errors: ImportRowError[];
};

// Caps the list so a paste with the wrong separator can't flood the dialog.
const ROW_ERROR_LIMIT = 50;

const REASON_KEY: Record<ImportRowErrorReason, ParseKeys<'common'>> = {
    noSeparator: 'create.rowErrorNoSeparator',
    extraColumns: 'create.rowErrorExtraColumns',
    missingTerm: 'create.rowErrorMissingTerm',
    missingDefinition: 'create.rowErrorMissingDefinition',
};

const ImportRowErrorList = ({ errors }: Props) => {
    const { t } = useTranslation();
    const hidden = errors.length - ROW_ERROR_LIMIT;

    return (
        // ImportFlow's status region announces the count.
        <Alert severity="warning" role="none">
            <AlertTitle>
                {t('create.previewRowErrors', { count: errors.length })}
            </AlertTitle>
            <Box
                component="ul"
                sx={{
                    m: 0,
                    pl: '1.25rem',
                    maxHeight: '8rem',
                    overflowY: 'auto',
                }}
            >
                {errors
                    .slice(0, ROW_ERROR_LIMIT)
                    .map(({ row, text, reason }) => (
                        <li key={row}>
                            <strong>{t('create.rowErrorRow', { row })}</strong>{' '}
                            <span>{t(REASON_KEY[reason])}</span>{' '}
                            <Typography
                                component="span"
                                variant="caption"
                                sx={{
                                    fontFamily: 'monospace',
                                    wordBreak: 'break-word',
                                }}
                            >
                                {text}
                            </Typography>
                        </li>
                    ))}
            </Box>
            {hidden > 0 && (
                <Typography variant="caption">
                    {t('create.rowErrorsMore', { count: hidden })}
                </Typography>
            )}
        </Alert>
    );
};

export default ImportRowErrorList;
