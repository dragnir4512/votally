import qrcode from 'qrcode-generator';

/** QR code vectoriel (SVG) d'un billet. Le contenu est le jeton aléatoire de 256 bits : aucune donnée personnelle. */
export default function TicketQr({ value, size = 220, label }: { value: string; size?: number; label: string }) {
  const qr = qrcode(0, 'Q');
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 4;
  const total = count + quiet * 2;
  let path = '';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  return (
    <svg className="ticket-qr" width={size} height={size} viewBox={`0 0 ${total} ${total}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={total} height={total} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
