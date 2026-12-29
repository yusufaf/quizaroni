import type { SetLanguages } from '@quizaroni/shared-types';
import { FormHelperText, MenuItem, Stack, TextField } from '@mui/material';
import { dateLocale } from 'i18n/languages';
import { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { languageOptions } from 'shared/utilities/languageNames';

const SIDES = ['termLanguage', 'definitionLanguage'] as const;

type Props = {
    languages: SetLanguages;
    /** Gets only the language that changed. '' stands for "Not set". */
    onChange: (changed: SetLanguages) => void;
};

/** Picks the language each side of a set's cards is in. */
const SetLanguageSelects = ({ languages, onChange }: Props) => {
    const { t } = useTranslation();
    const helperId = useId();
    return (
        <div>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                {SIDES.map((side) => (
                    <LanguageSelect
                        key={side}
                        label={t(`setLanguages.${side}`)}
                        value={languages[side] ?? ''}
                        describedBy={helperId}
                        onChange={(tag) => onChange({ [side]: tag })}
                    />
                ))}
            </Stack>
            <FormHelperText id={helperId} sx={{ ml: 0.5 }}>
                {t('setLanguages.hint')}
            </FormHelperText>
        </div>
    );
};

const LanguageSelect = ({
    label,
    value,
    describedBy,
    onChange,
}: {
    label: string;
    value: string;
    describedBy: string;
    onChange: (tag: string) => void;
}) => {
    const { t } = useTranslation();
    const locale = dateLocale();
    const id = useId();
    const options = useMemo(
        () => languageOptions(locale, value),
        [locale, value]
    );
    return (
        <TextField
            select
            id={id}
            label={label}
            size="small"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            InputLabelProps={{ shrink: true }}
            SelectProps={{
                displayEmpty: true,
                MenuProps: { slotProps: { paper: { sx: { maxHeight: 360 } } } },
                SelectDisplayProps: { 'aria-describedby': describedBy },
            }}
            sx={{ width: '100%', maxWidth: '19.5rem' }}
        >
            <MenuItem value="">{t('setLanguages.notSet')}</MenuItem>
            {options.map(({ tag, name }) => (
                <MenuItem key={tag} value={tag}>
                    {name}
                </MenuItem>
            ))}
        </TextField>
    );
};

export default SetLanguageSelects;
