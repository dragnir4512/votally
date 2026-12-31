/**
 * Trait de comptage de VOTALLY : quatre traits à l'encre, le cinquième (rouge) barre le groupe.
 * Dans un classement, 1 trait = 5 % des voix. Le dessin est décoratif : le pourcentage est toujours écrit à côté.
 */
export default function Tally({ percent, groups = 4, height = 22, draw = false }: { percent: number; groups?: number; height?: number; draw?: boolean }) {
  const max = groups * 5;
  const on = Math.max(0, Math.min(max, Math.round((percent / 100) * 20)));
  const marks: { d: string; cls: string }[] = [];
  let x = 2;
  for (let i = 0; i < max; i++) {
    if (i % 5 < 4) { marks.push({ d: `M${x} 3V${height - 3}`, cls: i < on ? 'on' : 'off' }); x += 6; }
    else { if (i < on) marks.push({ d: `M${x - 26} ${height - 5}L${x} 5`, cls: 'bar' }); x += 8; }
  }
  return (
    <svg className={`vt-tally${draw ? ' is-draw' : ''}`} width={x} height={height} viewBox={`0 0 ${x} ${height}`} aria-hidden="true" focusable="false">
      {marks.map((m, i) => <path key={i} d={m.d} className={m.cls} pathLength={1} style={draw ? { animationDelay: `${i * 48}ms` } : undefined} />)}
    </svg>
  );
}
