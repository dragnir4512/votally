'use client';
import { useState } from 'react';
import qrcode from 'qrcode-generator';
import { initials, mediaUrl } from '../lib/format';

/**
 * Affiche de campagne d'un candidat (16/12/2026) : photo, numéro, nom, catégorie, lien court et QR code
 * dans une image verticale 1080 × 1920, au format des statuts WhatsApp. Générée dans le navigateur (aucun envoi).
 */
export interface PosterInput {
  eventName: string; candidateName: string; number: number; category?: string | null;
  imageKey?: string | null; bannerKey?: string | null; url: string; color: string; cta?: string;
}

const W = 1080; const H = 1920;

async function loadImage(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return null;
  try {
    // Lecture en blob : l'image reste utilisable dans le canvas même si elle vient du stockage public.
    const res = await fetch(src, { mode: 'cors' });
    if (!res.ok) return null;
    const url = URL.createObjectURL(await res.blob());
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  } catch { return null; }
}

function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const r = Math.max(w / img.width, h / img.height);
  const sw = w / r; const sh = h / r;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, weight = 900, family = 'Inter, Arial, sans-serif') {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${family}`; s -= 2; } while (ctx.measureText(text).width > max && s > 24);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Dessine l'affiche et renvoie le PNG. */
export async function renderPoster(p: PosterInput): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  p = { ...p, color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#D71920' };
  const [photo, banner] = await Promise.all([loadImage(mediaUrl(p.imageKey ?? null)), loadImage(mediaUrl(p.bannerKey ?? null))]);

  // Fond : affiche de l'événement assombrie, sinon dégradé de la couleur principale.
  ctx.fillStyle = '#111'; ctx.fillRect(0, 0, W, H);
  if (banner) { ctx.globalAlpha = 0.35; cover(ctx, banner, 0, 0, W, H); ctx.globalAlpha = 1; }
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, `${p.color}EE`); g.addColorStop(0.55, `${p.color}99`); g.addColorStop(1, '#0d0d10F2');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // En-tête : nom de l'événement.
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  fitText(ctx, p.eventName.toUpperCase(), W - 160, 56, 900);
  ctx.fillText(p.eventName.toUpperCase(), W / 2, 170);

  // Photo encadrée.
  const px = 150; const py = 260; const pw = W - 300; const ph = 900;
  ctx.save(); roundRect(ctx, px, py, pw, ph, 36); ctx.clip();
  if (photo) cover(ctx, photo, px, py, pw, ph);
  else { ctx.fillStyle = '#ffffff22'; ctx.fillRect(px, py, pw, ph); ctx.fillStyle = '#fff'; ctx.font = '900 260px Inter, Arial, sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText(initials(p.candidateName), W / 2, py + ph / 2); ctx.textBaseline = 'alphabetic'; }
  ctx.restore();
  ctx.lineWidth = 6; ctx.strokeStyle = '#ffffffcc'; roundRect(ctx, px, py, pw, ph, 36); ctx.stroke();

  // Numéro en pastille.
  ctx.fillStyle = '#fff'; roundRect(ctx, px + 28, py + 28, 220, 96, 48); ctx.fill();
  ctx.fillStyle = p.color; ctx.font = '900 54px Inter, Arial, sans-serif'; ctx.fillText(`N° ${String(p.number).padStart(2, '0')}`, px + 138, py + 96);

  // Nom et catégorie.
  ctx.fillStyle = '#ffffffcc'; ctx.font = '800 32px Inter, Arial, sans-serif';
  ctx.fillText('VOTEZ POUR', W / 2, py + ph + 70);
  ctx.fillStyle = '#fff';
  fitText(ctx, p.candidateName, W - 120, 92, 900);
  ctx.fillText(p.candidateName, W / 2, py + ph + 160);
  if (p.category) { ctx.font = '700 40px Inter, Arial, sans-serif'; ctx.fillStyle = '#ffffffcc'; ctx.fillText(p.category, W / 2, py + ph + 218); }

  // QR code + lien.
  const qr = qrcode(0, 'M'); qr.addData(p.url); qr.make();
  const n = qr.getModuleCount(); const box = 300; const cell = Math.floor(box / (n + 4)); const size = cell * (n + 4);
  const qx = 110; const qy = H - size - 190;
  ctx.fillStyle = '#fff'; roundRect(ctx, qx - 14, qy - 14, size + 28, size + 28, 22); ctx.fill();
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) ctx.fillRect(qx + (c + 2) * cell, qy + (r + 2) * cell, cell, cell);
  ctx.textAlign = 'left'; ctx.fillStyle = '#fff';
  const tx = qx + size + 60;
  ctx.font = '900 54px Inter, Arial, sans-serif'; ctx.fillText(p.cta ?? 'Scanne et vote', tx, qy + 110);
  ctx.font = '700 32px Inter, Arial, sans-serif'; ctx.fillStyle = '#ffffffb3'; ctx.fillText('Mobile Money · Carte', tx, qy + 170);
  // Lien complet sur sa propre ligne, pour qu'il reste lisible même long.
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffffffd9';
  const short = p.url.replace(/^https?:\/\//, '');
  fitText(ctx, short, W - 120, 34, 600); ctx.fillText(short, W / 2, qy + size + 80);
  ctx.font = '800 26px Inter, Arial, sans-serif'; ctx.fillStyle = '#ffffff88';
  ctx.fillText('VOTALLY', W / 2, H - 36);

  return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Affiche impossible à générer'))), 'image/png'));
}

/** Bouton « Affiche » : génère l'image, la partage (téléphone) ou la télécharge (ordinateur). */
export default function PosterButton({ input, className = 'btn btn-outline sm', label = 'Affiche + QR code' }: { input: PosterInput; className?: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const make = async () => {
    setBusy(true); setError(null);
    try {
      const blob = await renderPoster(input);
      const file = new File([blob], `affiche-${input.number}-${input.candidateName.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase()}.png`, { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare?.({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        await nav.share({ files: [file], title: input.candidateName, text: `${input.cta ?? 'Votez pour moi'} : ${input.url}` }).catch(() => undefined);
      } else {
        const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Affiche impossible à générer'); }
    finally { setBusy(false); }
  };
  return <>
    <button type="button" className={className} onClick={make} disabled={busy}>{busy ? 'Création…' : label}</button>
    {error && <small className="error" role="alert">{error}</small>}
  </>;
}
