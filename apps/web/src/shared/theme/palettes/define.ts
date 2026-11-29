import { alpha } from '@mui/material/styles';
import type {
    AccentOption,
    StatusTokens,
    ThemeMode,
    ThemeTokens,
} from '../tokens';

// The palette roles a community theme names; the rest are derived the same way for all of them.
export interface CommunityRoles {
    mode: ThemeMode;
    bg: string;
    paper: string;
    surface: string;
    border: string;
    outline: string;
    text: string;
    subtext: string;
    secondary: string;
    status: Required<StatusTokens>;
}

export const communityTokens = (r: CommunityRoles): ThemeTokens => ({
    mode: r.mode,
    bg: r.bg,
    paper: r.paper,
    surface: r.surface,
    text: r.text,
    subtext: r.subtext,
    disabled: alpha(r.text, r.mode === 'dark' ? 0.5 : 0.38),
    icon: r.subtext,
    border: r.border,
    outline: r.outline,
    cardBorder: r.border,
    secondary: { main: r.secondary },
    status: r.status,
    gradientEnd: r.paper,
});

export const titleCase = (id: string): string =>
    id.charAt(0).toUpperCase() + id.slice(1);

// Declare a shared `ids` list `as const`: a plain string[] lets a typo through.
export const accentsFrom = <K extends string>(
    palette: Readonly<Record<K, string>>,
    ids: readonly K[],
    label: (id: string) => string = titleCase
): AccentOption[] =>
    ids.map((id) => ({ id, label: label(id), main: palette[id] }));
