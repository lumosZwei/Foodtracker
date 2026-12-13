import { useMemo } from 'react';
import { mascotSvg, iconSvg } from '../mascot.js';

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

export function Logo({ size = 32, wordmark = true }) {
  const html = useMemo(() => iconSvg(), []);
  return (
    <span className="logo">
      <span style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: html }} />
      {wordmark && <span className="logo-text">Bissen</span>}
    </span>
  );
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
