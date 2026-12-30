import { MenuItem } from '@mui/material';
import {
    DOWNLOAD_FILE_TITLES,
    DOWNLOAD_FILE_TYPES,
    isOfficeFileType,
    OFFICE_FILE_LABELS,
} from 'shared/constants';
import type { DownloadSetFormat } from 'shared/types';

const labelOf = (value: DownloadSetFormat): string => {
    if (isOfficeFileType(value)) return OFFICE_FILE_LABELS[value];
    // The TXT format saves a .txt file too.
    return value === DOWNLOAD_FILE_TYPES.ANKI ? 'Anki (.txt)' : value;
};

const toMenuItem = (value: DownloadSetFormat) => (
    <MenuItem key={value} value={value} title={DOWNLOAD_FILE_TITLES[value]}>
        {labelOf(value)}
    </MenuItem>
);

const fileTypes = Object.values(DOWNLOAD_FILE_TYPES);

export const downloadTypeItems = fileTypes.map(toMenuItem);

// The JSON settings editor rejects a default format its schema doesn't list,
// so Office formats stay out until #395 adds them there.
export const defaultDownloadTypeItems = fileTypes
    .filter((value) => !isOfficeFileType(value))
    .map(toMenuItem);
