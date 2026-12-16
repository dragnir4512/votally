'use client';
import { useEffect } from 'react';

/**
 * Animations légères de l'accueil (16/12/2026) : apparition des blocs au défilement, compteurs qui montent,
 * mini-classement de l'illustration qui bouge comme un vrai classement en direct. Aucun rendu propre :
 * le composant anime ce que la page affiche déjà. Rien ne bouge si le visiteur a demandé moins d'animations.
 */
export default function HomeMotion() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const root = document.documentElement;
    root.classList.add('vh-motion');
    const cleanups: (() => void)[] = [() => root.classList.remove('vh-motion')];

    // 1. Apparition au défilement (tous navigateurs, y compris Safari).
    const targets = document.querySelectorAll<HTMLElement>('.vh .vh-reveal, .vh .vt-section-head, .vh .vh-head, .vh .vt-event-card, .vh .vh-cats li');
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -8% 0px' });
    targets.forEach((el, i) => {
      if (el.getBoundingClientRect().top < window.innerHeight) return;   // déjà visible au chargement : pas de clignotement
      el.style.setProperty('--vh-delay', `${(i % 3) * 90}ms`); el.classList.add('vh-pre'); io.observe(el);
    });
    cleanups.push(() => io.disconnect());

    // 2. Compteurs (événements, votes ouverts, participants) qui montent jusqu'à leur valeur.
    document.querySelectorAll<HTMLElement>('.vh-stats dd').forEach((dd) => {
      const final = dd.textContent ?? '';
      const target = Number(final.replace(/[^\d]/g, ''));
      if (!target) return;
      const start = performance.now(); const dur = 1100;
      let raf = 0;
      const tick = (t: number) => {
        const k = Math.min(1, (t - start) / dur); const eased = 1 - Math.pow(1 - k, 3);
        dd.textContent = k < 1 ? new Intl.NumberFormat('fr-FR').format(Math.round(target * eased)) : final;
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      cleanups.push(() => { cancelAnimationFrame(raf); dd.textContent = final; });
    });

    // 3. Illustration : le mini-classement évolue toutes les 2,6 s (les barres glissent, le 1er peut changer).
    const list = document.querySelector<HTMLOListElement>('.vh-float-rank ol');
    const vote = document.querySelector<HTMLElement>('.vh-float-vote');
    if (list) {
      const scores = [82, 58, 41];
      const id = window.setInterval(() => {
        const i = Math.floor(Math.random() * scores.length);
        scores[i] = Math.min(98, scores[i]! + 6 + Math.round(Math.random() * 10));
        const max = Math.max(...scores);
        if (max > 96) for (let k = 0; k < scores.length; k++) scores[k] = Math.round(scores[k]! * 0.8);
        const items = [...list.querySelectorAll('li')];
        items.forEach((li, k) => { const bar = li.querySelector('i'); if (bar) bar.style.width = `${scores[k]}%`; });
        const order = scores.map((s, k) => ({ s, k })).sort((a, b) => b.s - a.s);
        order.forEach((o, rank) => { const li = items[o.k]!; li.style.order = String(rank); const n = li.querySelector('span'); if (n) n.textContent = String(rank + 1); });
        if (vote) { vote.classList.remove('is-ping'); void vote.offsetWidth; vote.classList.add('is-ping'); }
      }, 2600);
      cleanups.push(() => window.clearInterval(id));
    }

    // 4. Illustration : légère inclinaison des écrans selon la souris (ordinateur uniquement).
    const visual = document.querySelector<HTMLElement>('.vh-visual');
    if (visual && window.matchMedia('(hover: hover) and (min-width: 900px)').matches) {
      const move = (e: PointerEvent) => {
        const r = visual.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5; const y = (e.clientY - r.top) / r.height - 0.5;
        visual.style.setProperty('--vh-rx', `${(-y * 4).toFixed(2)}deg`); visual.style.setProperty('--vh-ry', `${(x * 5).toFixed(2)}deg`);
      };
      const leave = () => { visual.style.setProperty('--vh-rx', '0deg'); visual.style.setProperty('--vh-ry', '0deg'); };
      visual.addEventListener('pointermove', move); visual.addEventListener('pointerleave', leave);
      cleanups.push(() => { visual.removeEventListener('pointermove', move); visual.removeEventListener('pointerleave', leave); });
    }
    return () => cleanups.forEach((f) => f());
  }, []);
  return null;
}
