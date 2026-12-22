// Reads the docs folder in place: lists the Markdown files, derives titles from the first
// heading, rewrites relative links and image paths, and loads them as a content collection.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DOCS_DIR, GITHUB, GITHUB_BRANCH, GITHUB_REF, IMAGE_BASE, PLUGINS_DIR } from './config.mjs';
import {
  PLUGINS,
  pluginDocEntryId,
  pluginDocSource,
  pluginEditUrl,
  pluginHeaderMarkdown,
  pluginsIndexMarkdown,
  rewritePluginUrl,
} from './plugins.mjs';

/** Docs that are not published (internal work orders), as paths relative to DOCS_DIR. */
export const EXCLUDED_DOCS = new Set(['developing/host/packages-repository-changes.md']);

/** Every .md file under DOCS_DIR (except EXCLUDED_DOCS) as paths relative to it, with "/" separators. */
export function listDocs(dir = DOCS_DIR) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.md')) {
        const rel = path.relative(dir, p).split(path.sep).join('/');
        if (!EXCLUDED_DOCS.has(rel)) out.push(rel);
      }
    }
  };
  walk(dir);
  return out.sort();
}

/** "rfcs/0001-x.md" -> "docs/rfcs/0001-x"; "README.md" -> "docs", "rfcs/README.md" -> "docs/rfcs",
 *  "devices/index.md" -> "docs/devices". */
export function entryId(rel) {
  let id = rel.replace(/\.md$/, '');
  id = id.replace(/(^|\/)(README|index)$/, '');
  return ['docs', id].filter(Boolean).join('/');
}
export const pageUrl = (rel) => '/' + entryId(rel) + '/';

/** Files that moved or were renamed, by their old name: "rust-ui.md" -> "developing/host/rust-ui.md". */
export function movedDocs(dir = DOCS_DIR) {
  const moved = new Map([['kick.md', 'devices/behringer-kick-ignite.md'], ['devices/kick.md', 'devices/behringer-kick-ignite.md'], ['yamaha-esp-samples-research.md', 'devices/yamaha-montage-modx-m.md']]);
  for (const f of fs.readdirSync(dir, { recursive: true })) {
    const rel = f.split(path.sep).join('/');
    if (/^developing\/.*\.(md|json)$/.test(rel) && !rel.endsWith('/index.md')) moved.set(path.posix.basename(rel), rel);
  }
  for (const [name, rel] of moved) if (fs.existsSync(path.join(dir, name)) || !fs.existsSync(path.join(dir, rel))) moved.delete(name);
  return moved;
}

/** The Status & Support Matrix at the top of a device page, as { tier, 'physically tested', ... }; null without one. */
export function deviceMatrix(rel, dir = DOCS_DIR) {
  const section = fs.readFileSync(path.join(dir, rel), 'utf8').split(/^## Status & Support Matrix\s*$/m)[1]?.split(/^## /m)[0];
  if (!section) return null;
  const rows = [...section.matchAll(/^\| \*\*(.+?)\*\* \| (.+?) \|\s*$/gm)]
    .map(([, name, value]) => [name.toLowerCase(), value.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')]);
  const m = Object.fromEntries(rows);
  const conversion = m['sound / performance conversion']?.match(/^(\d+(?:\.\d+)?%|N\/A)/)?.[1];
  if (!m.tier || !m['physically tested'] || !conversion) throw new Error(`${rel}: the support matrix lacks its tier, test or conversion row`);
  const tier = m.tier.match(/^(Supported|Experimental|Conversion|Controller)\b/)?.[1];
  if (!tier) throw new Error(`${rel}: the tier must start with Supported, Experimental, Conversion or Controller`);
  return { ...m, conversion, badge: tier };
}

/** The device pages with their matrices, in file order. */
export const listDevices = (dir = DOCS_DIR) =>
  listDocs(dir).filter((f) => f.startsWith('devices/') && f !== 'devices/index.md')
    .map((rel) => ({ rel, title: titleOf(rel, dir), url: pageUrl(rel), matrix: deviceMatrix(rel, dir) })).filter((d) => d.matrix);

/** The page a section of the sidebar opens with. */
export const isOverview = (rel) => ['README.md', 'developing/index.md', 'devices/index.md'].includes(rel);

const FENCE = /^\s{0,3}(```+|~~~+)/;

/** First "# Heading" outside code fences, and the text without that line. */
export function splitTitle(text, fallback) {
  const lines = text.split('\n');
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const f = lines[i].match(FENCE);
    if (f) { fence = fence ? (lines[i].trim().startsWith(fence[0][0]) ? null : fence) : f[1]; continue; }
    if (fence) continue;
    const m = lines[i].match(/^#\s+(.+?)\s*#*\s*$/);
    if (m) {
      lines.splice(i, 1);
      return { title: m[1].replace(/`/g, ''), body: lines.join('\n') };
    }
  }
  return { title: fallback, body: text };
}

export const titleOf = (rel, dir = DOCS_DIR) =>
  splitTitle(fs.readFileSync(path.join(dir, rel), 'utf8'), rel).title;

const IMG_EXT = /\.(png|jpe?g|gif|svg|webp)$/i;

/** Where a link written in the file `rel` (relative to DOCS_DIR) should point on the site. */
export function rewriteUrl(url, rel, known, dir = DOCS_DIR) {
  // shortcut: this heading of fantom-0.md was renamed and its one link was not; drop the line once the docs fix it.
  if (rel === 'fantom-0.md' && url === '#what-the-app-does-that-the-hardware-depends-on') return '#what-rolands-programs-do';
  if (/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url)) return url; // absolute, site-absolute, mailto:, anchor
  const m = url.match(/^([^#?]*)([?#].*)?$/);
  const target = decodeURI(m[1]);
  const tail = m[2] || '';
  if (!target) return url;
  let resolved = path.posix.normalize(path.posix.join(path.posix.dirname(rel), target)); // relative to docs/
  if (!fs.existsSync(path.join(dir, resolved))) resolved = movedDocs(dir).get(resolved) ?? resolved;
  const inDocs = !resolved.startsWith('..');
  if (inDocs && known.has(resolved)) return pageUrl(resolved) + tail.replace(/^\?[^#]*/, '');
  // Images under docs/images are copied to IMAGE_BASE at build (astro.config.mjs).
  if (resolved.startsWith('images/') && IMG_EXT.test(resolved) && fs.existsSync(path.join(dir, resolved))) return IMAGE_BASE + resolved.slice('images/'.length);
  // Anything else (schemas, source files, directories) lives in the code repository: link to GitHub.
  const repoPath = path.posix.normalize(path.posix.join('docs', resolved)).replace(/\/$/, '');
  if (repoPath.startsWith('..')) return url;
  const abs = path.join(dir, '..', repoPath);
  const kind = fs.existsSync(abs) && fs.statSync(abs).isDirectory() ? 'tree' : 'blob';
  return `${GITHUB}/${kind}/${GITHUB_REF}/${repoPath}${tail}`;
}

const RAW_ATTR = /(\s(?:src|href)=")([^"]+)(")/g;

/**
 * An mdast plugin for the Astro 7 markdown pipeline (satteri): rewrites links, images, reference
 * definitions and raw src/href attributes in the Markdown syntax tree, so code is never touched.
 * It needs the file's path, which the loader passes as `fileURL` to renderMarkdown.
 */
export function docsLinks(dir = DOCS_DIR, pluginsDir = PLUGINS_DIR) {
  let known;
  let pluginRoots;
  return (ctx) => {
    if (!ctx.fileURL) return null;
    if (ctx.fileURL.pathname.startsWith(pathToFileURL(dir).pathname + '/')) {
      known ??= new Set(listDocs(dir));
      const rel = path.relative(dir, fileURLToPath(ctx.fileURL)).split(path.sep).join('/');
      const fix = (u) => rewriteUrl(u, rel, known, dir);
      return {
        name: 'oscairn-docs-links',
        link: (node, c) => c.setProperty(node, 'url', fix(node.url)),
        image: (node, c) => c.setProperty(node, 'url', fix(node.url)),
        definition: (node, c) => c.setProperty(node, 'url', fix(node.url)),
        html: (node, c) => c.setProperty(node, 'value', node.value.replace(RAW_ATTR, (_, a, u, z) => a + fix(u) + z)),
      };
    }
    pluginRoots ??= PLUGINS.map((plugin) => {
      const { repoDir } = pluginDocSource(plugin, pluginsDir);
      return { plugin, repoDir, prefix: pathToFileURL(repoDir).pathname + '/' };
    });
    const match = pluginRoots.find((p) => ctx.fileURL.pathname.startsWith(p.prefix));
    if (!match) return null;
    const rel = path.relative(match.repoDir, fileURLToPath(ctx.fileURL)).split(path.sep).join('/');
    const fix = (u) => rewritePluginUrl(u, match.plugin, rel, match.repoDir);
    return {
      name: 'oscairn-plugin-docs-links',
      link: (node, c) => c.setProperty(node, 'url', fix(node.url)),
      image: (node, c) => c.setProperty(node, 'url', fix(node.url)),
      definition: (node, c) => c.setProperty(node, 'url', fix(node.url)),
      html: (node, c) => c.setProperty(node, 'value', node.value.replace(RAW_ATTR, (_, a, u, z) => a + fix(u) + z)),
    };
  };
}

/** GFM task-list boxes come out as unlabeled inputs; give each a name for screen readers. */
function labelCheckboxes(r) {
  r.html = r.html.replace(/<input ([^>]*type="checkbox"[^>]*)>/g, (m, attrs) =>
    /aria-label/.test(attrs) ? m : `<input ${attrs} aria-label="${/\bchecked\b/.test(attrs) ? 'done' : 'not done'}">`);
  return r;
}

/** Content collection loader: one entry per Markdown file, no front matter needed. */
export function docsLoader() {
  return {
    name: 'oscairn-docs',
    async load({ store, renderMarkdown, watcher, logger, parseData }) {
      const files = listDocs();
            store.clear();
      for (const rel of files) {
        const raw = fs.readFileSync(path.join(DOCS_DIR, rel), 'utf8');
        const { title, body } = splitTitle(raw, rel);
        const id = entryId(rel);
        const data = await parseData({
          id,
          data: {
            title,
            editUrl: `${GITHUB}/edit/${GITHUB_BRANCH}/docs/${rel}`,
            ...(isOverview(rel) ? { sidebar: { label: 'Overview' } } : {}),
          },
        });
        const fileURL = pathToFileURL(path.join(DOCS_DIR, rel));
        store.set({ id, data, body, rendered: labelCheckboxes(await renderMarkdown(body, { fileURL })) });
      }
      // Instruments & Effects index + one page per official plugin, sourced from each plugin's repository.
      const indexId = 'docs/instruments-and-effects';
      const indexBody = pluginsIndexMarkdown();
      const indexData = await parseData({
        id: indexId,
        data: { title: 'Instruments & Effects', editUrl: false, sidebar: { label: 'Overview' } },
      });
      store.set({ id: indexId, data: indexData, body: indexBody, rendered: labelCheckboxes(await renderMarkdown(indexBody)) });

      let pluginCount = 0;
      for (const plugin of PLUGINS) {
        const { repoDir, sourceRel, absPath } = pluginDocSource(plugin);
        if (!fs.existsSync(absPath)) {
          throw new Error(`Missing plugin doc ${absPath} for ${plugin.id} (set OSCAIRN_PLUGINS_DIR or check out oscairn/${plugin.repo})`);
        }
        const raw = fs.readFileSync(absPath, 'utf8');
        const { title, body } = splitTitle(raw, `Oscairn ${plugin.name}`);
        const fullBody = `${pluginHeaderMarkdown(plugin, repoDir)}\n${body}`;
        const id = pluginDocEntryId(plugin.slug);
        const data = await parseData({
          id,
          data: { title, editUrl: pluginEditUrl(plugin, sourceRel) },
        });
        const fileURL = pathToFileURL(absPath);
        store.set({ id, data, body: fullBody, rendered: labelCheckboxes(await renderMarkdown(fullBody, { fileURL })) });
        watcher?.add(repoDir);
        pluginCount++;
      }

      // Starlight's 404 page reads a docs entry with this id; the docs folder has none, so the site supplies a draft one (a draft is not routed as a page).
      const notFound = { title: 'Page not found', draft: true, editUrl: false, tableOfContents: false };
      store.set({ id: '404', data: await parseData({ id: '404', data: notFound }),
        body: 'There is nothing at this address. Try the [docs](/docs/), the [packages](/packages/) or the [start page](/).',
        rendered: await renderMarkdown('There is nothing at this address. Try the [docs](/docs/), the [packages](/packages/) or the [start page](/).') });
      logger.info(`${files.length} docs read from ${DOCS_DIR}, ${pluginCount} plugin docs read from ${PLUGINS_DIR}`);
      watcher?.add(DOCS_DIR);
    },
  };
}
