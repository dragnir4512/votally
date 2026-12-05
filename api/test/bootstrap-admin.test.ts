import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { promoteBootstrapAdmin } from '../src/bootstrap-admin';
import { pool, q } from '../src/db';

const app = createApp();
afterAll(async () => { await pool.end(); });

describe('Premier administrateur sans console (BOOTSTRAP_ADMIN_EMAIL)', () => {
  it('promeut seulement un compte existant et vérifié, une seule fois', async () => {
    const email = `admin-${Math.random().toString(36).slice(2, 8)}@test.cm`;
    expect(await promoteBootstrapAdmin(email)).toMatch(/aucun compte vérifié/);
    const r = await request(app).post('/auth/register').send({ email, password: 'Motdepasse1', fullName: 'Admin', acceptTerms: true });
    expect(await promoteBootstrapAdmin(email)).toMatch(/aucun compte vérifié/);         // inscrit mais pas encore vérifié
    await request(app).post('/auth/verify').send({ email, code: r.body.devCode }).expect(200);
    expect(await promoteBootstrapAdmin(email.toUpperCase())).toMatch(/promu administrateur/);
    expect((await q('SELECT role, staff_role FROM users WHERE email = $1', [email])).rows[0]).toEqual({ role: 'admin', staff_role: 'super_admin' });
    expect(await promoteBootstrapAdmin(email)).toMatch(/déjà administrateur/);
  });
});
