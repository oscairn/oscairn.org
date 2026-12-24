// Link rewriting: run with `npm test` (needs the code repository's docs folder, see lib/config.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { markdownToHtml } from 'satteri';
import { DOCS_DIR, GITHUB_REF, PLUGINS_DIR } from '../lib/config.mjs';
import { deviceMatrix, docsLinks, listDevices } from '../lib/docs.mjs';
import { PLUGINS, pluginByPackageId, pluginDocSource, pluginDocUrl, pluginEditUrl } from '../lib/plugins.mjs';

const render = (md, rel = 'rfcs/0024-device-profiles.md') =>
  markdownToHtml(md, { mdastPlugins: [docsLinks()], fileURL: pathToFileURL(path.join(DOCS_DIR, rel)) }).html;

test('a link to a doc becomes the page URL, with its anchor', () => {
  assert.match(render('[a](../developing/architecture.md#core-idea)'), /href="\/docs\/developing\/architecture\/#core-idea"/);
  assert.match(render('[a](0006-packages-and-portability.md)'), /href="\/docs\/rfcs\/0006-packages-and-portability\/"/);
});
test('README files are the section index', () => {
  assert.match(render('[a](README.md)'), /href="\/docs\/rfcs\/"/);
  assert.match(render('[a](../README.md)'), /href="\/docs\/"/);
  assert.match(render('[a](../devices/index.md)'), /href="\/docs\/devices\/"/);
});
test('a link to where a file stood before the folders finds it', () => {
  assert.match(render('[a](rust-ui.md#at-rest)', 'fantom-0.md'), /href="\/docs\/developing\/host\/rust-ui\/#at-rest"/);
  assert.ok(render('[a](panel-map.schema.json)', 'fantom-0.md').includes(`/blob/${GITHUB_REF}/docs/developing/formats/panel-map.schema.json"`));
});
test('every device page has a support matrix with a tier and a conversion figure', () => {
  assert.ok(listDevices().length >= 3);
  for (const d of listDevices()) assert.match(d.matrix.conversion, /^(\d+(\.\d+)?%|N\/A)$/, d.rel);
  assert.equal(listDevices().find((d) => d.rel === 'devices/roland-fantom-0/index.md').matrix.badge, 'Supported');
  assert.equal(deviceMatrix('README.md'), null);
});
test('a link title survives', () => {
  assert.match(render('[a](../developing/roadmap.md "the roadmap")'), /href="\/docs\/developing\/roadmap\/" title="the roadmap"/);
});
test('files outside docs/ and non-Markdown files go to GitHub, directories to tree', () => {
  assert.ok(render('[a](../../hosts/common/profiles)').includes(`href="https://github.com/oscairn/oscairn/tree/${GITHUB_REF}/hosts/common/profiles"`));
  assert.ok(render('[a](../developing/formats/panel-map.schema.json)').includes(`href="https://github.com/oscairn/oscairn/blob/${GITHUB_REF}/docs/developing/formats/panel-map.schema.json"`));
});
test('images under docs/images load from /docs-images/, in Markdown and in raw HTML', () => {
  assert.match(render('![x](../images/desktop/home.png)'), /src="\/docs-images\/desktop\/home.png"/);
  assert.match(render('<img src="../images/desktop/home.png" alt="x">'), /src="\/docs-images\/desktop\/home.png"/);
});
test('reference-style links are rewritten', () => {
  assert.match(render('[a][r]\n\n[r]: ../developing/roadmap.md'), /href="\/docs\/developing\/roadmap\/"/);
});
test('code is never touched', () => {
  const html = render('`[a](../roadmap.md)`\n\n```md\n[a](../roadmap.md)\n```');
  assert.equal((html.match(/\.\.\/roadmap\.md/g) || []).length, 2);
});
test('external, anchor-only and site-absolute links stay', () => {
  const html = render('[a](https://example.com/x.md) [b](#here) [c](/docs/) [d](mailto:a@b.c)');
  for (const u of ['https://example.com/x.md', '#here', '/docs/', 'mailto:a@b.c']) assert.ok(html.includes(`href="${u}"`), u);
});
test('plugin docs rewrite relative links to each plugin repository on GitHub', () => {
  const organ = PLUGINS.find((p) => p.slug === 'organ');
  const { repoDir, sourceRel } = pluginDocSource(organ, PLUGINS_DIR);
  const fromReadme = markdownToHtml(
    '[params](docs/parameters.md#drawbars) [lic](LICENSE) [bench](#benchmark) [pkg](/packages/org.oscairn.organ/) `docs/parameters.md`',
    { mdastPlugins: [docsLinks(DOCS_DIR, PLUGINS_DIR)], fileURL: pathToFileURL(path.join(repoDir, 'README.md')) },
  ).html;
  assert.ok(fromReadme.includes('href="https://github.com/oscairn/organ/blob/main/docs/parameters.md#drawbars"'));
  assert.ok(fromReadme.includes('href="https://github.com/oscairn/organ/blob/main/LICENSE"'));
  assert.ok(fromReadme.includes('href="#benchmark"'));
  assert.ok(fromReadme.includes('href="/packages/org.oscairn.organ/"'));
  assert.ok(fromReadme.includes('<code>docs/parameters.md</code>'));

  const fromOverview = markdownToHtml(
    '[params](parameters.md#drawbars) [readme](../README.md) [bench](#benchmark) [pkg](/packages/org.oscairn.organ/)',
    { mdastPlugins: [docsLinks(DOCS_DIR, PLUGINS_DIR)], fileURL: pathToFileURL(path.join(repoDir, 'docs', 'overview.md')) },
  ).html;
  assert.ok(fromOverview.includes('href="https://github.com/oscairn/organ/blob/main/docs/parameters.md#drawbars"'));
  assert.ok(fromOverview.includes('href="https://github.com/oscairn/organ/blob/main/README.md"'));
  assert.ok(fromOverview.includes('href="#benchmark"'));
  assert.ok(fromOverview.includes('href="/packages/org.oscairn.organ/"'));

  assert.equal(pluginEditUrl(organ, sourceRel), `https://github.com/oscairn/organ/blob/main/${sourceRel}`);
});
test('official plugin registry maps all 12 plugins and published packages', () => {
  assert.equal(PLUGINS.length, 12);
  for (const id of [
    'org.oscairn.sampler', 'org.oscairn.va', 'org.oscairn.fm', 'org.oscairn.organ', 'org.oscairn.effects',
    'org.oscairn.arpeggiator', 'org.oscairn.classical-organ', 'org.oscairn.piano', 'org.oscairn.ep',
    'org.oscairn.matriarch', 'org.oscairn.la', 'org.oscairn.modular',
  ]) {
    const p = pluginByPackageId(id);
    assert.ok(p, id);
    assert.equal(p.status, 'Available');
    assert.match(pluginDocUrl(p.slug), /^\/docs\/instruments-and-effects\/[a-z-]+\/$/);
  }
  assert.equal(pluginByPackageId('org.oscairn.nonexistent'), null);
});
