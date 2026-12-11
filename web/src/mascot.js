// Krümel, der Hamster: Maskottchen von Bissen.
// Reines SVG als String, damit es sowohl in der App als auch im Icon-Generator funktioniert.

const C = {
  fur: '#f4a259',
  furDark: '#e2873f',
  belly: '#fff4e2',
  ear: '#ffb3a7',
  eye: '#3b2a22',
  cheek: '#ff9e8f',
  nose: '#e0603c',
};

function eyes(mood) {
  if (mood === 'happy' || mood === 'proud') {
    return `<path d="M70 106q8-10 16 0M114 106q8-10 16 0" stroke="${C.eye}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
  }
  if (mood === 'sleepy') {
    return `<path d="M70 106q8 6 16 0M114 106q8 6 16 0" stroke="${C.eye}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
  }
  const r = mood === 'wow' ? 11 : 9.5;
  return `
    <circle cx="78" cy="104" r="${r}" fill="${C.eye}"/><circle cx="122" cy="104" r="${r}" fill="${C.eye}"/>
    <circle cx="74.5" cy="100" r="3.6" fill="#fff"/><circle cx="118.5" cy="100" r="3.6" fill="#fff"/>
    <circle cx="81" cy="108" r="1.6" fill="#fff"/><circle cx="125" cy="108" r="1.6" fill="#fff"/>`;
}

function mouth(mood) {
  if (mood === 'wow') return `<ellipse cx="100" cy="131" rx="6" ry="7.5" fill="${C.eye}"/><ellipse cx="100" cy="134" rx="3.5" ry="3" fill="#ff8a7a"/>`;
  if (mood === 'sleepy') return `<path d="M94 128q6 4 12 0" stroke="${C.eye}" stroke-width="3.5" stroke-linecap="round" fill="none"/>`;
  return `
    <path d="M89 124q5.5 7 11 0q5.5 7 11 0" stroke="${C.eye}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <rect x="95.5" y="126" width="9" height="8" rx="2" fill="#fff" stroke="${C.eye}" stroke-width="1.8"/>
    <line x1="100" y1="126" x2="100" y2="134" stroke="${C.eye}" stroke-width="1.4"/>`;
}

function extras(mood) {
  if (mood === 'proud') {
    const star = (x, y, s) =>
      `<path transform="translate(${x} ${y}) scale(${s})" d="M0-10L2.9-3.1 10-2.4 4.6 2.3 6.2 9.5 0 5.6-6.2 9.5-4.6 2.3-10-2.4-2.9-3.1Z" fill="#ffc93c"/>`;
    return star(28, 40, 1.3) + star(172, 34, 1.1) + star(178, 92, 0.8);
  }
  if (mood === 'sleepy') {
    return `<text x="172" y="46" font-family="system-ui,sans-serif" font-weight="800" font-size="22" fill="#9b8bd6">z</text>
            <text x="186" y="26" font-family="system-ui,sans-serif" font-weight="800" font-size="15" fill="#9b8bd6">z</text>`;
  }
  return '';
}

/** Kopf von Krümel (für Icon und Wappen), Ursprung oben links, 200x200 */
export function hamsterHead(mood = 'happy') {
  return `
    <circle cx="56" cy="58" r="24" fill="${C.furDark}"/><circle cx="144" cy="58" r="24" fill="${C.furDark}"/>
    <circle cx="57" cy="60" r="13" fill="${C.ear}"/><circle cx="143" cy="60" r="13" fill="${C.ear}"/>
    <ellipse cx="100" cy="112" rx="76" ry="68" fill="${C.fur}"/>
    <path d="M100 46c-8 0-12 6-12 12 4-3 8-4 12-4s8 1 12 4c0-6-4-12-12-12z" fill="${C.furDark}"/>
    <ellipse cx="100" cy="128" rx="56" ry="48" fill="${C.belly}"/>
    <ellipse cx="60" cy="126" rx="15" ry="10" fill="${C.cheek}" opacity=".75"/>
    <ellipse cx="140" cy="126" rx="15" ry="10" fill="${C.cheek}" opacity=".75"/>
    ${eyes(mood)}
    <ellipse cx="100" cy="118" rx="6.5" ry="4.5" fill="${C.nose}"/>
    ${mouth(mood)}`;
}

/** Ganzer Krümel mit Pfötchen, hält einen Apfelschnitz */
export function mascotSvg(mood = 'happy') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 210" role="img" aria-label="Krümel der Hamster">
    ${extras(mood)}
    <g transform="translate(0 4)">${hamsterHead(mood)}</g>
    <ellipse cx="68" cy="196" rx="18" ry="9" fill="${C.furDark}"/>
    <ellipse cx="132" cy="196" rx="18" ry="9" fill="${C.furDark}"/>
    <path d="M86 156q14-12 28 0l-4 14h-20z" fill="#7cc36b"/>
    <path d="M88 160q12 10 24 0" stroke="#fff4e2" stroke-width="3" fill="none"/>
    <ellipse cx="82" cy="164" rx="11" ry="9" fill="${C.furDark}"/>
    <ellipse cx="118" cy="164" rx="11" ry="9" fill="${C.furDark}"/>
  </svg>`;
}

/** Das Wappen: Schild mit Krümel, gekreuzte Gabel und Löffel, Banner */
export function crestSvg({ banner = 'BISSEN' } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 260" role="img" aria-label="Bissen-Wappen">
    <g stroke="#c9a46a" stroke-width="9" stroke-linecap="round">
      <line x1="36" y1="34" x2="204" y2="214"/><line x1="204" y1="34" x2="36" y2="214"/>
    </g>
    <g fill="#c9a46a">
      <path d="M22 16h6v22h4V16h6v22h4V16h6v26c0 8-6 12-13 12s-13-4-13-12z" transform="rotate(-43 36 34)"/>
      <ellipse cx="204" cy="30" rx="13" ry="18" transform="rotate(43 204 30)"/>
    </g>
    <path d="M120 22l78 22v66c0 56-36 92-78 112-42-20-78-56-78-112V44z" fill="#fff4e2"/>
    <path d="M120 34l66 19v57c0 48-30 79-66 97-36-18-66-49-66-97V53z" fill="#d9532b"/>
    <path d="M120 34l66 19v57c0 48-30 79-66 97z" fill="#c94a24" opacity=".55"/>
    <g transform="translate(45 40) scale(.72)">${hamsterHead('happy')}</g>
    <path d="M18 196h34l-8 14 8 14H18l10-14z" fill="#b8411e"/>
    <path d="M222 196h-34l8 14-8 14h34l-10-14z" fill="#b8411e"/>
    <path d="M40 186h160q6 0 6 6v26q0 6-6 6H40q-6 0-6-6v-26q0-6 6-6z" fill="#ffc93c"/>
    <text x="120" y="213" text-anchor="middle" font-family="'Nunito','Arial Rounded MT Bold',system-ui,sans-serif" font-weight="900" font-size="24" letter-spacing="4" fill="#7a3a14">${banner}</text>
  </svg>`;
}

/** App-Icon: Krümel-Kopf auf orangem Grund */
export function iconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
    <rect width="512" height="512" rx="112" fill="#d9532b"/>
    <g transform="translate(17 22) scale(2.3)">${hamsterHead('happy')}</g>
  </svg>`;
}
