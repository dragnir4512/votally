'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../lib/client';

type CheckIn = { status: string; ticketCode?: string; ticketType?: string; buyerName?: string; accessConditions?: string | null };
type Result = { ok: boolean; title: string; detail?: string };

/**
 * Contrôle des entrées (4.4) : scan par la caméra du téléphone (jsQR), lecteur QR USB (agit comme un clavier)
 * ou jeton collé. Chaque validation passe par l'API : un billet déjà validé est refusé par la base.
 */
export default function TicketScanner({ contestId, onCheckedIn }: { contestId: string; onCheckedIn?: () => void }) {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [camera, setCamera] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastRef = useRef<{ value: string; at: number }>({ value: '', at: 0 });
  const busyRef = useRef(false);

  const validate = useCallback(async (value: string) => {
    const qrToken = value.trim();
    if (qrToken.length < 32 || busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const r = await api<{ checkIn: CheckIn }>(`/contests/${contestId}/tickets/check-in`, { body: { qrToken } });
      const c = r.checkIn;
      setResult({ ok: true, title: `Entrée validée — ${c.ticketCode ?? 'billet'}`, detail: [c.ticketType, c.buyerName, c.accessConditions].filter(Boolean).join(' · ') });
      setToken('');
      onCheckedIn?.();
    } catch (e) {
      setResult({ ok: false, title: e instanceof ApiError ? e.message : 'Validation impossible.' });
    } finally { busyRef.current = false; setBusy(false); }
  }, [contestId, onCheckedIn]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamera(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  useEffect(() => {
    if (!camera) return;
    let frame = 0;
    let active = true;
    let decode: ((data: Uint8ClampedArray, w: number, h: number) => { data: string } | null) | null = null;
    import('jsqr').then((m) => { decode = m.default as typeof decode; });
    const tick = () => {
      if (!active) return;
      const video = videoRef.current;
      if (decode && video && video.readyState >= 2 && video.videoWidth) {
        const canvas = canvasRef.current ?? (canvasRef.current = document.createElement('canvas'));
        const w = Math.min(640, video.videoWidth);
        const h = Math.round((video.videoHeight / video.videoWidth) * w);
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          const found = decode(ctx.getImageData(0, 0, w, h).data, w, h);
          const now = Date.now();
          // Le même QR reste devant la caméra : on ne le renvoie pas plus d'une fois toutes les 4 secondes.
          if (found?.data && (found.data !== lastRef.current.value || now - lastRef.current.at > 4000)) {
            lastRef.current = { value: found.data, at: now };
            validate(found.data);
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { active = false; cancelAnimationFrame(frame); };
  }, [camera, validate]);

  const startCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) { setCameraError('Caméra indisponible sur cet appareil ou ce navigateur (HTTPS requis).'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      streamRef.current = stream;
      setCamera(true);
      requestAnimationFrame(() => {
        if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play().catch(() => undefined); }
      });
    } catch {
      setCameraError('Accès à la caméra refusé. Autorise la caméra dans le navigateur, ou utilise le champ ci-dessous.');
    }
  };

  return (
    <div className="ticket-scanner">
      <div className="ticket-filters">
        {camera
          ? <button type="button" className="btn btn-ghost sm" onClick={stopCamera}>Arrêter la caméra</button>
          : <button type="button" className="btn btn-primary sm" onClick={startCamera}>Scanner avec la caméra</button>}
      </div>
      {camera && <video ref={videoRef} playsInline muted aria-label="Aperçu de la caméra pour scanner les QR codes" />}
      {cameraError && <p className="error small" role="alert">{cameraError}</p>}
      <div className="ticket-checkin-row" style={{ marginTop: 12 }}>
        <input value={token} onChange={(e) => setToken(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') validate(token); }}
          placeholder="Lecteur QR USB ou jeton collé" autoComplete="off" aria-label="Jeton QR du billet" />
        <button type="button" className="btn btn-primary" disabled={busy || token.trim().length < 32} onClick={() => validate(token)}>{busy ? 'Vérification…' : 'Valider l’entrée'}</button>
      </div>
      {result && (
        <div className={`ticket-scan-result ${result.ok ? 'ok' : 'ko'}`} role="status">
          {result.ok ? '✓ ' : '✕ '}{result.title}{result.detail && <div style={{ fontWeight: 500, marginTop: 4 }}>{result.detail}</div>}
        </div>
      )}
    </div>
  );
}
