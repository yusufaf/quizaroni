import type { ParseKeys, TFunction } from 'i18next';
import type { AccentOption } from 'shared/theme/tokens';

interface Named {
    name?: string;
    nameKey?: ParseKeys<'common'>;
}

// Generic names (High Contrast, OLED Black, Accessibility) are translated;
// proper names like Mocha or Nord are data.
export const displayName = (
    item: Named,
    t: TFunction<'common'>,
    fallback: string
): string => (item.nameKey ? t(item.nameKey) : (item.name ?? fallback));

export const accentLabel = (
    accent: AccentOption,
    t: TFunction<'common'>
): string =>
    accent.labelKey ? t(accent.labelKey) : (accent.label ?? accent.id);
