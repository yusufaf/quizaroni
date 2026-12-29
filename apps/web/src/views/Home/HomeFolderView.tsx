import {
    FolderOffOutlined,
    FolderRounded,
    LabelOffOutlined,
} from '@mui/icons-material';
import {
    Box,
    Breadcrumbs,
    Link as MuiLink,
    Skeleton,
    Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { dateLocale } from 'i18n/languages';
import type { Studyset } from 'shared/types';
import { folderHref, groupByLabel, type OpenFolder } from './groupByLabel';
import HomeGridView from './HomeGridView';
import HomeNoResults from './HomeNoResults';
import { FolderGrid, FolderName, FolderTile } from './HomeStyles';

type Props = {
    /** Every set, sorted. */
    studysets: Studyset[];
    /** The sets that match the search, in the same order. */
    searchedStudysets: Studyset[];
    profileLabels: string[];
    openFolder: OpenFolder | null;
    searchText: string;
    isLoading?: boolean;
    // Cards due per set, undefined until the first count is done.
    dueCounts?: ReadonlyMap<string, number>;
};

const HomeFolderView = ({
    studysets,
    searchedStudysets,
    profileLabels,
    openFolder,
    searchText,
    isLoading = false,
    dueCounts,
}: Props) => {
    const { t } = useTranslation();
    const locale = dateLocale();
    const { folders, unlabeled } = useMemo(
        () => groupByLabel(studysets, profileLabels, locale),
        [studysets, profileLabels, locale]
    );

    const openHref = openFolder && folderHref(openFolder.label);
    const previousHref = useRef(openHref);
    const listRef = useRef<HTMLUListElement>(null);
    const currentRef = useRef<HTMLElement>(null);

    // The link that opened or closed a folder is gone afterwards, and focus
    // with it. Focus that is still somewhere, like the nav bar, stays there.
    useEffect(() => {
        const previous = previousHref.current;
        previousHref.current = openHref;
        if (previous === openHref) return;
        if (document.activeElement !== document.body) return;
        if (openHref) {
            currentRef.current?.focus();
            return;
        }
        const tile = [
            ...(listRef.current?.querySelectorAll<HTMLElement>('a') ?? []),
        ].find((link) => link.dataset.folder === previous);
        (tile ?? listRef.current)?.focus();
    }, [openHref]);

    if (openFolder) {
        const { label } = openFolder;
        const inFolder =
            label === null
                ? unlabeled
                : (folders.find((folder) => folder.label === label)
                      ?.studysets ?? []);
        const matches = new Set(searchedStudysets);

        return (
            <>
                <Breadcrumbs
                    aria-label={t('home.folders.title')}
                    sx={{ mb: '1rem' }}
                >
                    <MuiLink component={RouterLink} to="/">
                        {t('home.folders.all')}
                    </MuiLink>
                    <Typography
                        ref={currentRef}
                        aria-current="page"
                        tabIndex={-1}
                        color="text.primary"
                        sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}
                    >
                        {label ?? t('home.folders.unlabeled')}
                    </Typography>
                </Breadcrumbs>
                {!isLoading && inFolder.length === 0 ? (
                    <Box
                        sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: '1rem',
                            padding: '3rem 2rem',
                            textAlign: 'center',
                        }}
                    >
                        <FolderOffOutlined
                            sx={{ fontSize: '3rem', opacity: 0.3 }}
                        />
                        <Typography color="text.secondary">
                            {t('home.folders.empty')}
                        </Typography>
                    </Box>
                ) : (
                    <HomeGridView
                        key={openHref}
                        studysets={inFolder.filter((set) => matches.has(set))}
                        isLoading={isLoading}
                        dueCounts={dueCounts}
                    />
                )}
            </>
        );
    }

    if (isLoading) {
        return (
            <FolderGrid>
                {Array.from({ length: 6 }).map((_, index) => (
                    <li key={index}>
                        <Skeleton
                            variant="rectangular"
                            height="4.5rem"
                            sx={{ borderRadius: '0.75rem' }}
                        />
                    </li>
                ))}
            </FolderGrid>
        );
    }

    const tiles = folders.map((folder) => ({
        name: folder.label,
        href: folderHref(folder.label),
        count: folder.studysets.length,
        Icon: FolderRounded,
    }));
    if (unlabeled.length > 0) {
        tiles.push({
            name: t('home.folders.unlabeled'),
            href: folderHref(null),
            count: unlabeled.length,
            // Tells it apart from a real label with the same name.
            Icon: LabelOffOutlined,
        });
    }
    const query = searchText.toLowerCase();
    const shownTiles = tiles.filter(({ name }) =>
        name.toLowerCase().includes(query)
    );
    const shownSets = searchText ? searchedStudysets : [];

    if (shownTiles.length === 0 && shownSets.length === 0) {
        return <HomeNoResults />;
    }

    return (
        <>
            {shownTiles.length > 0 && (
                <FolderGrid
                    ref={listRef}
                    // Safari drops the list role from unstyled lists.
                    role="list"
                    aria-label={t('home.folders.title')}
                    tabIndex={-1}
                >
                    {shownTiles.map(({ name, href, count, Icon }) => (
                        <li key={href}>
                            <FolderTile to={href} data-folder={href}>
                                <Icon color="primary" />
                                <Box sx={{ minWidth: 0 }}>
                                    <FolderName title={name}>{name}</FolderName>
                                    <Typography
                                        variant="body2"
                                        color="text.secondary"
                                    >
                                        {t('labelsAssign.setCount', { count })}
                                    </Typography>
                                </Box>
                            </FolderTile>
                        </li>
                    ))}
                </FolderGrid>
            )}
            {shownSets.length > 0 && (
                <HomeGridView studysets={shownSets} dueCounts={dueCounts} />
            )}
        </>
    );
};

export default HomeFolderView;
