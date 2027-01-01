import { Dispatch, memo, SetStateAction, SyntheticEvent, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
    CardControls,
    CardFiltersContainer,
    CardSearchField,
    CategoryTab,
    CategoryTabs,
    SortCardsDropdown,
    SortControls,
} from '../styles';
import { BoldTypography, SimpleFlexContainer } from 'styles/AppStyles';
import {
    DEFAULT_CATEGORIES,
    SORT_DIRECTIONS,
    VIEW_SET_DIALOGS,
    VIEWSET_LAYOUTS,
} from 'shared/constants';
import { SortDirection } from 'shared/types';
import type { CardSortKey } from 'hooks/useSortViewCards';
import {
    IconButton,
    InputAdornment,
    InputLabel,
    MenuItem,
    Select,
    SelectChangeEvent,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
} from '@mui/material';
import {
    ArrowUpward,
    ArrowDownward,
    Category,
    Close,
    Search,
    ViewList,
    ViewModule,
} from '@mui/icons-material';
import { useViewSetsStore } from 'state/stores/viewSets';

type Props = {
    selectedTab: string;
    setSelectedTab: Dispatch<SetStateAction<string>>;
    categories: string[] | undefined;
    sortDirection: SortDirection;
    setSortDirection: Dispatch<SetStateAction<SortDirection>>;
    selectedSort: CardSortKey;
    setSelectedSort: Dispatch<SetStateAction<CardSortKey>>;
    viewMode: string;
    setViewMode: (viewMode: string) => void;
    cardCount: number;
    cardCountVisible?: boolean;
    // Names the cards section. Without it there is no heading.
    headingId?: string;
    searchTerm: string;
    setSearchTerm: Dispatch<SetStateAction<string>>;
};

const ViewStudysetFilters = ({
    selectedTab,
    setSelectedTab,
    categories,
    sortDirection,
    setSortDirection,
    selectedSort,
    setSelectedSort,
    viewMode,
    setViewMode,
    cardCount,
    cardCountVisible,
    headingId,
    searchTerm,
    setSearchTerm,
}: Props) => {
    const { t } = useTranslation();
    const { setSelectedDialog } = useViewSetsStore();

    // Map default category values to translation keys
    const getCategoryLabel = (category: string) => {
        if (category === DEFAULT_CATEGORIES.ALL) return t('viewStudySet.all');
        if (category === DEFAULT_CATEGORIES.IMPORTANT)
            return t('viewStudySet.important');
        return category; // User-defined categories stay as-is
    };

    const categoryTabs = useMemo(() => {
        const jointCategories = [
            ...Object.values(DEFAULT_CATEGORIES),
            ...(categories ?? []),
        ];
        return jointCategories.map((tab, index) => {
            return (
                <CategoryTab
                    key={index}
                    label={getCategoryLabel(tab)}
                    value={tab}
                />
            );
        });
    }, [categories, t]);

    const onTabChange = (_e: SyntheticEvent, newTab: string) => {
        setSelectedTab(newTab);
    };

    const toggleSortDirection = () => {
        const { ASC, DSC } = SORT_DIRECTIONS;
        const newSortDirection = sortDirection === ASC ? DSC : ASC;
        setSortDirection(newSortDirection);
    };

    const onSortChange = (event: SelectChangeEvent<CardSortKey>) => {
        setSelectedSort(event.target.value as CardSortKey);
    };

    const handleShowCategoriesDialog = () => {
        setSelectedDialog(VIEW_SET_DIALOGS.CATEGORIES);
    };

    const handleViewModeChange = (
        _event: React.MouseEvent<HTMLElement>,
        newView: string | null
    ) => {
        if (newView !== null) {
            setViewMode(newView);
        }
    };

    return (
        <CardFiltersContainer>
            <SimpleFlexContainer
                style={{
                    gap: '0.25rem 0.875rem',
                    flexWrap: 'wrap',
                    minWidth: 0,
                }}
            >
                {headingId && (
                    <BoldTypography
                        id={headingId}
                        variant="h6"
                        component="h2"
                        sx={{ whiteSpace: 'nowrap' }}
                    >
                        {cardCountVisible
                            ? `${cardCount} ${t('viewStudySet.card', { count: cardCount })}`
                            : t('studysetSettings.cards')}
                    </BoldTypography>
                )}
                {/* Where the row is too narrow, as on a phone, these get a
                    line of their own. */}
                <SimpleFlexContainer
                    style={{ gap: '0.25rem', minWidth: 0, maxWidth: '100%' }}
                >
                    <CategoryTabs
                        value={selectedTab}
                        onChange={onTabChange}
                        variant="scrollable"
                        scrollButtons="auto"
                    >
                        {categoryTabs}
                    </CategoryTabs>
                    <Tooltip title={t('viewStudySet.manageCategories')}>
                        <IconButton
                            color="primary"
                            onClick={handleShowCategoriesDialog}
                            aria-label={t('viewStudySet.manageCategories')}
                        >
                            <Category />
                        </IconButton>
                    </Tooltip>
                </SimpleFlexContainer>
            </SimpleFlexContainer>
            <CardControls>
                <CardSearchField
                    size="small"
                    placeholder={t('viewStudySet.searchCards')}
                    inputProps={{ 'aria-label': t('viewStudySet.searchCards') }}
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    InputProps={{
                        startAdornment: (
                            <InputAdornment position="start">
                                <Search />
                            </InputAdornment>
                        ),
                        endAdornment: searchTerm ? (
                            <InputAdornment position="end">
                                <IconButton
                                    edge="end"
                                    aria-label={t('viewStudySet.clearSearch')}
                                    onClick={() => setSearchTerm('')}
                                >
                                    <Close />
                                </IconButton>
                            </InputAdornment>
                        ) : undefined,
                    }}
                />
                <SortControls>
                    <IconButton
                        color="primary"
                        onClick={toggleSortDirection}
                        title={t('viewStudySet.sortDirection')}
                    >
                        {sortDirection === SORT_DIRECTIONS.ASC ? (
                            <ArrowUpward />
                        ) : (
                            <ArrowDownward />
                        )}
                    </IconButton>
                    <SortCardsDropdown>
                        <InputLabel id="sort-label" size="small">
                            {t('viewStudySet.sort')}
                        </InputLabel>
                        <Select
                            labelId="sort-label"
                            label={t('viewStudySet.sort')}
                            value={selectedSort}
                            onChange={onSortChange}
                            autoWidth
                            size="small"
                        >
                            <MenuItem value="">
                                <em>{t('viewStudySet.none')}</em>
                            </MenuItem>
                            <MenuItem value={'term'}>
                                {t('viewStudySet.alphabeticalTerm')}
                            </MenuItem>
                            <MenuItem value={'definition'}>
                                {t('viewStudySet.alphabeticalDefinition')}
                            </MenuItem>
                        </Select>
                    </SortCardsDropdown>
                    <ToggleButtonGroup
                        aria-label="View mode toggle"
                        exclusive
                        onChange={handleViewModeChange}
                        value={viewMode}
                        size="small"
                    >
                        <ToggleButton
                            value={VIEWSET_LAYOUTS.LIST}
                            title={t('viewStudySet.listView')}
                        >
                            <ViewList />
                        </ToggleButton>
                        <ToggleButton
                            value={VIEWSET_LAYOUTS.GRID}
                            title={t('viewStudySet.gridView')}
                        >
                            <ViewModule />
                        </ToggleButton>
                    </ToggleButtonGroup>
                </SortControls>
            </CardControls>
        </CardFiltersContainer>
    );
};

// The tabs measure themselves after every render, which makes the browser lay
// out every card, so a save must not render them.
export default memo(ViewStudysetFilters);
