/**
 * Ícones da interface (no lugar dos emojis, que mudam de desenho em cada aparelho).
 * O controle é uma foto (Evan-Amos, domínio público, Wikimedia Commons) e o Spotify é a marca oficial;
 * os demais são desenhados aqui e seguem a cor do texto, menos a engrenagem, a taça e a coroa.
 */
const base = import.meta.env.BASE_URL

const ALTO: Record<string, string> = { sm: '1.15em', md: '1.6em', lg: '2.2em' }
export type IconSize = keyof typeof ALTO

export function PadPhoto({ size = 'md' }: { size?: IconSize }) {
  return <img src={`${base}ui/controle.webp`} alt="" draggable={false} className="inline-block shrink-0 align-middle drop-shadow-[0_2px_2px_rgba(0,0,0,.45)]" style={{ height: ALTO[size], width: 'auto' }} />
}

export function SpotifyLogo({ size = 'md' }: { size?: IconSize }) {
  return <img src={`${base}ui/spotify.svg`} alt="" draggable={false} className="inline-block shrink-0 align-middle" style={{ height: ALTO[size], width: ALTO[size] }} />
}

/** engrenagem de metal com 8 dentes */
export function Gear({ size = 'md' }: { size?: IconSize }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="inline-block shrink-0 align-middle drop-shadow-[0_2px_2px_rgba(0,0,0,.45)]" style={{ height: ALTO[size], width: ALTO[size] }}>
      <defs>
        <linearGradient id="ic-metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset=".45" stopColor="#c3ccd8" /><stop offset="1" stopColor="#7c8899" /></linearGradient>
      </defs>
      <g fill="url(#ic-metal)">
        {[0, 45, 90, 135].map((a) => <rect key={a} x="9.7" y="1" width="4.6" height="22" rx="1.3" transform={`rotate(${a} 12 12)`} />)}
        <circle cx="12" cy="12" r="8.2" />
      </g>
      <circle cx="12" cy="12" r="5.4" fill="none" stroke="#5d6878" strokeOpacity=".55" strokeWidth=".8" />
      <circle cx="12" cy="12" r="3.1" fill="#1b2536" />
    </svg>
  )
}

const GOLD = '#ffcf33'
/** traço (s) ou preenchido (f), numa grade de 24 × 24 */
const DRAW = {
  play: <path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none" />,
  pausa: <><rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" /><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" /></>,
  reiniciar: <path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5M19.8 3.2v4.6h-4.6" />,
  casa: <path d="M3.5 11.5 12 4l8.5 7.5M6 10v9.5h4.3V14h3.4v5.5H18V10" />,
  camera: <><rect x="2.5" y="7" width="12.5" height="10.5" rx="2" /><path d="m15 11 6.5-3.4v9.3L15 13.5" /></>,
  teclado: <><rect x="2" y="6" width="20" height="12.5" rx="2" /><path d="M5.8 10h.1M9.2 10h.1M12.6 10h.1M16 10h.1M18.8 10h.1M5.8 14.5h.1M18.8 14.5h.1M9 14.5h6.5" /></>,
  som: <><path d="M3.5 9.5v5h3.6l4.9 4V5.500l-4.9 4z" fill="currentColor" /><path d="M15.3 9a4.2 4.2 0 0 1 0 6M18 6.300a8 8 0 0 1 0 11.4" /></>,
  mudo: <><path d="M3.5 9.500v5h3.600l4.9 4V5.500l-4.9 4z" fill="currentColor" /><path d="m16 9.5 5 5m0-5-5 5" /></>,
  certo: <path d="m4.5 12.5 5 5 10-11" strokeWidth="3" />,
  cadeado: <><rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor" stroke="none" /><path d="M8 10.500V7.500a4 4 0 0 1 8 0v3" /></>,
  cpu: <><rect x="6" y="6" width="12" height="12" rx="2" /><rect x="9.7" y="9.7" width="4.6" height="4.6" rx=".6" fill="currentColor" stroke="none" /><path d="M9 6V2.800M15 6V2.800M9 21.200V18M15 21.200V18M6 9H2.800M6 15H2.800M21.2 9H18M21.2 15H18" /></>,
  praia: <><path d="M3.5 11.500C4.5 6.5 8 4 12 4s7.5 2.5 8.5 7.500z" fill="currentColor" stroke="none" /><path d="M12 11.500V20M4 20.500h16" /></>,
  ginasio: <><path d="M3 11c2-4 5-6 9-6s7 2 9 6v8.500H3z" /><path d="M3 11h18M8 11v8.500M16 11v8.5" /></>,
  taca: <><path d="M7 3.500h10V9a5 5 0 0 1-10 0z" fill={GOLD} stroke={GOLD} /><path d="M7 5H3.800c0 3.5 1 5 3.7 5.500M17 5h3.200c0 3.5-1 5-3.7 5.500M12 14v3.5" stroke={GOLD} /><path d="M8 20.500h8l-1-3H9z" fill={GOLD} stroke={GOLD} /></>,
  coroa: <path d="M3.5 7.5 8 11.500l4-7 4 7 4.5-4-1.7 10.500H5.200zM5.5 20.800h13" fill="currentColor" />,
  alvo: <><circle cx="12" cy="12" r="9.5" fill="#fff" stroke="none" /><circle cx="12" cy="12" r="8" stroke="#ff4d4d" strokeWidth="3" /><circle cx="12" cy="12" r="3" fill="#ff4d4d" stroke="none" /></>,
  bola: <><circle cx="12" cy="12" r="9.5" fill={GOLD} stroke="#0b1530" strokeWidth="1" /><path d="M12 12q5-5 8.5-3M12 12q-7 .5-8.5 5M12 12q-.5 7 4 9M12 12Q9.5 5.5 5.5 4.5" stroke="#1c5cd8" strokeWidth="2.2" /></>,
  ataque: <><circle cx="15.5" cy="15" r="6" fill={GOLD} stroke="none" /><path d="M2.5 4.5 8 9M2.5 10l4.5 2.500M8 2.5 11.5 7" stroke="#ff6f61" strokeWidth="2.6" /></>,
  bone: <><path d="M4 14.500a8 8 0 0 1 16 0z" fill="currentColor" /><path d="M4 14.500c-1.5 0-2 1-1.5 3 5-1.5 10-1.5 13-.5" /></>,
  microfone: <><rect x="8.8" y="2.5" width="6.4" height="11.5" rx="3.2" fill="currentColor" stroke="none" /><path d="M5.5 11.500a6.5 6.5 0 0 0 13 0M12 18v3.500M8.5 21.500h7" /></>,
} as const
export type IconName = keyof typeof DRAW

export function Icon({ n, size = 'sm' }: { n: IconName; size?: IconSize | 'full' }) {
  const h = size === 'full' ? '1em' : ALTO[size]
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block shrink-0 align-[-0.2em]" style={{ height: h, width: h }}>
      {DRAW[n]}
    </svg>
  )
}
