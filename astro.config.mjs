import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import fs from 'node:fs';
import path from 'node:path';
import { DOCS_DIR, IMAGE_BASE } from './lib/config.mjs';
import { satteri } from '@astrojs/markdown-satteri';
import { GTM_SCRIPT } from './lib/gtm.mjs';
import { listDocs, entryId, titleOf, docsLinks, isOverview, listDevices, movedDocs } from './lib/docs.mjs';

// Sidebar from the folders of docs/: developing/ (its own pages, then a group per folder), devices/ with each one's
// conversion figure, and the RFCs in numeric order.
const files = listDocs();
const item = (rel) => ({ label: isOverview(rel) ? 'Overview' : titleOf(rel), link: '/' + entryId(rel) + '/' });
const inFolder = (dir) => files.filter((f) => path.posix.dirname(f) === dir)
  .sort((a, b) => isOverview(b) - isOverview(a) || titleOf(a).localeCompare(titleOf(b))).map(item);
const badges = new Map(listDevices().map((d) => [d.url, { text: d.matrix.conversion, variant: /^[1-9]/.test(d.matrix.conversion) ? 'success' : 'default' }]));
const devices = files.filter((f) => f.startsWith('devices/')).map(item)
  .map((i) => (badges.has(i.link) ? { ...i, badge: badges.get(i.link) } : i));
const sidebar = [
  { label: 'Overview', link: '/docs/' },
  { label: 'Developing', items: [
    ...inFolder('developing'),
    { label: 'Plugins', collapsed: true, items: inFolder('developing/plugins') },
    { label: 'Host & Control', collapsed: true, items: inFolder('developing/host') },
    { label: 'Formats', collapsed: true, items: inFolder('developing/formats') },
  ] },
  // A guide still directly in docs/ (the FANTOM-0's, until it moves into devices/) is listed with the devices.
  { label: 'Devices', items: [...devices, ...inFolder('.').filter((i) => i.link !== '/docs/')] },
  { label: 'RFCs', collapsed: true, items: [{ label: 'About RFCs', link: '/docs/rfcs/' }, ...files.filter((f) => f.startsWith('rfcs/') && f !== 'rfcs/README.md').map(item)] },
];

// The addresses pages had before the folders.
const redirects = { '/docs/listening-tests': '/docs/' };
for (const [name, rel] of movedDocs()) if (files.includes(rel)) redirects['/' + entryId(name)] = '/' + entryId(rel) + '/';

// Serves the docs' images from DOCS_DIR/images at /docs-images/ (dev) and copies them at build.
const docsImages = {
  name: 'docs-images',
  hooks: {
    'astro:server:setup': ({ server }) => {
      server.middlewares.use(IMAGE_BASE, (req, res, next) => {
        const file = path.join(DOCS_DIR, decodeURIComponent(req.url.split('?')[0]));
        if (file.startsWith(DOCS_DIR) && fs.existsSync(file) && fs.statSync(file).isFile()) res.end(fs.readFileSync(file));
        else next();
      });
    },
    'astro:build:done': ({ dir }) => {
      fs.cpSync(path.join(DOCS_DIR, 'images'), path.join(dir.pathname, IMAGE_BASE), { recursive: true });
    },
  },
};

export default defineConfig({
  markdown: { processor: satteri({ mdastPlugins: [docsLinks()] }) },
  site: 'https://oscairn.org',
  redirects,
  integrations: [
    starlight({
      title: 'Oscairn',
      description: 'Oscairn is an open instrument platform: one realtime host for synthesis engines, samplers, effects and sequencers.',
      favicon: '/favicon.svg',
      sidebar,
      head: [{ tag: 'script', content: GTM_SCRIPT }],
      customCss: ['@fontsource/inter/latin-400.css', '@fontsource/inter/latin-600.css', '@fontsource/inter/latin-700.css', './src/styles/tokens.css', './src/styles/header.css', './src/styles/starlight.css'],
      components: {
        Header: './src/components/Header.astro',
        Sidebar: './src/components/Sidebar.astro',
        MobileMenuToggle: './src/components/MobileMenuToggle.astro',
        DraftContentNotice: './src/components/NoNotice.astro',
        ThemeSelect: './src/components/ThemeButton.astro',
        SkipLink: './src/components/SkipLink.astro',
        SiteTitle: './src/components/SiteTitle.astro',
        MobileMenuFooter: './src/components/MobileMenuFooter.astro',
      },
      lastUpdated: false,
      pagination: true,
    }),
    docsImages,
  ],
});
