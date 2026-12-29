import { Favorite, FavoriteBorder, Save } from '@mui/icons-material';
import {
    GridCallbackDetails,
    GridColDef,
    GridColumnVisibilityModel,
    GridDensity,
    GridEventListener,
    GridRenderCellParams,
    GridRowSelectionModel,
    GridSlotsComponentsProps,
    GridSortModel,
    GridToolbar,
    GridToolbarColumnsButton,
    GridToolbarContainer,
    GridToolbarDensitySelector,
    GridToolbarExport,
    GridToolbarFilterButton,
} from '@mui/x-data-grid';
import { GhostLink, SimpleFlexContainer } from 'styles/AppStyles';
import { VisuallyHidden } from 'components/VisuallyHidden/VisuallyHidden';
import useBrowserTitle from 'hooks/useBrowserTitle';
import useFilterStudysets from 'hooks/useFilterStudysets';
import useSortStudysets from 'hooks/useSortStudysets';
import { HomeView, SortDirection, Studyset } from 'shared/types';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useDueCountsBySet } from 'shared/hooks/useDueCountsBySet';
import { useLibrary } from 'shared/hooks/useLibrary';
import { useUpdateStudyset } from 'state/api/studysetsAPI';
import { useGetUser, useUpdateUserMetadata } from 'state/api/usersAPI';
import {
    DEFAULT_USER_RESPONSE,
    HOME_LAYOUTS,
    SORT_DIRECTIONS,
} from 'shared/constants';
import DriveBackupBanner from './DriveBackupBanner';
import DueAssignments from './DueAssignments';
import DueReviews from './DueReviews';
import HomeEmptyState from './HomeEmptyState';
import HomeFolderView from './HomeFolderView';
import HomeGridView from './HomeGridView';
import HomeHTMLView from './HomeHTMLView';
import HomeNoResults from './HomeNoResults';
import {
    HomeContainer,
    HomePage,
    HomePaper,
    HomeSetsContainer,
    HomeSetsHeading,
} from './HomeStyles';
import {
    folderFromParams,
    folderHref,
    LABEL_PARAM,
    UNLABELED_PARAM,
} from './groupByLabel';
import { StyledDataGrid } from './StyledDataGrid';
import HomeToolbar from './HomeToolbar';
import SetActionsMenu from './SetActionsMenu';
import {
    formatDateUsingPreferred,
    getFormattedTimestamp,
} from 'shared/utilities/general';
import {
    Alert,
    Box,
    Button,
    Chip,
    IconButton,
    Menu,
    MenuItem,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import { useStudySetsStore } from 'state/stores/studysets';

// augment the props for the toolbar slot
declare module '@mui/x-data-grid' {
    interface ToolbarPropsOverrides {
        columnVisibilityModel: GridColumnVisibilityModel;
        density: GridDensity;
        t: TFunction<'common'>;
    }
}

type Props = {};

const CustomToolbar = ({
    columnVisibilityModel,
    density,
    t,
}: NonNullable<GridSlotsComponentsProps['toolbar']>) => {
    const { mutate: updateUserMetadata } = useUpdateUserMetadata();

    const handleSavePreferences = () => {
        updateUserMetadata(
            {
                updates: {
                    visibleColumns: columnVisibilityModel,
                    density,
                },
            },
            {
                onError: () =>
                    toast.error(
                        t?.('errors.saveFailed') ??
                            "Couldn't save your changes. Please try again."
                    ),
            }
        );
    };

    return (
        <GridToolbarContainer>
            <GridToolbarColumnsButton />
            <GridToolbarFilterButton />
            <GridToolbarDensitySelector />
            <GridToolbarExport />
            <Tooltip
                title={
                    t?.('home.saveColumnsAndDensity') ??
                    'Save visible columns and density'
                }
            >
                <Button
                    variant="text"
                    startIcon={<Save />}
                    onClick={handleSavePreferences}
                >
                    {t?.('home.saveTablePreferences') ??
                        'Save Table Preferences'}
                </Button>
            </Tooltip>
        </GridToolbarContainer>
    );
};

const Home = (props: Props) => {
    /* Hooks / Redux */
    const { t } = useTranslation();
    const navigate = useNavigate();
    const theme = useTheme();
    const isBelowSm = useMediaQuery(theme.breakpoints.down('sm'));
    const isBelowMd = useMediaQuery(theme.breakpoints.down('md'));

    const { selectedStudySet, setSelectedStudySet } = useStudySetsStore();

    const { data: userData = DEFAULT_USER_RESPONSE } = useGetUser();
    const preferredDateFormat = userData.user?.metadata?.preferredDateFormat;

    const { library, status: libraryStatus } = useLibrary();
    const studysets = library.data?.studysets ?? [];
    const isLibraryLoading = libraryStatus === 'loading';
    const dueCounts = useDueCountsBySet(library.data?.studysets);

    const { mutate: updateStudyset } = useUpdateStudyset();
    const { mutate: updateUserMetadata } = useUpdateUserMetadata();

    useBrowserTitle(t('pageTitles.home'));

    /* State */
    const [searchText, setSearchText] = useState<string>('');
    const [selectedSort, setSelectedSort] = useState<string>('lastViewed');
    const [sortDirection, setSortDirection] = useState<SortDirection>(
        SORT_DIRECTIONS.DSC
    );

    const [searchParams, setSearchParams] = useSearchParams();
    const openFolder = folderFromParams(searchParams);
    const openHref = openFolder && folderHref(openFolder.label);

    const [selectedView, setSelectedView] = useState<HomeView>(
        openFolder
            ? 'folders'
            : ((localStorage.getItem('homeView') as HomeView) ?? 'table')
    );

    // Set while rendering, so the new folder never shows with the old search.
    // A folder in the URL picks the view for this visit; it isn't saved.
    const [previousHref, setPreviousHref] = useState(openHref);
    if (previousHref !== openHref) {
        setPreviousHref(openHref);
        // Closed by picking another view: the search carries over to it.
        if (openHref || selectedView === 'folders') setSearchText('');
        if (openHref) setSelectedView('folders');
    }

    const [contextMenu, setContextMenu] = useState<{
        studysetUUID: string;
        mouseX: number;
        mouseY: number;
        open: boolean;
    } | null>(null);
    const contextMenuStudyset = contextMenu
        ? (studysets.find(
              (set) => set.studysetUUID === contextMenu.studysetUUID
          ) ?? null)
        : null;
    const [sortModel, setSortModel] = useState<GridSortModel>([
        {
            field: 'lastViewed',
            sort: 'desc',
        },
    ]);
    const [rowSelectionModel, setRowSelectionModel] =
        useState<GridRowSelectionModel>([]);
    const [density, setDensity] = useState<GridDensity>('compact');

    const selectedStudysetRows: Studyset[] = rowSelectionModel
        .map((studysetUUID) =>
            studysets.find((studyset) => studyset.studysetUUID === studysetUUID)
        )
        .filter(Boolean) as Studyset[];

    const columns: GridColDef[] = useMemo(
        () => [
            {
                display: 'flex',
                field: 'favorited',
                headerName: t('home.columns.favorited'),
                width: 75,
                cellClassName: `favorited-cell`,
                renderCell: (params: GridRenderCellParams<any, boolean>) => {
                    const currentFavorited = params.value;
                    return (
                        <IconButton
                            aria-label={t('home.favorite')}
                            aria-pressed={!!currentFavorited}
                            onClick={(event) => {
                                event.stopPropagation();
                                updateStudyset({
                                    studysetUUID: params.id as string,
                                    updates: {
                                        favorited: !currentFavorited,
                                    },
                                });
                            }}
                        >
                            {currentFavorited ? (
                                <Favorite color="primary" />
                            ) : (
                                <FavoriteBorder />
                            )}
                        </IconButton>
                    );
                },
            },
            {
                field: 'title',
                headerName: t('home.columns.title'),
                // Leaves room for the due count beside it on a phone.
                width: isBelowSm ? 170 : 300,
                renderCell: (params: GridRenderCellParams<any, any>) => (
                    <GhostLink to={`/view/${params.id}`}>
                        {params.value}
                    </GhostLink>
                ),
            },
            {
                field: 'due',
                headerName: t('home.columns.due'),
                type: 'number',
                width: 110,
                // Blank, not 0, when nothing is due.
                valueGetter: (_value, row) =>
                    dueCounts?.get(row.studysetUUID) ?? null,
            },
            {
                field: 'description',
                headerName: t('home.columns.description'),
                width: 300,
            },
            {
                field: 'createdAt',
                headerName: t('home.columns.created'),
                width: 150,
                valueFormatter: (value) => {
                    return formatDateUsingPreferred(value, preferredDateFormat);
                },
            },
            {
                field: 'lastViewed',
                headerName: t('home.columns.lastViewed'),
                width: 150,
                valueFormatter: (value) => {
                    return formatDateUsingPreferred(value, preferredDateFormat);
                },
            },
            {
                field: 'updatedAt',
                headerName: t('home.columns.lastUpdated'),
                width: 150,
                valueFormatter: (value) => {
                    return formatDateUsingPreferred(value, preferredDateFormat);
                },
            },
            {
                field: 'numberOfCards',
                headerName: t('home.columns.numberOfCards'),
                width: 100,
                valueGetter: (_value, row) => {
                    return row.cards.length;
                },
                renderCell: (params: GridRenderCellParams<any, any>) => (
                    <SimpleFlexContainer style={{ gap: '0.5rem' }}>
                        <span>{params.row?.cards?.length}</span>
                    </SimpleFlexContainer>
                ),
            },
            {
                field: 'labels',
                headerName: t('home.columns.labels'),
                width: 300,
                renderCell: (params: any) => {
                    const labels = params.value as string[];
                    if (!labels || labels.length === 0) {
                        return (
                            <Box
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    height: '100%',
                                }}
                            >
                                <Typography
                                    variant="body2"
                                    color="text.secondary"
                                >
                                    {t('home.noLabels')}
                                </Typography>
                            </Box>
                        );
                    }
                    return (
                        <Box
                            sx={{
                                display: 'flex',
                                gap: '0.5rem',
                                flexWrap: 'wrap',
                            }}
                        >
                            {labels
                                .slice(0, 3)
                                .map((label: string, idx: number) => (
                                    <Chip
                                        key={idx}
                                        label={label}
                                        size="small"
                                    />
                                ))}
                            {labels.length > 3 && (
                                <Chip
                                    label={`+${labels.length - 3}`}
                                    size="small"
                                />
                            )}
                        </Box>
                    );
                },
            },
        ],
        [t, preferredDateFormat, updateStudyset, dueCounts, isBelowSm]
    );

    // Create default visibility model where all columns are visible by default
    const defaultVisibilityModel: GridColumnVisibilityModel = columns.reduce(
        (acc, column) => {
            acc[column.field] = true;
            return acc;
        },
        {} as GridColumnVisibilityModel
    );

    // Prioritized column visibility for narrow screens so the important columns
    // fit without horizontal scrolling. Users can still re-toggle any column via
    // the grid's Columns button; those choices persist until the next breakpoint
    // crossing (or reload).
    const responsiveVisibilityModel = useMemo<GridColumnVisibilityModel>(() => {
        if (isBelowSm) {
            return {
                favorited: false,
                title: true,
                due: true,
                description: false,
                createdAt: false,
                lastViewed: true,
                updatedAt: false,
                numberOfCards: true,
                labels: false,
            };
        }
        if (isBelowMd) {
            return {
                favorited: true,
                title: true,
                due: true,
                description: true,
                createdAt: false,
                lastViewed: true,
                updatedAt: false,
                numberOfCards: true,
                labels: false,
            };
        }
        return defaultVisibilityModel;
        // defaultVisibilityModel is derived from the (memoized) columns; the
        // breakpoint booleans are what actually drive changes here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isBelowSm, isBelowMd]);

    const [columnVisibilityModel, setColumnVisibilityModel] =
        useState<GridColumnVisibilityModel>(responsiveVisibilityModel);

    // Re-apply the responsive defaults whenever the screen crosses a breakpoint.
    useEffect(() => {
        setColumnVisibilityModel(responsiveVisibilityModel);
    }, [responsiveVisibilityModel]);

    const handleViewChange = (_event: any, newView: string | null) => {
        // Enforces one view always being selected
        if (newView === null) {
            return;
        }
        // The view still switches locally; the toast says the account kept the old one.
        updateUserMetadata(
            { updates: { homeView: newView } },
            { onError: () => toast.error(t('errors.saveFailed')) }
        );
        setSelectedView(newView as HomeView);
        localStorage.setItem('homeView', newView);
        if (openFolder) {
            setSearchParams((current) => {
                const params = new URLSearchParams(current);
                params.delete(LABEL_PARAM);
                params.delete(UNLABELED_PARAM);
                return params;
            });
        }
    };

    const onRowDoubleClick: GridEventListener<'rowDoubleClick'> = (
        params, // GridRowParams
        event, // MuiEvent<React.MouseEvent<HTMLElement>>
        details // GridCallbackDetails
    ) => {
        const { row } = params;
        setSelectedStudySet(row);
        navigate(`/view/${row.studysetUUID}`);
    };

    /* ==== Right-Click Context Menu ==== */
    const handleContextMenu = (event: React.MouseEvent) => {
        event.preventDefault();

        const studysetUUID = event.currentTarget.getAttribute('data-id');
        if (
            !studysetUUID ||
            !studysets.some((set) => set.studysetUUID === studysetUUID)
        )
            return;

        setContextMenu({
            studysetUUID,
            mouseX: event.clientX - 2,
            mouseY: event.clientY - 4,
            open: true,
        });
    };

    // Keeps the set and position, so the menu doesn't change while it fades out.
    const handleCloseContextMenu = () => {
        setContextMenu((current) => current && { ...current, open: false });
    };

    useEffect(() => {
        if (contextMenu && !contextMenuStudyset) setContextMenu(null);
    }, [contextMenu, contextMenuStudyset]);

    /* ==== Searching & Filtering for Grid/Table View ==== */
    const sortedStudysets = useSortStudysets({
        sortDirection,
        selectedSort,
        studysets,
    });

    const searchedStudysets = useFilterStudysets({
        searchText,
        studysets: sortedStudysets,
    });

    const handleColumnVisibilityChange = (
        newModel: GridColumnVisibilityModel,
        _details: GridCallbackDetails
    ) => {
        setColumnVisibilityModel(newModel);
    };

    const handleDensityChange = (newDensity: GridDensity) => {
        setDensity(newDensity);
    };

    const isFolderView = selectedView === HOME_LAYOUTS.FOLDERS;

    return (
        <HomePage>
            <HomePaper elevation={6}>
                <HomeContainer>
                    <VisuallyHidden as="h1">
                        {t('pageTitles.home')}
                    </VisuallyHidden>
                    <DriveBackupBanner />
                    <DueAssignments />
                    <DueReviews studysets={studysets} dueCounts={dueCounts} />
                    <HomeSetsHeading variant="h5" component="h2">
                        {t('home.yourStudySets')}
                    </HomeSetsHeading>
                    <HomeToolbar
                        handleViewChange={handleViewChange}
                        selectedView={selectedView}
                        searchText={searchText}
                        setSearchText={setSearchText}
                        selectedSort={selectedSort}
                        setSelectedSort={setSelectedSort}
                        setSortDirection={setSortDirection}
                        sortDirection={sortDirection}
                        selectedStudysetRows={selectedStudysetRows}
                        selectedStudysetUUIDs={rowSelectionModel as string[]}
                        showSort={
                            !isFolderView ||
                            openFolder !== null ||
                            searchText !== ''
                        }
                    />
                    <HomeSetsContainer
                        // Cards and folders can outgrow the fixed height.
                        style={
                            isFolderView || selectedView === HOME_LAYOUTS.GRID
                                ? { height: 'auto', minHeight: '40rem' }
                                : undefined
                        }
                    >
                        {libraryStatus === 'failed' ? (
                            <Alert
                                severity="error"
                                action={
                                    <Button
                                        color="inherit"
                                        size="small"
                                        onClick={() => void library.refetch()}
                                    >
                                        {t('buttons.retry')}
                                    </Button>
                                }
                            >
                                {t('home.loadFailed')}
                            </Alert>
                        ) : libraryStatus === 'empty' ? (
                            // Not the table's noRowsOverlay: role="grid"
                            // allows no buttons or links inside it.
                            <HomeEmptyState />
                        ) : (
                            <>
                                {selectedView === HOME_LAYOUTS.TABLE && (
                                    <>
                                        <StyledDataGrid
                                            loading={isLibraryLoading}
                                            rows={searchedStudysets}
                                            columns={columns}
                                            pageSizeOptions={[10, 25, 100]}
                                            sortModel={sortModel}
                                            onSortModelChange={(model) =>
                                                setSortModel(model)
                                            }
                                            onRowSelectionModelChange={(
                                                newRowSelectionModel
                                            ) => {
                                                setRowSelectionModel(
                                                    newRowSelectionModel
                                                );
                                            }}
                                            rowSelectionModel={
                                                rowSelectionModel
                                            }
                                            checkboxSelection
                                            // disableSelectionOnClick
                                            onRowDoubleClick={onRowDoubleClick}
                                            slots={{
                                                toolbar: CustomToolbar,
                                                noRowsOverlay: HomeNoResults,
                                                noResultsOverlay: HomeNoResults,
                                            }}
                                            // density=
                                            slotProps={{
                                                toolbar: {
                                                    csvOptions: {
                                                        fileName: `Quizaroni_Studysets_${getFormattedTimestamp()}`,
                                                    },
                                                    showQuickFilter: true,
                                                    columnVisibilityModel,
                                                    density,
                                                    t,
                                                },
                                                row: {
                                                    onContextMenu:
                                                        handleContextMenu,
                                                    style: {
                                                        cursor: 'context-menu',
                                                    },
                                                },
                                            }}
                                            getRowId={(row) => row.studysetUUID}
                                            columnVisibilityModel={
                                                columnVisibilityModel
                                            }
                                            onColumnVisibilityModelChange={
                                                handleColumnVisibilityChange
                                            }
                                            density={density}
                                            onDensityChange={
                                                handleDensityChange
                                            }
                                        />
                                        <SetActionsMenu
                                            anchorPosition={
                                                contextMenu !== null
                                                    ? {
                                                          top: contextMenu.mouseY,
                                                          left: contextMenu.mouseX,
                                                      }
                                                    : undefined
                                            }
                                            anchorReference="anchorPosition"
                                            onClose={handleCloseContextMenu}
                                            open={
                                                contextMenuStudyset !== null &&
                                                contextMenu?.open === true
                                            }
                                            slotProps={{
                                                root: {
                                                    onContextMenu: (e) => {
                                                        e.preventDefault();
                                                        handleCloseContextMenu();
                                                    },
                                                },
                                            }}
                                            studyset={contextMenuStudyset}
                                            anchorEl={null}
                                        />
                                    </>
                                )}
                                {selectedView === HOME_LAYOUTS.GRID && (
                                    <HomeGridView
                                        studysets={searchedStudysets}
                                        dueCounts={dueCounts}
                                        isLoading={isLibraryLoading}
                                    />
                                )}
                                {selectedView === HOME_LAYOUTS.HTML && (
                                    <HomeHTMLView
                                        studysets={searchedStudysets}
                                        dueCounts={dueCounts}
                                        isLoading={isLibraryLoading}
                                    />
                                )}
                                {isFolderView && (
                                    <HomeFolderView
                                        studysets={sortedStudysets}
                                        searchedStudysets={searchedStudysets}
                                        dueCounts={dueCounts}
                                        profileLabels={
                                            userData.user?.labels ?? []
                                        }
                                        openFolder={openFolder}
                                        searchText={searchText}
                                        isLoading={isLibraryLoading}
                                    />
                                )}
                            </>
                        )}
                    </HomeSetsContainer>
                </HomeContainer>
            </HomePaper>
        </HomePage>
    );
};

export default Home;
