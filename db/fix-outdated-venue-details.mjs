// Corrects outdated venue details, checked against each organizer's site on 2026-12-24.
// Dry run by default: node db/fix-outdated-venue-details.mjs
// Write changes:      node db/fix-outdated-venue-details.mjs --apply
import { neon } from '@neondatabase/serverless';
import fs from 'fs';

if (!process.env.NEON_DB_KEY) {
  const env = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8');
  for (const line of env.split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) process.env[m[1]] = m[2];
  }
}

const sql = neon(process.env.NEON_DB_KEY);
const apply = process.argv.includes('--apply');
const OLD = 'Museum of Spanish Colonial Art';
const NEW = 'Nuevo Mexicano Heritage Arts Museum';

// [from, to, expected number of matches]
const postEdits = {
  'santa-fe-taos-art-corridor-road-trip': [
    ["Ortega's Weaving Shop in Chimayó is open daily 9am–5pm; ortegasweaving.com.",
     "Ortega's Weaving Shop in Chimayó currently lists temporary hours of Wednesday to Saturday, 10am–4pm; check ortegasweaving.com before you go.", 1],
  ],
  'santa-fe-museum-hill-guide': [
    [`<h2>The ${OLD}</h2>`, `<h2>The ${NEW}</h2>`, 1],
    [`The ${OLD} is the only`, `The ${NEW}, known until 2024 as the ${OLD}, is the only`, 1],
    ['New Mexico residents get free admission to all four museums; out-of-state visitors pay admission at each institution.',
     `Admission varies by museum. The ${NEW} is free to everyone, and the Museum of International Folk Art charges $7 for New Mexico resident adults and $12 for non-residents. Check each museum's website for current prices, hours and seasonal closures.`, 1],
  ],
  'southwest-folk-art-craft-galleries-guide': [[OLD, NEW, 1]],
  'scottsdale-thursday-art-walk-guide': [
    ["roughly 85 galleries in Scottsdale's Old Town arts district open", "galleries across Scottsdale's Old Town arts district open", 1],
    ['The ArtWalk runs every Thursday year-round, with the exception of Thanksgiving.',
     'The ArtWalk runs on Thursdays year-round, with breaks around some holidays. Check scottsdalegalleries.com for the current schedule.', 1],
    ['The ArtWalk runs every Thursday, 7–9pm, year-round except Thanksgiving.',
     'The ArtWalk runs on Thursdays, 7–9pm, year-round, with breaks around some holidays.', 1],
  ],
};

const queries = [];
for (const [slug, edits] of Object.entries(postEdits)) {
  const [post] = await sql`SELECT content FROM posts WHERE slug = ${slug}`;
  if (!post) throw new Error(`Missing guide: ${slug}`);
  let content = post.content;
  for (const [from, to, expected] of edits) {
    const found = content.split(from).length - 1;
    if (found !== expected) throw new Error(`${slug}: expected ${expected} match(es), found ${found}: ${from}`);
    content = content.replaceAll(from, to);
    console.log(`\n${slug}\n  - ${from}\n  + ${to}`);
  }
  queries.push(sql`UPDATE posts SET content = ${content}, updated_at = NOW() WHERE slug = ${slug} AND content = ${post.content}`);
}

const [listing] = await sql`SELECT name, full_description, meta_title, website_url FROM listings WHERE slug = 'museum-of-spanish-colonial-art-santa-fe'`;
if (listing?.name !== OLD) throw new Error(`Unexpected listing name: ${listing?.name}`);
const description = listing.full_description.replace(`The ${OLD} is`, `The ${NEW}, known until 2024 as the ${OLD}, is`);
if (description === listing.full_description) throw new Error('Listing description did not match');
const metaTitle = listing.meta_title.replace(OLD, NEW);
console.log(`\nlisting\n  - ${OLD} (${listing.website_url})\n  + ${NEW} (https://nmheritagearts.org)`);
queries.push(sql`UPDATE listings SET name = ${NEW}, full_description = ${description}, meta_title = ${metaTitle},
  website_url = 'https://nmheritagearts.org', updated_at = NOW() WHERE slug = 'museum-of-spanish-colonial-art-santa-fe'`);

const [expo] = await sql`SELECT event_date::text AS d FROM events WHERE slug = 'arizona-fine-art-expo-2027'`;
if (expo?.d !== '2027-01-16') throw new Error(`Unexpected Expo date: ${expo?.d}`);
console.log('\narizona-fine-art-expo-2027\n  - 2027-01-16\n  + 2027-01-15');
queries.push(sql`UPDATE events SET event_date = '2027-01-15', updated_at = NOW() WHERE slug = 'arizona-fine-art-expo-2027'`);

if (apply) {
  await sql.transaction(queries);
  console.log(`\nApplied ${queries.length} updates. Redeploy the site to publish them.`);
} else {
  console.log(`\nDry run: ${queries.length} updates ready, nothing written.`);
}
