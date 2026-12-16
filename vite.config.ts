import { defineConfig } from 'vite-plus';

// Vite+ 0.3 only reads lint/fmt/staged settings from the workspace root;
// package-level blocks are ignored. Keep them here, not in apps/web.
export default defineConfig({
    staged: {
        '*.{js,jsx,ts,tsx}': ['vp lint --fix', 'vp fmt --write'],
        '*.{json,md,css,html,yml,yaml}': 'vp fmt --write',
    },
    lint: {
        // docs/ is a separate pnpm root whose node_modules CI doesn't install,
        // so its tsconfig wouldn't resolve under typeCheck.
        ignorePatterns: ['docs/**'],
        options: { typeAware: true, typeCheck: true },
        // Setting plugins replaces Oxlint's defaults (unicorn, typescript,
        // oxc), so they're listed along with jsx-a11y.
        plugins: ['eslint', 'unicorn', 'typescript', 'oxc', 'jsx-a11y'],
        settings: {
            'jsx-a11y': {
                // Lint MUI buttons as the elements they render. The router
                // Link isn't mapped: it takes `to`, not `href`.
                components: { Button: 'button', IconButton: 'button' },
                polymorphicPropName: 'component',
            },
        },
        rules: {
            // Accessibility, as errors: Oxlint's correctness default is
            // warn, and warnings don't fail `vp lint`. prefer-tag-over-role
            // is left off (it asks for <output> over role="status").
            'jsx-a11y/prefer-tag-over-role': 'off',
            'jsx-a11y/alt-text': 'error',
            'jsx-a11y/anchor-has-content': 'error',
            'jsx-a11y/anchor-is-valid': 'error',
            'jsx-a11y/aria-activedescendant-has-tabindex': 'error',
            'jsx-a11y/aria-props': 'error',
            'jsx-a11y/aria-proptypes': 'error',
            'jsx-a11y/aria-role': 'error',
            'jsx-a11y/aria-unsupported-elements': 'error',
            'jsx-a11y/autocomplete-valid': 'error',
            'jsx-a11y/click-events-have-key-events': 'error',
            'jsx-a11y/heading-has-content': 'error',
            'jsx-a11y/html-has-lang': 'error',
            'jsx-a11y/iframe-has-title': 'error',
            'jsx-a11y/img-redundant-alt': 'error',
            'jsx-a11y/interactive-supports-focus': 'error',
            'jsx-a11y/label-has-associated-control': 'error',
            'jsx-a11y/media-has-caption': 'error',
            'jsx-a11y/mouse-events-have-key-events': 'error',
            'jsx-a11y/no-access-key': 'error',
            'jsx-a11y/no-aria-hidden-on-focusable': 'error',
            // Deliberate in dialogs and the auth forms.
            'jsx-a11y/no-autofocus': 'warn',
            'jsx-a11y/no-distracting-elements': 'error',
            'jsx-a11y/no-interactive-element-to-noninteractive-role': 'error',
            'jsx-a11y/no-noninteractive-element-interactions': 'error',
            'jsx-a11y/no-noninteractive-element-to-interactive-role': 'error',
            'jsx-a11y/no-noninteractive-tabindex': 'error',
            'jsx-a11y/no-redundant-roles': 'error',
            'jsx-a11y/no-static-element-interactions': 'error',
            'jsx-a11y/role-has-required-aria-props': 'error',
            'jsx-a11y/role-supports-aria-props': 'error',
            'jsx-a11y/scope': 'error',
            'jsx-a11y/tabindex-no-positive': 'error',
            // The bare deep path is the CommonJS file; its default import is the
            // module object in the production bundle (React #130, #365).
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            group: [
                                '@mui/icons-material/*',
                                '!@mui/icons-material/esm/*',
                            ],
                            importNames: ['default'],
                            message:
                                "Import icons from '@mui/icons-material' or '@mui/icons-material/esm/<Icon>'.",
                        },
                    ],
                },
            ],
        },
        overrides: [
            {
                // crypto.randomUUID only exists in a secure context, so a
                // plain-HTTP self-host can't boot when the web calls it (#381).
                files: ['apps/web/src/**'],
                excludeFiles: ['apps/web/src/shared/utilities/uuid.ts'],
                rules: {
                    'no-restricted-properties': [
                        'error',
                        {
                            object: 'crypto',
                            property: 'randomUUID',
                            message:
                                "Use randomUUID() from 'shared/utilities/uuid'; crypto.randomUUID is missing on plain-HTTP origins (#381).",
                        },
                    ],
                },
            },
        ],
    },
    fmt: {
        trailingComma: 'es5',
        tabWidth: 4,
        semi: true,
        singleQuote: true,
        printWidth: 80,
        sortPackageJson: false,
        // Only apps/web was ever vp-formatted; the rest was never run
        // through a formatter.
        ignorePatterns: [
            'apps/server/drizzle',
            'packages',
            'docs',
            '.github',
            '*.md',
        ],
    },
});
