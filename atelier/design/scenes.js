// Office desk scenes: one small drawing per desk state, kept from the old Office's spirit (SPEC R12) and redrawn on
// D2's tokens. Every fill is a token role set in components.css (.scene .s-*); nothing here has a colour of its own.
// The figure is a neutral silhouette. Colour appears only where it means something: lilac shirt, screen and
// bubble when working, a red sign when it needs you or looks stuck. Always aria-hidden: the desk's words carry the state.
// States: working, reviewing, auditing, needs, stuck, duty, idle, off.
(() => {
  const BUSY = new Set(['working', 'reviewing', 'auditing']);
  const bubble = inner => `<g class="s-float"><rect class="s-bub" x="110" y="3" width="38" height="20" rx="10"/>${inner}</g>`;
  const BUBBLES = {
    working: bubble('<circle class="s-ink" cx="121" cy="13" r="2.2"/><circle class="s-ink" cx="129" cy="13" r="2.2"/><circle class="s-ink" cx="137" cy="13" r="2.2"/>'),
    reviewing: bubble('<circle class="s-stroke" cx="127" cy="12" r="4.4"/><path class="s-stroke" d="m130.4 15.4 4 4"/>'),
    auditing: bubble('<path class="s-stroke" d="m119 10.5 2 2 3.2-3.5M119 16.5l2 2 3.2-3.5M127.5 10.8h9M127.5 16.8h9"/>'),
    needs: '<g class="s-float"><circle class="s-red" cx="128" cy="13" r="10"/><rect class="s-on-red" x="126.6" y="7" width="2.8" height="7.6" rx="1.4"/><circle class="s-on-red" cx="128" cy="17.8" r="1.6"/></g>',
    stuck: '<g class="s-float"><rect class="s-bub" x="110" y="3" width="38" height="20" rx="10"/><text class="s-red" x="119" y="17.5" font-size="12" font-weight="700" font-family="system-ui, sans-serif">z z</text></g>',
  };
  window.scene = (state = 'idle') => {
    const busy = BUSY.has(state);
    const stuck = state === 'stuck';
    const headY = stuck ? 31 : 25;
    const person = state === 'off' ? '' : `
      <g class="${busy ? 'typing' : ''}">
        <rect class="s-body ${busy ? 'on' : ''}" x="80" y="35" width="24" height="22" rx="9"/>
        <circle class="s-head" cx="92" cy="${headY}" r="8"/>
        <rect class="s-arm ${busy ? 'on' : ''} l" x="77" y="46" width="12" height="4.5" rx="2.25"/>
        ${state === 'needs'
          ? `<rect class="s-arm" x="103" y="17" width="4.5" height="20" rx="2.25" transform="rotate(14 105 37)"/>`
          : `<rect class="s-arm ${busy ? 'on' : ''} r" x="95" y="46" width="12" height="4.5" rx="2.25"/>`}
      </g>`;
    const lines = busy
      ? '<rect class="s-line" x="35.5" y="31" width="18" height="2" rx="1"/><rect class="s-line" x="35.5" y="35" width="11" height="2" rx="1"/><rect class="s-line" x="35.5" y="39" width="22" height="2" rx="1"/>'
      : '';
    const mug = (state === 'duty' || state === 'idle')
      ? `<rect class="s-mug" x="118" y="41" width="8" height="9" rx="1.6"/><path class="s-steam" d="M126 43.5h1.4a2 2 0 0 1 0 4H126"/>${state === 'duty' ? '<path class="s-steam" d="M120.5 38c-1-1.4 1-2.2 0-3.8M123.5 38c-1-1.4 1-2.2 0-3.8"/>' : ''}`
      : '';
    return `<svg class="scene" viewBox="0 0 160 76" aria-hidden="true" focusable="false">
      <rect class="s-floor" x="8" y="70" width="144" height="1.5" rx=".75"/>
      <path class="s-plant" d="M144 70v-7h-7v7zM140.5 63c-4-2-5-7-3-10 3 1 4 6 3 10zM140.5 63c3-3 7-3 9-1-2 3-6 3-9 1z"/>
      <rect class="s-chair" x="78" y="29" width="28" height="34" rx="7"/>
      ${person}
      <rect class="s-mon" x="30" y="24" width="36" height="22" rx="2.5"/>
      <rect class="s-scr ${busy ? 'on' : ''}" x="32.5" y="26.5" width="31" height="17" rx="1"/>
      ${lines}
      <rect class="s-mon" x="45" y="46" width="6" height="4"/>
      <rect class="s-desk" x="18" y="50" width="124" height="5" rx="2"/>
      <rect class="s-desk" x="24" y="55" width="3" height="15"/><rect class="s-desk" x="133" y="55" width="3" height="15"/>
      ${mug}
      ${BUBBLES[state] || ''}
    </svg>`;
  };
})();
