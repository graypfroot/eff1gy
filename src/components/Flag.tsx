import type { ReactNode } from "react";
import type { UiLanguage } from "../lib/i18n";

const star = (cx: number, cy: number, r: number, turn = 0) =>
  Array.from({ length: 10 }, (_, i) => {
    const a = ((i * 36 - 90 + turn) * Math.PI) / 180;
    const d = i % 2 ? r * 0.382 : r;
    return `${(cx + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`;
  }).join(" ");

const nordic = (w: number, h: number, bg: string, x: number, y: number, t: number, cross: string, inner?: string) => (
  <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice">
    <rect width={w} height={h} fill={bg} />
    <rect x={x} width={t} height={h} fill={cross} />
    <rect y={y} width={w} height={t} fill={cross} />
    {inner && (
      <>
        <rect x={x + t / 4} width={t / 2} height={h} fill={inner} />
        <rect y={y + t / 4} width={w} height={t / 2} fill={inner} />
      </>
    )}
  </svg>
);

const bar = (x: number, y: number, broken: boolean) =>
  broken ? (
    <>
      <rect x={x - 3} y={y - 0.5} width={2.75} height={1} />
      <rect x={x + 0.25} y={y - 0.5} width={2.75} height={1} />
    </>
  ) : (
    <rect x={x - 3} y={y - 0.5} width={6} height={1} />
  );

const trigram = (x: number, y: number, angle: number, broken: [boolean, boolean, boolean]) => (
  <g transform={`translate(${x} ${y}) rotate(${angle})`}>
    {bar(0, -1.5, broken[0])}
    {bar(0, 0, broken[1])}
    {bar(0, 1.5, broken[2])}
  </g>
);

const FLAGS: Record<Exclude<UiLanguage, "system">, ReactNode> = {
  en: (
    <svg viewBox="0 0 19 13" preserveAspectRatio="xMidYMid slice">
      <rect width="19" height="13" fill="#b22234" />
      {[1, 3, 5, 7, 9, 11].map((y) => <rect key={y} y={y} width="19" height="1" fill="#fff" />)}
      <rect width="7.6" height="7" fill="#3c3b6e" />
    </svg>
  ),
  nb: nordic(22, 16, "#ba0c2f", 6, 6, 4, "#fff", "#00205b"),
  da: nordic(37, 28, "#c8102e", 12, 12, 4, "#fff"),
  is: nordic(25, 18, "#02529c", 7, 7, 4, "#fff", "#dc1e35"),
  sv: nordic(16, 10, "#006aa7", 5, 4, 2, "#fecc02"),
  fi: nordic(18, 11, "#fff", 5, 4, 3, "#002f6c"),
  es: (
    <svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice">
      <rect width="3" height="2" fill="#aa151b" />
      <rect y="0.5" width="3" height="1" fill="#f1bf00" />
    </svg>
  ),
  zh: (
    <svg viewBox="0 0 30 20" preserveAspectRatio="xMidYMid slice">
      <rect width="30" height="20" fill="#ee1c25" />
      <g fill="#ffde00">
        <polygon points={star(5, 5, 3)} />
        <polygon points={star(10, 2, 1, 23)} />
        <polygon points={star(12, 4, 1, 46)} />
        <polygon points={star(12, 7, 1, 70)} />
        <polygon points={star(10, 9, 1, 21)} />
      </g>
    </svg>
  ),
  ja: (
    <svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice">
      <rect width="3" height="2" fill="#fff" />
      <circle cx="1.5" cy="1" r="0.6" fill="#bc002d" />
    </svg>
  ),
  ko: (
    <svg viewBox="0 0 36 24" preserveAspectRatio="xMidYMid slice">
      <rect width="36" height="24" fill="#fff" />
      <g transform="rotate(33.69 18 12)">
        <circle cx="18" cy="12" r="6" fill="#0047a0" />
        <path d="M12 12A6 6 0 0 1 24 12A3 3 0 0 0 18 12A3 3 0 0 1 12 12Z" fill="#cd2e3a" />
      </g>
      <g fill="#000">
        {trigram(9.9, 6.6, -56.31, [false, false, false])}
        {trigram(26.1, 17.4, -56.31, [true, true, true])}
        {trigram(26.1, 6.6, 56.31, [true, false, true])}
        {trigram(9.9, 17.4, 56.31, [false, true, false])}
      </g>
    </svg>
  ),
  pt: (
    <svg viewBox="0 0 20 14" preserveAspectRatio="xMidYMid slice">
      <rect width="20" height="14" fill="#009c3b" />
      <polygon points="1.7,7 10,1.2 18.3,7 10,12.8" fill="#ffdf00" />
      <circle cx="10" cy="7" r="3.5" fill="#002776" />
      <path d="M6.6 6.3Q10 5.2 13.4 7.6" stroke="#fff" strokeWidth="0.6" fill="none" />
    </svg>
  ),
};

export function Flag({ lang }: { lang: UiLanguage }) {
  if (lang === "system") {
    return (
      <span className="lang-flag none">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" />
        </svg>
      </span>
    );
  }
  return <span className="lang-flag">{FLAGS[lang]}</span>;
}
