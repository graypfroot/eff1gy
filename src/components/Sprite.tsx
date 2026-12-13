import { memo } from "react";
import { spriteUrl } from "../sprites";

interface Props {
  species: number;
  form?: string;
  shiny?: boolean;
  egg?: boolean;
  bad?: boolean;
}

const Egg = () => (
  <svg viewBox="0 0 32 32" aria-hidden>
    <path d="M16 3c5.6 0 10 8.4 10 15.2C26 24.6 21.6 29 16 29S6 24.6 6 18.200C6 11.4 10.400 3 16 3z" fill="#f3ecd8" />
    <path d="M16 3c5.6 0 10 8.4 10 15.2 0 6.400-4.400 10.800-10 10.800 7-3 8-15 0-26z" fill="#000" opacity=".08" />
    <circle cx="12" cy="13" r="2.600" fill="#7fc98c" /><circle cx="20.500" cy="19" r="3.100" fill="#7fc98c" /><circle cx="12.500" cy="22.500" r="1.900" fill="#7fc98c" />
  </svg>
);

const Unknown = () => (
  <svg viewBox="0 0 32 32" aria-hidden>
    <rect x="5" y="5" width="22" height="22" rx="6" fill="none" stroke="currentColor" strokeOpacity=".3" strokeWidth="1.500" strokeDasharray="3 3" />
    <path d="M12.500 13a3.500 3.500 0 116 2.400c-1.100 1-2.500 1.500-2.500 3.100M16 21.800v.2" fill="none" stroke="currentColor" strokeOpacity=".5" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const Sprite = memo(function Sprite({ species, form, shiny, egg, bad }: Props) {
  return (
    <span className="sprite">
      {bad ? <Unknown /> : egg ? <Egg /> : (
        <img src={spriteUrl(species, shiny, form)} alt="" loading="lazy" decoding="async" draggable={false} />
      )}
    </span>
  );
});
