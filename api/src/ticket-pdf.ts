import { createRequire } from 'node:module';
import sharp from 'sharp';
import type { TicketEventInfo, TicketLook } from './ticketing/look.js';

const require = createRequire(import.meta.url);
type QrCode = {
  addData(value: string): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
};
type QrCodeFactory = (typeNumber: 0, errorCorrectionLevel: 'M' | 'Q' | 'H') => QrCode;
const qrcode = require('qrcode-generator') as QrCodeFactory;

export interface TicketPdfItem {
  ticketId?: string;
  ticketCode: string;
  qrToken: string;
  ticketType: string;
  contestName: string;
  buyerName: string;
  orderReference: string;
  purchasedAt?: Date | string | null;
  location?: string | null;
  accessConditions?: string | null;
  accessStartsAt?: Date | string | null;
  accessEndsAt?: Date | string | null;
}

/** Habillage du billet : identité du mini-site et informations de l'événement. Absent = billet VOTALLY neutre. */
export interface TicketPdfBrand {
  look: TicketLook;
  event: TicketEventInfo;
  /** Images déjà lues dans le stockage (logo, fond, élément graphique). */
  images?: { logo?: Buffer | null; background?: Buffer | null; art?: Buffer | null };
  /** Billet d'exemple pour l'aperçu de l'organisateur : QR de démonstration, mention « Spécimen ». */
  specimen?: boolean;
}

// ---------- Mise en page ----------
const W = 420;             // A5 portrait, en points : lisible sur téléphone, s'imprime sur A4 ou A5
const H = 595;
const M = 26;              // marge
const STUB = 214;          // hauteur du talon (QR code et références)

const NEUTRAL: TicketLook = {
  thematiqueId: 'votally', universe: 'evenement', layout: 'classique', mode: 'light',
  colors: { primary: '#D71920', accent: '#111114', background: '#FFFFFF', surface: '#F6F6F7', text: '#17171B', onPrimary: '#FFFFFF' },
  headingFont: 'Helvetica', bodyFont: 'Helvetica', serif: false, upper: false, italic: false,
  logoKey: null, backgroundImageKey: null, artImageKey: null, customText: null,
};

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const frDateTime = (v: Date | string) => new Date(v).toLocaleString('fr-FR', {
  timeZone: 'Africa/Douala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
/** « 2026-12-20 » → « samedi 20 décembre 2026 » (date de l'événement, sans fuseau : c'est une date civile). */
export function eventDateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAYS[day]} ${d} ${MONTHS[m - 1]} ${y}`;
}
const hm = (t: string) => t.replace(':', ' h ');

// ---------- Texte (polices standard PDF, encodage WinAnsi : accents français conservés) ----------
const WIN: Record<string, number> = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, 'œ': 0x9c, 'Œ': 0x8c };
function pdfString(value: string): string {
  let out = '';
  for (const ch of value.replace(/[  ]/g, ' ')) {
    const code = ch.codePointAt(0)!;
    const b = WIN[ch] ?? (code >= 0x20 && code <= 0x7e ? code : code >= 0xa0 && code <= 0xff ? code : 0x3f);
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += '\\' + String.fromCharCode(b);
    else if (b < 0x80) out += String.fromCharCode(b);
    else out += '\\' + b.toString(8).padStart(3, '0');
  }
  return out;
}
type Font = 'F1' | 'F2' | 'F3' | 'F4' | 'F5';   // Helvetica, Helvetica-Bold, Times-Roman, Times-Bold, Times-Italic
/** Largeur approchée (points) : suffisante pour ajuster une taille et couper des lignes. */
function width(text: string, size: number, font: Font): number {
  let w = 0;
  for (const ch of text) {
    w += ch === ' ' ? 0.28 : /[A-ZÀ-Ý]/.test(ch) ? 0.68 : /[0-9]/.test(ch) ? 0.556 : /[iljtf.,:;'’!|]/.test(ch) ? 0.3 : /[mwMW]/.test(ch) ? 0.85 : 0.53;
  }
  const k = font === 'F2' ? 1.06 : font === 'F4' ? 0.98 : font === 'F3' || font === 'F5' ? 0.9 : 1;
  return w * size * k;
}
function fit(text: string, maxW: number, max: number, min: number, font: Font): number {
  let s = max;
  while (s > min && width(text, s, font) > maxW) s -= 0.5;
  return s;
}
function wrap(text: string, maxW: number, size: number, font: Font, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? line + ' ' + word : word;
    if (width(next, size, font) > maxW && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1]!.replace(/\s*\S*$/, '') + '…'; }
  return lines;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');

class Canvas {
  s = '';
  fill(hex: string) { this.s += rgb(hex) + ' rg\n'; return this; }
  stroke(hex: string, w = 1) { this.s += rgb(hex) + ' RG ' + w + ' w\n'; return this; }
  rect(x: number, y: number, w: number, h: number) { this.s += `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f\n`; return this; }
  line(x1: number, y1: number, x2: number, y2: number, dash = '') { this.s += `${dash ? '[' + dash + '] 0 d ' : ''}${x1} ${y1} m ${x2} ${y2} l S${dash ? ' [] 0 d' : ''}\n`; return this; }
  text(value: string, x: number, y: number, size: number, font: Font, color: string) {
    this.s += `${rgb(color)} rg BT /${font} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${pdfString(value)}) Tj ET\n`; return this;
  }
  /** Lettres espacées (étiquettes en petites capitales). */
  label(value: string, x: number, y: number, size: number, color: string, spacing = 1.2) {
    this.s += `${rgb(color)} rg BT /F2 ${size} Tf ${spacing} Tc ${x} ${y} Td (${pdfString(value.toUpperCase())}) Tj 0 Tc ET\n`; return this;
  }
  image(name: string, x: number, y: number, w: number, h: number) { this.s += `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /${name} Do Q\n`; return this; }
  alpha(a: 'GSa' | 'GSb' | 'GS1') { this.s += `/${a} gs\n`; return this; }
}

interface Img { name: string; jpeg: Buffer; w: number; h: number }

/** Image du stockage → JPEG (le PDF l'intègre tel quel), redimensionnée et posée sur un fond si elle est transparente. */
async function toJpeg(data: Buffer, box: { w: number; h: number; fit: 'cover' | 'inside' }, flatten: string): Promise<{ jpeg: Buffer; w: number; h: number } | null> {
  try {
    const { data: jpeg, info } = await sharp(data, { failOn: 'none' })
      .resize({ width: Math.round(box.w * 3), height: Math.round(box.h * 3), fit: box.fit, withoutEnlargement: box.fit === 'inside' })
      .flatten({ background: flatten }).jpeg({ quality: 86 }).toBuffer({ resolveWithObject: true });
    return { jpeg, w: info.width, h: info.height };
  } catch { return null; }   // image illisible : le billet reste valable sans elle
}

function drawQr(c: Canvas, token: string, x: number, y: number, size: number) {
  const qr = qrcode(0, 'Q');
  qr.addData(token);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 3;
  const cell = size / (count + quiet * 2);
  c.fill('#FFFFFF').rect(x, y, size, size).fill('#000000');
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (!qr.isDark(row, col)) continue;
      c.rect(x + (col + quiet) * cell, y + size - (row + quiet + 1) * cell, cell + 0.04, cell + 0.04);
    }
  }
}

// ---------- Un billet ----------
function ticketPage(t: TicketPdfItem, index: number, total: number, brand: TicketPdfBrand | null, imgs: Record<string, Img | undefined>): string {
  const look = brand?.look ?? NEUTRAL;
  const ev: TicketEventInfo = brand?.event ?? { date: null, startTime: null, doorsTime: null, venue: t.location ?? null, city: null, practicalInfo: null, instructions: null };
  const col = look.colors;
  const dark = look.mode === 'dark';
  const head: Font = look.serif ? (look.italic ? 'F5' : 'F4') : 'F2';
  const c = new Canvas();
  const top = H - STUB;                         // haut du talon
  const ink = col.text;
  const muted = dark ? '#B9B3AC' : '#6B6B72';
  const title = look.upper ? t.contestName.toUpperCase() : t.contestName;
  const when = [ev.date ? eventDateLabel(ev.date) : null, ev.startTime ? hm(ev.startTime) : null].filter(Boolean).join(' · ');
  const doors = ev.doorsTime ? `Ouverture des portes ${hm(ev.doorsTime)}` : null;
  const place = [ev.venue, ev.city].filter(Boolean).join(', ');
  const notes = [ev.instructions, t.accessConditions].filter(Boolean).join(' — ');

  // Fond général
  c.fill(col.background).rect(0, 0, W, H);

  // Bloc « détails » commun : type, titulaire, date d'achat, consignes. Renvoie la hauteur utilisée.
  const details = (y: number, color: string, sub: string) => {
    c.label('Type de billet', M, y, 6.5, sub);
    c.label('Titulaire', W / 2 + 6, y, 6.5, sub);
    c.text(t.ticketType.slice(0, 34), M, y - 16, fit(t.ticketType, W / 2 - M - 6, 14, 9, 'F2'), 'F2', color);
    c.text(t.buyerName.slice(0, 34), W / 2 + 6, y - 16, fit(t.buyerName, W / 2 - M - 6, 14, 9, 'F2'), 'F2', color);
    let yy = y - 36;
    if (t.purchasedAt) { c.text(`Acheté le ${frDateTime(t.purchasedAt)}`, M, yy, 7.5, 'F1', sub); yy -= 12; }
    if (t.accessStartsAt || t.accessEndsAt) {
      c.text(['Valable', t.accessStartsAt ? 'du ' + frDateTime(t.accessStartsAt) : '', t.accessEndsAt ? 'jusqu’au ' + frDateTime(t.accessEndsAt) : ''].filter(Boolean).join(' '), M, yy, 7.5, 'F1', sub);
      yy -= 12;
    }
    if (notes) for (const l of wrap(notes, W - 2 * M, 7.5, 'F1', 3)) { c.text(l, M, yy, 7.5, 'F1', sub); yy -= 10.5; }
    if (ev.practicalInfo) for (const l of wrap(ev.practicalInfo, W - 2 * M, 7.5, 'F1', 2)) { c.text(l, M, yy, 7.5, 'F1', sub); yy -= 10.5; }
  };
  const logo = (x: number, y: number, box: number) => {
    const L = imgs.logo;
    if (L) { const r = Math.min(box / L.w, box / L.h); c.image(L.name, x, y + (box - L.h * r) / 2, L.w * r, L.h * r); return L.w * r; }
    return 0;
  };
  const art = (x: number, y: number, box: number) => { const A = imgs.art; if (A) c.image(A.name, x, y, box, box); };

  if (look.layout === 'affiche') {
    // Affiche : grand aplat (ou photo assombrie), nom de l'événement en très grand.
    const bandH = 250;
    const y0 = H - bandH;
    c.fill(col.primary).rect(0, y0, W, bandH);
    if (imgs.background) { c.image(imgs.background.name, 0, y0, W, bandH); c.alpha('GS1').fill('#000000').rect(0, y0, W, bandH).alpha('GSa'); }
    const on = imgs.background ? '#FFFFFF' : col.onPrimary;
    const lw = logo(M, H - M - 34, 34);
    c.label(brand?.specimen ? 'Billet d’accès · spécimen' : 'Billet d’accès', lw ? M + lw + 10 : M, H - M - 21, 7, on, 1.6);
    art(W - M - 64, H - M - 64, 64);
    const size = fit(title, W - 2 * M, 34, 15, head);
    const lines = wrap(title, W - 2 * M, size, head, 3);
    let y = y0 + 26 + (lines.length - 1) * size * 1.02 + 52;
    for (const l of lines) { c.text(l, M, y, size, head, on); y -= size * 1.02; }
    if (when) c.text(when, M, y0 + 46, 11, 'F2', on);
    if (place || doors) c.text([place, doors].filter(Boolean).join(' · ').slice(0, 80), M, y0 + 30, 8.5, 'F1', on);
    if (look.customText) c.text(look.customText, M, y0 + 14, 8, 'F5', on);
    details(y0 - 26, ink, muted);
  } else if (look.layout === 'editorial') {
    // Éditorial : sobre, filets, logo centré, typographie de la thématique.
    const lw = imgs.logo ? 40 : 0;
    if (lw) logo((W - 40) / 2, H - M - 40, 40);
    c.stroke(col.accent, 0.8).line(M, H - M - lw - 12, W - M, H - M - lw - 12);
    c.label(brand?.specimen ? 'Billet d’accès · spécimen' : 'Billet d’accès', M, H - M - lw - 26, 7, col.primary, 1.8);
    const size = fit(title, W - 2 * M, 30, 14, head);
    const lines = wrap(title, W - 2 * M, size, head, 3);
    let y = H - M - lw - 56;
    for (const l of lines) { c.text(l, M, y, size, head, ink); y -= size * 1.08; }
    y -= 4;
    if (when) { c.text(when, M, y, 11.5, 'F2', col.primary); y -= 15; }
    if (place || doors) { c.text([place, doors].filter(Boolean).join(' · ').slice(0, 80), M, y, 8.5, 'F1', ink); y -= 13; }
    if (look.customText) { c.text(look.customText, M, y, 8.5, 'F5', muted); y -= 13; }
    art(W - M - 56, y - 6, 56);
    c.stroke(col.accent, 0.8).line(M, y - 10, W - M, y - 10).line(M, y - 13, W - M, y - 13);
    details(y - 32, ink, muted);
  } else {
    // Classique : bandeau couleur avec logo, puis informations en colonnes.
    const bandH = 92;
    c.fill(col.primary).rect(0, H - bandH, W, bandH);
    const lw = logo(M, H - bandH + 22, 48);
    const tx = lw ? M + lw + 14 : M;
    c.label(brand?.specimen ? 'Billet d’accès · spécimen' : 'Billet d’accès', tx, H - 30, 6.5, col.onPrimary, 1.6);
    const size = fit(title, W - tx - M, 21, 11, head);
    const lines = wrap(title, W - tx - M, size, head, 2);
    let y = H - 50;
    for (const l of lines) { c.text(l, tx, y, size, head, col.onPrimary); y -= size * 1.05; }
    let yy = H - bandH - 30;
    if (when) { c.text(when, M, yy, 13, 'F2', ink); yy -= 16; }
    if (place || doors) { c.text([place, doors].filter(Boolean).join(' · ').slice(0, 80), M, yy, 9, 'F1', ink); yy -= 14; }
    if (look.customText) { c.text(look.customText, M, yy, 8.5, 'F5', col.primary); yy -= 13; }
    art(W - M - 60, H - bandH - 72, 60);
    c.fill(col.accent).rect(M, yy - 6, 34, 2.5);
    details(yy - 24, ink, muted);
  }

  // ---------- Talon : toujours sur fond clair (lecture du QR, impression) ----------
  c.fill('#FFFFFF').rect(0, 0, W, top);
  c.stroke('#9A9AA2', 0.8).line(10, top, W - 10, top, '3 3');
  for (const x of [0, W]) c.fill(col.background).rect(x - 9, top - 9, 18, 18);   // encoches de détachement
  const qrSize = 156;
  drawQr(c, t.qrToken, M - 6, top - 22 - qrSize, qrSize);
  const rx = M + qrSize + 8;
  c.label('Présentez ce QR code à l’entrée', rx, top - 32, 6.5, '#55555C', 0.6);
  c.label('N° du billet', rx, top - 56, 6, '#8E8E96');
  c.text(t.ticketCode, rx, top - 72, fit(t.ticketCode, W - rx - M, 13, 8, 'F2'), 'F2', '#111114');
  c.label('Commande', rx, top - 94, 6, '#8E8E96');
  c.text(t.orderReference, rx, top - 106, fit(t.orderReference, W - rx - M, 7.5, 5, 'F1'), 'F1', '#17171B');
  if (t.ticketId) { c.label('Identifiant', rx, top - 126, 6, '#8E8E96'); c.text(t.ticketId, rx, top - 138, fit(t.ticketId, W - rx - M, 6.5, 4.5, 'F1'), 'F1', '#17171B'); }
  c.text(`Billet ${index + 1} / ${total} · un seul passage`, rx, top - 160, 7.5, 'F2', col.primary);
  c.text('Billetterie VOTALLY · valable uniquement pour une commande confirmée', M, 16, 6.5, 'F1', '#8E8E96');
  if (brand?.specimen) {
    c.fill('#FFFFFF').rect(M - 6, top - 22 - qrSize / 2 - 13, qrSize, 26);
    c.text('SPÉCIMEN — NON VALABLE', M + 2, top - 22 - qrSize / 2 - 4, 9.5, 'F2', '#C1121F');
  }
  return c.s;
}

/** Produit un PDF (une page A5 par billet) aux couleurs de l'événement, QR codes vectoriels. */
export async function createTicketPdf(tickets: TicketPdfItem[], brand: TicketPdfBrand | null = null): Promise<Buffer> {
  if (tickets.length === 0) throw new Error('Aucun billet à exporter.');
  const look = brand?.look ?? NEUTRAL;
  const imgs: Record<string, Img | undefined> = {};
  const load = async (key: 'logo' | 'background' | 'art', data: Buffer | null | undefined, box: { w: number; h: number; fit: 'cover' | 'inside' }, flatten: string) => {
    if (!data) return;
    const j = await toJpeg(data, box, flatten);
    if (j) imgs[key] = { name: 'Im' + key, ...j };
  };
  const bandColor = look.layout === 'editorial' ? look.colors.background : look.colors.primary;
  await load('logo', brand?.images?.logo, { w: 48, h: 48, fit: 'inside' }, bandColor);
  if (look.layout === 'affiche') await load('background', brand?.images?.background, { w: W, h: 250, fit: 'cover' }, '#000000');
  await load('art', brand?.images?.art, { w: 64, h: 64, fit: 'cover' }, look.colors.background);

  const objects: (string | Buffer)[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  const fonts = ['Helvetica', 'Helvetica-Bold', 'Times-Roman', 'Times-Bold', 'Times-Italic'];
  fonts.forEach((f, i) => { objects[3 + i] = `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`; });
  objects[8] = '<< /GSa << /Type /ExtGState /ca 1 >> /GSb << /Type /ExtGState /ca 0.6 >> /GS1 << /Type /ExtGState /ca 0.5 >> >>';
  let next = 9;
  const xobjects: string[] = [];
  for (const img of Object.values(imgs)) {
    if (!img) continue;
    const id = next++;
    objects[id] = Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.jpeg.length} >>\nstream\n`, 'latin1'),
      img.jpeg, Buffer.from('\nendstream', 'latin1')]);
    xobjects.push(`/${img.name} ${id} 0 R`);
  }
  const resources = `<< /Font << ${fonts.map((_, i) => `/F${i + 1} ${3 + i} 0 R`).join(' ')} >> /ExtGState 8 0 R`
    + (xobjects.length ? ` /XObject << ${xobjects.join(' ')} >>` : '') + ' >>';
  const pageIds: number[] = [];
  tickets.forEach((ticket, index) => {
    const pageId = next++;
    const contentId = next++;
    pageIds.push(pageId);
    const stream = ticketPage(ticket, index, tickets.length, brand, imgs);
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources ${resources} /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}endstream`;
  });
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => id + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`;

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let size = parts[0]!.length;
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = size;
    const body = objects[id]!;
    const chunk = Buffer.concat([Buffer.from(`${id} 0 obj\n`, 'latin1'), typeof body === 'string' ? Buffer.from(body, 'latin1') : body, Buffer.from('\nendobj\n', 'latin1')]);
    parts.push(chunk);
    size += chunk.length;
  }
  let xref = `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) xref += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
  xref += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`;
  parts.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(parts);
}
