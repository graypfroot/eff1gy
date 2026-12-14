import icons from "../data/item-icons.json";

const HAVE = new Set<string>(icons);

export const itemSlug = (name: string) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function ItemIcon({ name, className = "item-img" }: { name?: string; className?: string }) {
  const s = name ? itemSlug(name) : "";
  return HAVE.has(s) ? <img className={className} src={`./items/${s}.png`} alt="" draggable={false} loading="lazy" /> : null;
}

export function HeldItem({ name }: { name?: string }) {
  return <span className="held-wrap" title={name}>{ItemIcon({ name, className: "held-icon" }) ?? <span className="held" />}</span>;
}
