import { Fragment } from 'react';
// Miniature d'une thématique : sa composition (hero, cartes, podium) dessinée avec ses propres couleurs.
// Partagée par l'éditeur (choix de la thématique) et la page d'accueil de VOTALLY. Aucun état : rendu serveur possible.
import type { Thematique } from '../../lib/site/thematiques';

export function ThematiqueThumb({ th, colors }: { th: Thematique; colors?: { primary: string; accent: string; background: string; surface: string; text: string } }) {
  const tone = th.mode === 'dark' ? th.dark : th.light;
  const c = colors ?? { ...th.colors, ...tone };
  const p = c.primary, a = c.accent, bg = c.background, sf = c.surface, tx = c.text;
  const line = (x: number, y: number, w: number, h = 3, fill = tx, o = 1) => <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} opacity={o} />;
  const hero = (() => {
    switch (th.hero) {
      case 'arch': return <>{line(50, 20, 60, 5, p)}{line(58, 29, 44, 2.5, tx, .5)}<path d="M66 82V58a14 14 0 0 1 28 0v24z" fill={sf} stroke={p} strokeWidth="1.2" /></>;
      case 'cover': return <><rect x="0" y="12" width="160" height="62" fill={tx} opacity=".82" />{line(45, 34, 70, 6, '#fff')}{line(58, 45, 44, 2.5, '#fff', .6)}<rect x="66" y="53" width="28" height="7" rx="3.5" fill={p} /></>;
      case 'masthead': return <>{line(10, 18, 140, 1, tx, .5)}<rect x="10" y="23" width="140" height="14" fill={tx} opacity=".9" />{line(10, 40, 140, 1, tx, .5)}<rect x="10" y="45" width="80" height="34" fill={sf} stroke={tx} strokeOpacity=".15" />{line(96, 48, 54, 2.5, tx, .5)}{line(96, 54, 46, 2.5, tx, .5)}<rect x="96" y="62" width="30" height="7" fill={p} /></>;
      case 'poster': return <><path d="M95 12h65v62H78z" fill={p} />{line(10, 24, 74, 9, tx)}{line(10, 36, 56, 9, p)}{line(10, 50, 40, 2.5, tx, .5)}<rect x="108" y="26" width="34" height="34" fill={sf} stroke={bg} strokeWidth="2" /></>;
      case 'mosaic': return <>{line(10, 22, 62, 7, tx)}{line(10, 33, 48, 7, tx)}<rect x="10" y="46" width="30" height="7" rx="3.5" fill={p} />{[0, 1, 2].map((i) => <rect key={i} x={92 + i * 21} y={i % 2 ? 26 : 18} width="18" height="26" rx="3" fill={i === 1 ? a : sf} stroke={tx} strokeOpacity=".15" />)}<rect x="0" y="64" width="160" height="8" fill={p} opacity=".9" /></>;
      case 'stage': return <><rect x="0" y="12" width="160" height="62" fill={tx} opacity=".9" />{line(10, 26, 84, 9, '#fff')}{line(10, 39, 60, 9, '#fff')}{[0, 1, 2, 3].map((i) => <Fragment key={i}>{line(110, 26 + i * 9, 40, 1.5, p)}</Fragment>)}</>;
      case 'seal': return <><circle cx="80" cy="28" r="9" fill={sf} stroke={p} strokeWidth="1.5" />{line(48, 42, 64, 5, p)}{line(58, 51, 44, 2.5, tx, .5)}<rect x="68" y="58" width="24" height="7" rx="2" fill={p} />{line(20, 72, 120, 1, p, .5)}</>;
      case 'offset': return <>{line(10, 26, 60, 7, tx)}{line(10, 37, 46, 7, tx)}{line(10, 50, 52, 2.5, tx, .5)}<rect x="10" y="57" width="26" height="8" rx="1" fill={p} /><rect x="92" y="14" width="68" height="62" fill={sf} stroke={tx} strokeOpacity=".12" /></>;
      case 'cinema': return <><rect x="0" y="0" width="160" height="76" fill={sf} />{line(10, 38, 96, 10, tx)}{line(10, 52, 64, 3, tx, .6)}<rect x="10" y="60" width="30" height="9" rx="2" fill={p} /></>;
      case 'grid': return <>{line(10, 20, 66, 6, tx)}{line(10, 30, 50, 6, tx)}<rect x="10" y="42" width="26" height="8" rx="2" fill={p} /><rect x="92" y="16" width="58" height="38" rx="2" fill={tx} opacity=".14" />{[0, 1, 2, 3].map((i) => <rect key={i} x={10 + i * 35.5} y="60" width="33" height="14" rx="2" fill={sf} stroke={tx} strokeOpacity=".18" />)}</>;
      case 'split': default: return <>{line(10, 24, 70, 6, tx)}{line(10, 34, 52, 6, tx)}{line(10, 46, 60, 2.5, tx, .5)}<rect x="10" y="54" width="26" height="8" rx={th.button === 'pill' ? 4 : 1} fill={p} /><rect x="100" y="18" width="48" height="56" rx="4" fill={sf} stroke={tx} strokeOpacity=".15" /></>;
    }
  })();
  const cards = [0, 1, 2, 3].map((i) => {
    const x = 10 + i * 36;
    switch (th.card) {
      case 'arch': return <path key={i} d={`M${x} 104V90a15 15 0 0 1 30 0v14z`} fill={sf} stroke={p} strokeWidth=".8" />;
      case 'row': return i < 2 ? <g key={i}><rect x={10 + i * 72} y="84" width="68" height="18" rx="3" fill={sf} stroke={tx} strokeOpacity=".15" /><rect x={13 + i * 72} y="87" width="12" height="12" rx="2" fill={a} opacity=".6" />{line(29 + i * 72, 90, 30, 2.5, tx, .6)}</g> : null;
      case 'jersey': return <g key={i}><rect x={x} y="82" width="30" height="22" fill={sf} /><text x={x + 26} y="100" textAnchor="end" fontSize="13" fontWeight="900" fill={p} fontFamily="sans-serif">{i + 1}</text></g>;
      case 'poster': return <g key={i}><rect x={x} y="80" width="30" height="24" rx="3" fill={tx} opacity=".85" />{line(x + 3, 97, 18, 2.5, '#fff')}</g>;
      case 'frame': return <g key={i}><rect x={x} y="80" width="30" height="24" fill={sf} stroke={tx} strokeOpacity=".25" /><rect x={x + 3} y="83" width="24" height="15" fill={a} opacity=".35" /></g>;
      default: return <g key={i}><rect x={x} y="80" width="30" height="24" rx="4" fill={a} opacity=".35" /><rect x={x + 3} y="83" width="9" height="5" rx="2.5" fill={p} /></g>;
    }
  });
  return (
    <svg className="se-th-thumb" viewBox="0 0 160 110" role="img" aria-label={`Miniature du thème ${th.name}`}>
      <rect width="160" height="110" fill={bg} />
      {th.nav === 'overlay' ? <>{line(8, 6, 8, 1.2)}{line(8, 8.5, 8, 1.2)}<circle cx="80" cy="7" r="3" fill={p} /></> : <><circle cx="12" cy="7" r="3" fill={p} />{th.nav === 'bar' && [0, 1, 2].map((i) => <Fragment key={i}>{line(60 + i * 16, 6, 12, 1.5, tx, .5)}</Fragment>)}<rect x="132" y="4" width="20" height="6" rx="3" fill={p} /></>}
      {hero}
      {th.deco === 'pattern' && <rect x="0" y="75" width="160" height="3" fill={p} />}
      {cards}
    </svg>
  );
}
