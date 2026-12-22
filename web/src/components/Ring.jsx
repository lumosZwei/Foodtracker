/** Der Taler aus dem Logo: Was übrig ist, bleibt liegen, der Rest ist abgebissen. */
export default function Ring({ value, target }) {
  const eaten = target ? Math.min(1, Math.max(0, value / target)) : 0;
  const at = (turn, r) => {
    const a = turn * 2 * Math.PI;
    return [50 + r * Math.sin(a), 50 - r * Math.cos(a)];
  };
  const [x, y] = at(eaten, 60);
  // Bissspuren an der Kante, an der als Nächstes gegessen wird
  const bites = eaten > 0.04 && eaten < 0.96 ? [16, 31, 46].map((r) => at(eaten, r)) : [];
  const crumbs = eaten > 0.3 ? [[0.35, 24, 2.6], [0.6, 36, 1.8], [0.2, 38, 2.1]].map(([t, r, s]) => [...at(eaten * t, r), s]) : [];
  return (
    <svg className="disc" viewBox="0 0 100 100" aria-hidden="true">
      <mask id="disc-rest">
        <rect width="100" height="100" fill={eaten < 1 ? '#fff' : '#000'} />
        {eaten > 0 && eaten < 1 && <path d={`M50 50V-10A60 60 0 ${eaten > 0.5 ? 1 : 0} 1 ${x} ${y}Z`} fill="#000" />}
        {bites.map(([cx, cy]) => (
          <circle key={cx} cx={cx} cy={cy} r="7.5" fill="#000" />
        ))}
      </mask>
      <circle cx="50" cy="50" r="48" className="disc-plate" />
      <circle cx="50" cy="50" r="48" className="disc-rest" mask="url(#disc-rest)" />
      {crumbs.map(([cx, cy, r]) => (
        <circle key={r} cx={cx} cy={cy} r={r} className="disc-rest" />
      ))}
    </svg>
  );
}
