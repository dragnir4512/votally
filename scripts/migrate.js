#!/usr/bin/env node
// Exécuteur de migrations minimal : applique db/migrations/*.sql dans l'ordre, une transaction par fichier,
// et refuse de continuer si un fichier déjà appliqué a été modifié (checksum).
//   node scripts/migrate.js up            applique les migrations en attente
//   node scripts/migrate.js status        liste l'état de chaque migration
//   node scripts/migrate.js down 026      annule la DERNIÈRE migration appliquée (ici 026) avec
//                                         db/migrations/down/026_*.down.sql, dans une transaction.
// Un script « down » refuse lui-même de s'exécuter s'il ferait perdre des données nouvelles.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { Client } = require('pg');

const DIR = path.join(__dirname, '..', 'db', 'migrations');
const DOWN_DIR = path.join(DIR, 'down');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function main() {
  const cmd = process.argv[2] || 'up';
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL manquant (voir .env.example)');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const applied = new Map((await db.query('SELECT version, checksum FROM schema_migrations')).rows.map(r => [r.version, r.checksum]));
    const files = fs.readdirSync(DIR).filter(f => f.endsWith('.sql')).sort();

    if (cmd === 'status') {
      for (const f of files) console.log(`${applied.has(f) ? '✔ appliquée ' : '… en attente'}  ${f}`);
      return;
    }
    if (cmd === 'down') {
      const wanted = String(process.argv[3] || '');
      if (!/^\d{3}$/.test(wanted)) throw new Error('Usage : node scripts/migrate.js down NNN (ex. down 026)');
      const appliedSorted = files.filter((f) => applied.has(f));
      const last = appliedSorted[appliedSorted.length - 1];
      if (!last || !last.startsWith(wanted + '_')) {
        throw new Error(`Seule la dernière migration appliquée peut être annulée (${last ?? 'aucune'}).`);
      }
      const downFile = last.replace(/\.sql$/, '.down.sql');
      const downPath = path.join(DOWN_DIR, downFile);
      if (!fs.existsSync(downPath)) throw new Error(`Pas de script de retour arrière pour ${last} (attendu : db/migrations/down/${downFile}).`);
      process.stdout.write(`← ${downFile} ... `);
      try {
        await db.query('BEGIN');
        await db.query(fs.readFileSync(downPath, 'utf8'));
        await db.query('DELETE FROM schema_migrations WHERE version = $1', [last]);
        await db.query('COMMIT');
        console.log('ok');
      } catch (e) {
        await db.query('ROLLBACK');
        console.log('REFUSÉ');
        throw e;
      }
      return;
    }
    if (cmd !== 'up') throw new Error(`Commande inconnue : ${cmd} (up, status, down NNN)`);
    for (const f of files) {
      const sql = fs.readFileSync(path.join(DIR, f), 'utf8');
      const sum = sha(sql);
      if (applied.has(f)) {
        if (applied.get(f) !== sum) throw new Error(`Migration ${f} modifiée après application : créer une nouvelle migration à la place.`);
        continue;
      }
      process.stdout.write(`→ ${f} ... `);
      try {
        await db.query('BEGIN');
        await db.query(sql);
        await db.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [f, sum]);
        await db.query('COMMIT');
        console.log('ok');
      } catch (e) {
        await db.query('ROLLBACK');
        console.log('ÉCHEC');
        throw e;
      }
    }
    console.log('Base à jour.');
  } finally {
    await db.end();
  }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
