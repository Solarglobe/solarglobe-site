// node scripts/sync-cgv.js /chemin/vers/cgv-original.html --check  (ou --write)
// Entrée locale : édition HTML SolarNext rendue, jamais un modèle ou un dossier client.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const assert = require('node:assert/strict');

const [source, mode] = process.argv.slice(2);
assert(source && ['--check', '--write'].includes(mode), 'Usage : node scripts/sync-cgv.js cgv-original.html --check|--write');
const crm = fs.readFileSync(source, 'utf8').trim().replace(/\r\n?/g, '\n');
const file = path.resolve(__dirname, '../cgv/index.html');
const page = fs.readFileSync(file, 'utf8');
const parts = crm.match(/^<div class="cgv-doc">\s*([\s\S]+?)\s*<\/div>$/);
assert(parts && !crm.includes('{{'), 'Édition HTML SolarNext rendue obligatoire');
const content = parts[1].replaceAll(
  '<div class="cgv-garanties" style="border: 1px solid currentColor; padding: 1em;">',
  '<div class="cgv-garanties">'
);
const stack = [];
for (const [tag, close, name] of content.matchAll(/<(\/?)([a-z0-9]+)[^>]*>/gi)) {
  if (tag === '<br>') continue;
  assert(tag === '<div class="cgv-garanties">' || tag === '</div>' || /^<\/?(?:h[234]|p|ul|li|strong|em)>$/.test(tag), 'Balise ou attribut non autorisé dans les CGV');
  if (close) assert.equal(stack.pop(), name, 'Balises déséquilibrées');
  else stack.push(name);
}
assert.equal(stack.length, 0, 'Balises non fermées');
assert(!content.replace(/<\/?[a-z0-9]+[^>]*>/gi, '').includes('<'), 'Balisage invalide');
const edition = content.match(/Dernière mise à jour : (\d{2}\/\d{2}\/\d{4}) — version (v\d+)\./);
assert(edition && content.includes('Dernière mise à jour : ' + edition[1] + ' (' + edition[2] + ').'), 'Date ou version incohérente');
const [day, month, year] = edition[1].split('/');
const date = new Date(year + '-' + month + '-' + day + 'T00:00:00Z');
assert(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === [year, month, day].join('-'), 'Date civile impossible');
assert(/^v[1-9]\d+$/.test(edition[2]) && Number(edition[2].slice(1)) > 9, 'Numéro antérieur ou égal à la V9');
assert(content.includes('SolarGlobe © ' + year + '.'), 'Millésime incohérent');
assert(content.startsWith('<h2>SOLARGLOBE — Conditions Générales de Vente</h2>'), 'En-tête inattendu');
assert.equal((content.match(/<div class="cgv-garanties">/g) || []).length, 1, 'Encadré des garanties absent ou répété');
// An old edition can have 22 articles too. Never import an uncorrected V9.
const bodyText = content.replace(/<[^>]*>/g, ' ').replace(/\s+/gu, ' ').trim().normalize('NFC');
assert.equal((bodyText.match(/capital de 2 000 (?:€|euros)/gu) || []).length, 2, 'Capital social incohérent');
for (const term of [
  'visite technique favorable documentée',
  'après transmission au Client de l’attestation de conformité visée par le Consuel, avec preuve d’envoi',
  '30 jours calendaires suivant l’encaissement de l’acompte',
  'la commande SolarGlobe est annulée sans frais',
  'declarer-un-litige@cm2c.net',
  'RCS Meaux 988 455 416',
  'SIRET 988 455 416 00012',
  'ce délai s’applique aussi au dernier colis',
  'Commandé le (*)/reçu le (*) :',
  '(*) Rayez la mention inutile.',
]) assert(bodyText.includes(term), 'Référence absente dans les CGV : ' + term);
const [title, ...articles] = content.split('<h3>');
assert.equal(articles.length, 23, 'Il faut 22 articles et une annexe');
const toc = page.match(/<nav class="sg-cgv-sommaire[^>]*>([\s\S]*?)<\/nav>/);
assert(toc, 'Sommaire absent');
const targets = [...toc[1].matchAll(/href="#([^"]+)"/g)].map(m => m[1]);
assert.deepEqual(targets, [...Array.from({length: 22}, (_, i) => 'article-' + (i + 1)), 'annexe-retractation'], 'Sommaire incohérent');
assert(articles[22].startsWith('ANNEXE — Formulaire de rétractation</h3>'), 'Formulaire absent');
const links = new Map([
  ['https://solarglobe.fr', 'https://solarglobe.fr'],
  ['www.solarglobe.fr/contact/', 'https://www.solarglobe.fr/contact/'],
  ['contact@solarglobe.fr', 'mailto:contact@solarglobe.fr'],
  ['+33 1 72 99 47 53', 'tel:+33172994753'],
  ['www.cm2c.net/declarer-un-litige.php', 'https://www.cm2c.net/declarer-un-litige.php'],
  ['declarer-un-litige@cm2c.net', 'mailto:declarer-un-litige@cm2c.net'],
  ['01 89 47 00 14', 'tel:+33189470014']
]);

function format(body) {
  let html = body.trim().replaceAll('<h4>', '<h3 class="sg-cgv-sub">').replaceAll('</h4>', '</h3>');
  for (const [label, url] of links) html = html.replaceAll(label, '<a href="' + url + '">' + label + '</a>');
  return html.replaceAll('\n', '\n      ');
}

const intro = title.trim().replace('<h2>', '<h2 class="sg-cgv-h">');
const sections = ['    <header class="sg-cgv-article">\n      ' + format(intro) + '\n    </header>'];
articles.forEach((text, i) => {
  const annex = i === 22;
  const name = annex ? 'ANNEXE' : 'ARTICLE ' + (i + 1);
  const id = annex ? 'annexe-retractation' : 'article-' + (i + 1);
  const [heading, body, extra] = text.split('</h3>');
  assert(heading.startsWith(name + ' — ') && body?.trim() && !extra && page.includes('href="#' + id + '"'), 'Titre ou sommaire incohérent pour ' + name);
  let html = format(body);
  if (annex) html = html.replace('<ul>', '<ul class="sg-cgv-annexe-fields">');
  sections.push('    <article id="' + id + '" class="sg-cgv-article">\n' +
    '      <h2 class="sg-cgv-h"><span class="sg-cgk">' + name + ' —</span> ' + heading.slice(name.length + 3) + '</h2>\n' +
    '      ' + html + '\n    </article>');
});

const rendered = sections.join('\n\n');
const visible = html => html.replace(/<a [^>]+>|<\/a>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/gu, ' ').trim().normalize('NFC');
assert(visible(rendered) === visible(crm), 'Le texte généré diffère du texte SolarNext');
const block = /<!-- CGV SolarNext -->[\s\S]*?<!-- \/CGV SolarNext -->/g;
const badge = /(<span id="cgv-edition" class="text-gold font-semibold">)[^<]*(<\/span>)/g;
assert.equal(page.match(block)?.length, 1, 'Bloc CGV absent ou répété');
assert.equal(page.match(badge)?.length, 1, 'Référence CGV absente ou répétée');
const updated = page.replace(block, () => '<!-- CGV SolarNext -->\n' + rendered + '\n    <!-- /CGV SolarNext -->')
  .replace(badge, (_, start, end) => start + edition[1] + ' — version ' + edition[2] + end);
for (const id of targets) assert.equal(updated.split('id="' + id + '"').length, 2, 'Ancre absente ou répétée ' + id);
if (mode === '--write') fs.writeFileSync(file, updated);
else assert(page === updated, 'Écart entre SolarNext et cgv/index.html');
console.log('SHA-256 du texte normalisé ' + createHash('sha256').update(visible(rendered)).digest('hex'));
console.log('CGV ' + edition[2] + ' du ' + edition[1] + ' • 22 articles et annexe • ' + mode);
