/** Temas sugeridos quando o host não preenche o campo */
export const DEFAULT_GAME_THEMES = [
  "Natal e festas de fim de ano",
  "Comidas brasileiras",
  "Filmes e séries famosos",
  "Personagens de desenho animado",
  "Futebol e esportes",
  "Viagens e lugares icônicos",
  "Música pop e hits",
  "Animais e natureza",
] as const;

const PALAVRAS_NATAL = [
  "Papai Noel",
  "Panetone",
  "Rena",
  "Chaminé",
  "Presente",
  "Árvore de Natal",
  "Polo Norte",
  "Trenó",
  "Guirlanda",
  "Amigo secreto",
  "Visco",
  "Ceia",
  "Presépio",
  "Estrela de Belém",
  "Boneco de neve",
];

const PALAVRAS_COMIDAS = [
  "Feijoada",
  "Brigadeiro",
  "Pão de queijo",
  "Açaí",
  "Churrasco",
  "Coxinha",
  "Tapioca",
  "Moqueca",
  "Pastel",
  "Farofa",
];

const PALAVRAS_FILMES = [
  "Homem-Aranha",
  "Titanic",
  "Star Wars",
  "Harry Potter",
  "Shrek",
  "Batman",
  "Frozen",
  "Vingadores",
  "Matrix",
  "Toy Story",
];

const PALAVRAS_DESENHOS = [
  "Mickey Mouse",
  "Bob Esponja",
  "Scooby-Doo",
  "Pikachu",
  "Tom e Jerry",
  "Simpsons",
  "Naruto",
  "Goku",
  "Patolino",
  "Coragem",
];

const PALAVRAS_ESPORTES = [
  "Pelé",
  "Maracanã",
  "Olimpíadas",
  "Surfe",
  "Basquete",
  "Vôlei",
  "Skate",
  "Fórmula 1",
  "Handebol",
  "Capoeira",
];

const PALAVRAS_VIAGENS = [
  "Cristo Redentor",
  "Torre Eiffel",
  "Machu Picchu",
  "Copacabana",
  "Grand Canyon",
  "Coliseu",
  "Petra",
  "Santorini",
  "Times Square",
  "Disneyland",
];

const PALAVRAS_MUSICA = [
  "Samba",
  "Rock",
  "Sertanejo",
  "Funk",
  "MPB",
  "K-pop",
  "Forró",
  "Reggae",
  "Jazz",
  "Pagode",
];

const PALAVRAS_ANIMAIS = [
  "Onça-pintada",
  "Tucano",
  "Baleia",
  "Golfinho",
  "Arara",
  "Tartaruga",
  "Lobo",
  "Panda",
  "Flamingo",
  "Capivara",
];

const PALAVRAS_GENERICAS = [
  "Cachorro-quente",
  "Praia",
  "Metrô",
  "Cinema",
  "Biblioteca",
  "Futebol",
  "Violão",
  "Pizza",
  "Parque",
  "Museu",
  "Karaokê",
  "Bicicleta",
  "Festival",
  "Piquenique",
  "Observatório",
];

const FALLBACK_WORD_DECKS: { match: RegExp; words: string[] }[] = [
  { match: /natal|christmas|dezembro|fim de ano|papai noel|noel/i, words: PALAVRAS_NATAL },
  { match: /comida|culinária|gastronomia|brasileir/i, words: PALAVRAS_COMIDAS },
  { match: /filme|série|cinema|tv|televis/i, words: PALAVRAS_FILMES },
  { match: /desenho|animaç|cartoon|anime/i, words: PALAVRAS_DESENHOS },
  { match: /futebol|esporte|olimp/i, words: PALAVRAS_ESPORTES },
  { match: /viagem|lugar|turismo|ícon/i, words: PALAVRAS_VIAGENS },
  { match: /música|musica|pop|hit/i, words: PALAVRAS_MUSICA },
  { match: /animal|natureza|fauna|flora/i, words: PALAVRAS_ANIMAIS },
];

export function pickDefaultGameTheme(): string {
  const index = Math.floor(Math.random() * DEFAULT_GAME_THEMES.length);
  return DEFAULT_GAME_THEMES[index];
}

/**
 * Garante tema válido para a partida (campo vazio → tema sugerido aleatório).
 */
export function resolveGameTheme(theme: string): {
  theme: string;
  usedDefault: boolean;
} {
  const trimmed = theme.trim();
  if (trimmed) {
    return { theme: trimmed, usedDefault: false };
  }
  return { theme: pickDefaultGameTheme(), usedDefault: true };
}

/** Deck de palavras locais alinhado ao tema (fallback da Groq ou IA indisponível). */
export function pickFallbackDeckForTheme(theme: string): string[] {
  const normalized = theme.toLowerCase();
  for (const deck of FALLBACK_WORD_DECKS) {
    if (deck.match.test(normalized)) {
      return deck.words;
    }
  }
  return PALAVRAS_GENERICAS;
}