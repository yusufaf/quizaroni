// @ts-check
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightImageZoom from 'starlight-image-zoom';
import starlightLinksValidator from 'starlight-links-validator';
import starlightLlmsTxt from 'starlight-llms-txt';
import starlightPageActions from 'starlight-page-actions';

const SITE = 'https://docs.quizaroni.com';
const REPO = 'https://github.com/yusufaf/quizaroni';

export default defineConfig({
    site: SITE,
    base: '/',
    integrations: [
        starlight({
            title: 'Quizaroni Docs',
            description:
                'Guides for Quizaroni, a free flashcard and quiz study app: studying with it, and running your own server.',
            logo: { src: './src/assets/logo.webp', alt: '' },
            favicon: '/favicon.ico',
            head: [
                {
                    tag: 'meta',
                    attrs: { property: 'og:image', content: `${SITE}/og.png` },
                },
                {
                    // `data-domains` keeps local and forked builds out of the stats.
                    tag: 'script',
                    attrs: {
                        defer: true,
                        src: 'https://analytics.yusufaf.dev/script.js',
                        'data-website-id':
                            '1930ab93-93e0-4444-9ddd-91fc838d121b',
                        'data-domains': 'docs.quizaroni.com',
                    },
                },
                {
                    tag: 'script',
                    attrs: { defer: true, src: '/clips.js' },
                },
            ],
            customCss: ['./src/styles/custom.css'],
            editLink: { baseUrl: `${REPO}/edit/main/docs/` },
            social: [{ icon: 'github', label: 'GitHub', href: REPO }],
            lastUpdated: true,
            plugins: [
                starlightLinksValidator(),
                // Captions would repeat the alt text over the picture.
                starlightImageZoom({ showCaptions: false }),
                // `baseUrl` is left out: with it, this plugin writes its own
                // llms.txt, which would collide with starlight-llms-txt's.
                starlightPageActions({
                    actions: {
                        chatgpt: true,
                        claude: true,
                        cursor: false,
                        githubCopilot: false,
                        markdown: true,
                        perplexity: false,
                        t3chat: false,
                        v0: false,
                    },
                    position: 'page-title',
                    prompt: 'Read {url}, a page of the Quizaroni documentation (a flashcard and quiz study app you can also self-host). Use it to answer my questions about this page.',
                    share: false,
                }),
                starlightLlmsTxt({
                    projectName: 'Quizaroni',
                    description:
                        'Quizaroni is a free, open-source flashcard and quiz study app: a React PWA plus a self-hostable server shipped as one binary or a Docker image.',
                    promote: ['self-host/**', 'deploy/**'],
                    optionalLinks: [
                        {
                            label: 'Public instance',
                            url: 'https://quizaroni.com',
                            description: 'The hosted Quizaroni anyone can use.',
                        },
                        {
                            label: 'GitHub repository',
                            url: REPO,
                            description: 'Source, issues and releases.',
                        },
                    ],
                }),
            ],
            sidebar: [
                {
                    label: 'Using Quizaroni',
                    items: [{ autogenerate: { directory: 'guide' } }],
                },
                {
                    label: 'Self-hosting',
                    items: [{ autogenerate: { directory: 'self-host' } }],
                },
                {
                    label: 'Hosting guides',
                    items: [{ autogenerate: { directory: 'deploy' } }],
                },
                {
                    label: 'Compare',
                    items: [{ autogenerate: { directory: 'compare' } }],
                },
                { label: "What's new", slug: 'whats-new' },
                { label: 'Contributing', slug: 'contributing' },
                { label: 'Privacy policy', slug: 'privacy' },
            ],
        }),
    ],
});
