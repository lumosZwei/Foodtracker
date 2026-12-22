import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';

export default function Sheet({ title, heading, onClose, children }) {
  const ref = useRef(null);
  const [opener] = useState(() => document.activeElement);

  // Seite dahinter sperren, Fokus ins Fenster und beim Schließen zurück
  useEffect(() => {
    const root = document.getElementById('root');
    root.inert = true;
    if (!ref.current.contains(document.activeElement)) ref.current.focus();
    return () => {
      root.inert = false;
      opener?.focus?.({ preventScroll: true });
    };
  }, [opener]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          {heading ?? <h2>{title}</h2>}
          <button className="icon" onClick={onClose} aria-label="Schließen">
            <Icon name="close" />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body
  );
}
