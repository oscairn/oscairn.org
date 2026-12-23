// Official Oscairn instruments & effects: metadata, source discovery from plugin repo checkouts,
// link rewriting to each plugin's GitHub repository, and generated index/header Markdown.
import fs from 'node:fs';
import path from 'node:path';
import { PLUGINS_DIR, PLUGIN_GITHUB_ORG, GITHUB_BRANCH } from './config.mjs';
import pluginsData from '../src/data/plugins.json' with { type: 'json' };

export const PLUGINS = pluginsData;
export const PLUGIN_BADGES = { Planned: 'note' };

export const pluginDocEntryId = (slug) => `docs/instruments-and-effects/${slug}`;
export const pluginDocUrl = (slug) => `/${pluginDocEntryId(slug)}/`;
export const pluginRepoUrl = (repo) => `${PLUGIN_GITHUB_ORG}/${repo}`;

const BY_PACKAGE_ID = new Map(PLUGINS.filter((p) => p.packageId).map((p) => [p.packageId, p]));
export const pluginByPackageId = (id) => BY_PACKAGE_ID.get(id) || null;

/** Locate the local checkout of a plugin repository under pluginsDir. */
export function pluginRepoDir(plugin, pluginsDir = PLUGINS_DIR) {
  const direct = path.join(pluginsDir, plugin.repo);
  if (plugin.repo === 'effects') {
    const rustDir = path.join(pluginsDir, 'effects-rs');
    if (fs.existsSync(rustDir) && !fs.existsSync(path.join(direct, 'Cargo.toml'))) return rustDir;
  }
  return direct;
}

/** Which file in a plugin repository provides its main doc page: docs/overview.md if present, else README.md. */
export function pluginDocSource(plugin, pluginsDir = PLUGINS_DIR) {
  const repoDir = pluginRepoDir(plugin, pluginsDir);
  const overview = path.join(repoDir, 'docs', 'overview.md');
  const sourceRel = fs.existsSync(overview) ? 'docs/overview.md' : 'README.md';
  const absPath = path.join(repoDir, sourceRel);
  return { repoDir, sourceRel, absPath };
}

/** Link to the source file in the plugin's GitHub repository. */
export const pluginEditUrl = (plugin, sourceRel) =>
  `${pluginRepoUrl(plugin.repo)}/blob/${GITHUB_BRANCH}/${sourceRel}`;

/** Rewrite a relative link in a plugin repository's Markdown file to point at that repository on GitHub. */
export function rewritePluginUrl(url, plugin, sourceRel, repoDir) {
  if (/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(url)) return url;
  const m = url.match(/^([^#?]*)([?#].*)?$/);
  const target = decodeURI(m[1]);
  const tail = m[2] || '';
  if (!target) return url;
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(sourceRel), target)).replace(/\/$/, '');
  if (resolved.startsWith('..')) return url;
  const abs = path.join(repoDir, resolved);
  const isDir = target.endsWith('/') || (fs.existsSync(abs) && fs.statSync(abs).isDirectory());
  return `${pluginRepoUrl(plugin.repo)}/${isDir ? 'tree' : 'blob'}/${GITHUB_BRANCH}/${resolved}${tail}`;
}

/** Concise metadata table prepended to each plugin's sourced doc page so /packages and GitHub links are always present. */
export function pluginHeaderMarkdown(plugin, repoDir) {
  const repoUrl = pluginRepoUrl(plugin.repo);
  const pkgCell = plugin.packageId
    ? `[${plugin.packageId}](/packages/${plugin.packageId}/)`
    : `Planned (not yet published — see [Package catalog](/packages/))`;
  const extraDocs = [];
  if (fs.existsSync(path.join(repoDir, 'docs', 'parameters.md'))) {
    extraDocs.push(`[Parameters](${repoUrl}/blob/${GITHUB_BRANCH}/docs/parameters.md)`);
  }
  if (fs.existsSync(path.join(repoDir, 'docs', 'models.md'))) {
    extraDocs.push(`[Models](${repoUrl}/blob/${GITHUB_BRANCH}/docs/models.md)`);
  }
  const rows = [
    `| **Status** | ${plugin.status} |`,
    `| **Plugin ID** | \`${plugin.id}\` |`,
    `| **Category** | ${plugin.category} |`,
    `| **Built-in default model** | ${plugin.defaultModel} |`,
    `| **Package** | ${pkgCell} |`,
    `| **Repository** | [oscairn/${plugin.repo}](${repoUrl})${extraDocs.length ? ' · ' + extraDocs.join(' · ') : ''} |`,
  ];
  return ['| | |', '| --- | --- |', ...rows, '', '---', ''].join('\n');
}

/** Generated overview page at /docs/instruments-and-effects/. */
export function pluginsIndexMarkdown() {
  const available = PLUGINS.filter((p) => p.status === 'Available');
  const planned = PLUGINS.filter((p) => p.status !== 'Available');
  const row = (p) => {
    const pkg = p.packageId
      ? `[Package](/packages/${p.packageId}/)`
      : `[Roadmap](${pluginRepoUrl(p.repo)}/issues/1)`;
    return `| [${p.name}](${pluginDocUrl(p.slug)}) | \`${p.id}\` | ${p.category} | ${p.defaultModel} | ${pkg} · [GitHub](${pluginRepoUrl(p.repo)}) |`;
  };
  return [
    'Oscairn ships official CLAP instruments, audio effects, and note effects as independent packages.',
    'Every plugin includes a built-in **Oscairn** default model so it works out of the box with no extra downloads.',
    'Additional voicing and model packs (such as `org.oscairn.organ.hammond`, `org.oscairn.effects.yamaha`, or RFC 0052 model packages) can be installed separately from the [Package catalog](/packages/).',
    '',
    'Each plugin page below is sourced directly from its repository so documentation stays in sync with the code.',
    '',
    '## Available',
    '',
    '| Plugin | Plugin ID | Category | Built-in default model | Links |',
    '| --- | --- | --- | --- | --- |',
    ...available.map(row),
    '',
    ...(planned.length
      ? [
          '## Planned',
          '',
          '| Plugin | Plugin ID | Category | Built-in default model | Links |',
          '| --- | --- | --- | --- | --- |',
          ...planned.map(row),
          '',
        ]
      : []),
  ].join('\n');
}
