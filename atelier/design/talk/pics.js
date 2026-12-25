/* Made-up pictures for the talk demo: a pottery shop called Saltmarsh. Drawn here so the page needs no files and
   nothing of the owner's is in it. window.PICS: { id: dataURI }. */
(() => {
  const SHAPES = {
    bottle: 'M-14 0C-42-20-46-80-30-112C-20-132-9-142-9-172L-13-188H13L9-172C9-142 20-132 30-112C46-80 42-20 14 0z',
    bowl: 'M-24 0C-58-8-78-36-80-62H80C78-36 58-8 24 0z',
    jar: 'M-34 0C-58-12-58-92-34-108H34C58-92 58-12 34 0z',
    moon: 'M-22 0C-76-14-82-112-20-128L-22-140H22L20-128C82-112 76-14 22 0z',
    cup: 'M-26 0C-34-4-38-40-38-70H38C38-40 34-4 26 0z',
    dish: 'M-20 0C-70-4-104-14-108-24H108C104-14 70-4 20 0z',
  };
  const GLAZE = { sand: ['#e8d9c2', '#b89b78'], sea: ['#8fb0ab', '#3c5c5b'], ink: ['#56616e', '#1d242c'], chalk: ['#f6f1e8', '#c9c0b1'], rust: ['#c98a66', '#7a442c'], moss: ['#a2a77f', '#565c3b'] };
  let uid = 0;
  const pot = (shape, glaze, x, y, s = 1) => {
    const id = `g${++uid}`, [a, b] = GLAZE[glaze], d = SHAPES[shape];
    const dots = Array.from({ length: 26 }, (_, i) => `<circle cx="${((i * 37) % 170) - 85}" cy="${-((i * 53) % 185)}" r="${1 + (i % 3) * .5}"/>`).join('');
    return `<g transform="translate(${x} ${y}) scale(${s})"><linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="${b}"/><stop offset=".28" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
      <clipPath id="c${id}"><path d="${d}"/></clipPath><ellipse cx="6" cy="1" rx="66" ry="7" fill="#000" opacity=".22"/><path d="${d}" fill="url(#${id})"/>
      <g clip-path="url(#c${id})"><g fill="#2a2019" opacity=".22">${dots}</g><path d="M-120-34C-60-26 40-46 120-32V20H-120z" fill="${b}" opacity=".5"/></g>
      ${shape === 'cup' ? `<path d="M36-58c28-4 30 40-6 40" fill="none" stroke="${b}" stroke-width="9" stroke-linecap="round"/>` : ''}</g>`;
  };
  const SERIF = 'font-family="Georgia, serif"', SANS = 'font-family="Segoe UI, Helvetica, Arial, sans-serif"';
  const nav = (c) => `<g fill="${c}" ${SANS} font-size="15"><text x="48" y="50" ${SERIF} font-size="22">Saltmarsh</text><text x="640" y="49">Pots</text><text x="710" y="49">Workshops</text><text x="822" y="49">Basket (2)</text></g>`;
  const svg = (w, h, body) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`);
  const shelf = (bg, glow, plank, text, lamp) => svg(960, 600, `<radialGradient id="w" cx=".62" cy=".32" r=".8"><stop offset="0" stop-color="${glow}"/><stop offset="1" stop-color="${bg}"/></radialGradient><rect width="960" height="600" fill="url(#w)"/>${nav(text)}
    <text x="48" y="190" fill="${text}" ${SERIF} font-size="54"><tspan x="48">Made slowly,</tspan><tspan x="48" dy="62">by the marsh</tspan></text>
    <rect x="48" y="292" width="148" height="44" rx="4" fill="${text}"/><text x="122" y="319" text-anchor="middle" fill="${bg}" ${SANS} font-size="15" font-weight="600">See the shelf</text>
    <rect x="400" y="330" width="560" height="14" fill="${plank}"/><rect x="400" y="344" width="560" height="22" fill="#000" opacity=".18"/><rect x="0" y="540" width="960" height="14" fill="${plank}"/><rect x="0" y="554" width="960" height="46" fill="#000" opacity=".2"/>
    ${lamp}${pot('moon', 'chalk', 510, 330, 1.15)}${pot('cup', 'rust', 640, 330, .95)}${pot('bottle', 'sea', 740, 330, 1.05)}${pot('jar', 'sand', 865, 330, .95)}
    ${pot('bowl', 'moss', 130, 540, 1)}${pot('jar', 'ink', 290, 540, .95)}${pot('dish', 'chalk', 470, 540, 1)}${pot('bottle', 'rust', 640, 540, .8)}${pot('bowl', 'sea', 800, 540, 1.1)}`);
  const PICS = {
    night: shelf('#14181d', '#3a3a38', '#5a4634', '#efe7da', ''),
    dusk: shelf('#39424a', '#8e8371', '#7d6249', '#fbf5ea', ''),
    morning: svg(960, 600, `<rect width="960" height="600" fill="#ece8df"/><path d="M560 0H960V420H690z" fill="#fbf8f1"/>${nav('#2b2a26')}<rect y="430" width="960" height="170" fill="#cdb79a"/><rect y="430" width="960" height="8" fill="#b79f80"/>
      <text x="48" y="190" fill="#2b2a26" ${SERIF} font-size="54"><tspan x="48">Pots for an</tspan><tspan x="48" dy="62">ordinary morning</tspan></text><rect x="48" y="292" width="148" height="44" rx="4" fill="#2b2a26"/><text x="122" y="319" text-anchor="middle" fill="#fbf8f1" ${SANS} font-size="15" font-weight="600">Set the table</text>
      ${pot('bottle', 'sea', 880, 470, 1.2)}${pot('moon', 'chalk', 740, 480, 1.1)}${pot('cup', 'rust', 610, 510, 1.1)}${pot('bowl', 'sand', 430, 540, 1.25)}${pot('dish', 'moss', 200, 560, 1.2)}`),
    mug: svg(720, 960, `<linearGradient id="t" y2="1" x2="0"><stop stop-color="#7f8d92"/><stop offset=".55" stop-color="#b9b6aa"/><stop offset=".56" stop-color="#8a6a4c"/><stop offset="1" stop-color="#5f452f"/></linearGradient><rect width="720" height="960" fill="url(#t)"/><path d="M90 0h250v430H90z" fill="#dfe6e4" opacity=".55"/><path d="M212 0v430M90 210h250" stroke="#6d7a7e" stroke-width="10"/>${pot('cup', 'chalk', 370, 760, 4.2)}`),
    glaze: svg(960, 600, `<radialGradient id="k" cx=".5" cy=".45" r=".7"><stop offset="0" stop-color="#4a4038"/><stop offset="1" stop-color="#17140f"/></radialGradient><rect width="960" height="600" fill="url(#k)"/><ellipse cx="480" cy="520" rx="330" ry="38" fill="#2c251e"/><ellipse cx="480" cy="510" rx="300" ry="30" fill="#6e5a47"/>${pot('moon', 'sea', 480, 512, 2.6)}`),
  };
  window.PICS = PICS;
})();
