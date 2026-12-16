import raw from "../data/species-names.json";

const NAMES = raw as unknown as Record<string, Record<string, string>>;

// a pokemon without a nickname is called what its language calls it, so a japanese one isn't BULBASAUR
export const localName = (language: number, species: number): string | undefined => NAMES[language]?.[species];
