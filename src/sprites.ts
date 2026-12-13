import forms from "./data/form-sprites.json";

const FORMS = forms as string[];
const SET = new Set(FORMS);
const resolved = new Map<string, string | null>();

const slugify = (name: string) =>
  name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function formSlug(name: string): string | null {
  const slug = slugify(name);
  if (resolved.has(slug)) return resolved.get(slug)!;
  let hit: string | null = SET.has(slug) ? slug : null;
  if (!hit) {
    const near = FORMS.filter((f) => f.startsWith(`${slug}-`) || slug.startsWith(`${f}-`));
    hit = near.sort((a, b) => b.length - a.length)[0] ?? null;
  }
  resolved.set(slug, hit);
  return hit;
}

export function spriteUrl(species: number, shiny = false, formName?: string) {
  const form = formName ? formSlug(formName) : null;
  return form ? `./sprites/f/${shiny ? "s/" : ""}${form}.png` : `./sprites/${shiny ? "s/" : ""}${species}.png`;
}
