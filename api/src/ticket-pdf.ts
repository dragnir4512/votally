import { createRequire } from 'node:module';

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

const frDate = (v: Date | string) => new Date(v).toLocaleString('fr-FR', {
  timeZone: 'Africa/Douala', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

/** Coupe un texte en lignes d'environ `width` caractères (police Helvetica, mise en page simple). */
function wrap(value: string, width: number, maxLines: number): string[] {
  const words = value.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > width) { lines.push(line); line = word; } else line = (line + ' ' + word).trim();
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = lines[maxLines - 1]!.slice(0, width - 3) + '...';
  return lines;
}

function pdfText(value: string): string {
  return value.replace(/[\u2018\u2019]/g, "'").replace(/[\u00a0\u202f]/g, ' ').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function textAt(value: string, x: number, y: number, size: number, bold = false): string {
  return 'BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + x + ' ' + y
    + ' Td (' + pdfText(value) + ') Tj ET\n';
}

function ticketPage(ticket: TicketPdfItem, index: number, total: number): string {
  const qr = qrcode(0, 'Q');
  qr.addData(ticket.qrToken);
  qr.make();
  const count = qr.getModuleCount();
  const qrSize = 224;
  const quiet = 4;
  const cell = qrSize / (count + quiet * 2);
  const originX = 52;
  const originY = 350;
  let stream = '';
  stream += '0.96 0.97 0.98 rg 0 0 595 842 re f\n';
  stream += '1 1 1 rg 34 300 527 500 re f\n';
  stream += '0.08 0.10 0.14 rg\n';
  stream += textAt('VOTALLY  |  BILLET OFFICIEL', 54, 760, 11, true);
  stream += textAt(ticket.contestName, 54, 710, 23, true);
  stream += textAt('TYPE DE BILLET', 54, 660, 8, true);
  stream += textAt(ticket.ticketType, 54, 638, 15, true);
  stream += textAt('TITULAIRE', 54, 594, 8, true);
  stream += textAt(ticket.buyerName, 54, 572, 13, true);
  stream += textAt('REFERENCE COMMANDE', 54, 530, 8, true);
  stream += textAt(ticket.orderReference, 54, 510, 10);
  stream += textAt('NUMERO DU BILLET', 54, 480, 8, true);
  stream += textAt(ticket.ticketCode, 54, 458, 15, true);
  stream += '1 1 1 rg ' + originX + ' ' + originY + ' ' + qrSize + ' ' + qrSize + ' re f\n';
  stream += '0 0 0 rg\n';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (!qr.isDark(row, col)) continue;
      const x = originX + (col + quiet) * cell;
      const y = originY + qrSize - (row + quiet + 1) * cell;
      stream += x.toFixed(3) + ' ' + y.toFixed(3) + ' ' + (cell + 0.04).toFixed(3)
        + ' ' + (cell + 0.04).toFixed(3) + ' re f\n';
    }
  }
  stream += '0.08 0.10 0.14 rg\n';
  stream += textAt('PRESENTEZ CE QR CODE A L’ENTREE', 310, 525, 10, true);
  stream += textAt('Un seul passage autorise par billet.', 310, 502, 9);
  stream += textAt('Ce billet est valide uniquement apres', 310, 482, 9);
  stream += textAt('confirmation effective du paiement.', 310, 466, 9);
  stream += textAt('Conservez ce document et ne partagez pas', 310, 420, 8);
  stream += textAt('son QR code avant votre arrivee.', 310, 404, 8);
  stream += '0.82 0.84 0.88 RG 52 330 m 543 330 l S\n';
  stream += textAt('VOTALLY  •  Billetterie securisee', 54, 320, 8);
  stream += textAt('Billet ' + (index + 1) + ' / ' + total, 470, 320, 8);
  stream += textAt('Le QR code est personnel et ne peut etre utilise qu’une seule fois.', 54, 270, 8);
  // Informations d'accès (4.4) : identifiant, date d'achat, lieu, validité et conditions.
  stream += '1 1 1 rg 34 60 527 190 re f\n0.08 0.10 0.14 rg\n';
  let y = 228;
  const info = (label: string, value: string) => {
    stream += textAt(label, 54, y, 7, true);
    stream += textAt(value, 190, y, 9);
    y -= 17;
  };
  if (ticket.ticketId) info('IDENTIFIANT UNIQUE', ticket.ticketId);
  if (ticket.purchasedAt) info('DATE D’ACHAT', frDate(ticket.purchasedAt));
  if (ticket.location) info('LIEU', ticket.location.slice(0, 70));
  if (ticket.accessStartsAt || ticket.accessEndsAt) {
    info('VALIDITE', [ticket.accessStartsAt ? 'du ' + frDate(ticket.accessStartsAt) : '', ticket.accessEndsAt ? 'jusqu’au ' + frDate(ticket.accessEndsAt) : ''].filter(Boolean).join(' '));
  }
  if (ticket.accessConditions) {
    stream += textAt('CONDITIONS D’ACCES', 54, y, 7, true);
    for (const line of wrap(ticket.accessConditions, 72, 5)) { stream += textAt(line, 190, y, 9); y -= 13; }
  }
  return stream;
}

/** Produit un PDF A4 multi-pages avec QR codes vectoriels (aucune image tierce). */
export function createTicketPdf(tickets: TicketPdfItem[]): Buffer {
  if (tickets.length === 0) throw new Error('Aucun billet à exporter.');
  const objects: string[] = [];
  const pageIds: number[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

  tickets.forEach((ticket, index) => {
    const pageId = 5 + index * 2;
    const contentId = pageId + 1;
    pageIds.push(pageId);
    const stream = ticketPage(ticket, index, tickets.length);
    const length = Buffer.byteLength(stream, 'ascii');
    objects[pageId] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] '
      + '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '
      + contentId + ' 0 R >>';
    objects[contentId] = '<< /Length ' + length + ' >>\nstream\n' + stream + 'endstream';
  });

  objects[2] = '<< /Type /Pages /Kids [' + pageIds.map((id) => id + ' 0 R').join(' ')
    + '] /Count ' + pageIds.length + ' >>';

  let pdf = '%PDF-1.4\n% VOTALLY tickets\n';
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(pdf, 'ascii');
    pdf += id + ' 0 obj\n' + objects[id] + '\nendobj\n';
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += 'xref\n0 ' + objects.length + '\n0000000000 65535 f \n';
  for (let id = 1; id < objects.length; id += 1) {
    pdf += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += 'trailer\n<< /Size ' + objects.length + ' /Root 1 0 R >>\n';
  pdf += 'startxref\n' + xrefOffset + '\n%%EOF\n';
  return Buffer.from(pdf, 'ascii');
}
