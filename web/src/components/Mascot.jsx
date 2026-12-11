import { useMemo } from 'react';
import { mascotSvg, crestSvg } from '../mascot.js';

export function Mascot({ mood = 'normal', size = 96, bounce = false, className = '' }) {
  const html = useMemo(() => mascotSvg(mood), [mood]);
  return (
    <span
      className={`mascot ${bounce ? 'bounce' : ''} ${className}`}
      style={{ width: size, height: size * 1.05 }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function Crest({ size = 120 }) {
  const html = useMemo(() => crestSvg(), []);
  return <span className="crest" style={{ width: size, height: size * 1.08 }} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Krümel mit Sprechblase */
export function MascotSays({ mood, children, size = 84, bounce = true }) {
  return (
    <div className="mascot-says">
      <Mascot mood={mood} size={size} bounce={bounce} />
      <div className="bubble">{children}</div>
    </div>
  );
}
