import Groq from "groq-sdk";

const groq = process.env.GROQ_API_KEY
  ? new Groq({ apiKey: process.env.GROQ_API_KEY })
  : null;

/**
 * Fallback codificado quando a listagem de modelos falha.
 * A ordem de preferência real vem de `PREFERRED_CHAT_MODELS` + API /models.
 */
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b";

/** Ordem de qualidade/custo para geração de JSON (IDs estáveis na doc Groq). */
const PREFERRED_CHAT_MODELS = [
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
  "llama-3.1-8b-instant",
  "llama-3.3-70b-versatile",
  "qwen/qwen3.8-27b",
] as const;

const STATIC_MODEL_FALLBACKS = [...PREFERRED_CHAT_MODELS];

const MODEL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

let cachedModelsToTry: string[] | null = null;
let cachedModelsAt = 0;

function uniqueModels(models: string[]): string[] {
  return [...new Set(models.filter(Boolean))];
}

function isChatCapableModelId(id: string): boolean {
  const lower = id.toLowerCase();
  if (lower.includes("whisper") || lower.includes("orpheus") || lower.includes("guard")) {
    return false;
  }
  return /^(openai\/gpt-oss|llama-|qwen\/|meta-llama\/llama-|meta-models\/)/i.test(id);
}

function buildOrderedModelList(available: Set<string>): string[] {
  const ordered: string[] = [];
  for (const id of PREFERRED_CHAT_MODELS) {
    if (available.has(id)) ordered.push(id);
  }
  for (const id of available) {
    if (ordered.includes(id)) continue;
    if (isChatCapableModelId(id)) ordered.push(id);
  }
  return uniqueModels(ordered.length > 0 ? ordered : [...STATIC_MODEL_FALLBACKS]);
}

async function fetchAvailableModelIds(): Promise<Set<string>> {
  const response = await groq!.models.list();
  const ids = new Set<string>();
  for (const model of response.data) {
    if (model.id) ids.add(model.id);
  }
  return ids;
}

/**
 * Define quais modelos tentar nesta execução.
 * - Sem GROQ_MODEL: consulta GET /models e usa o primeiro disponível na ordem de preferência.
 * - Com GROQ_MODEL: tenta o override primeiro e depois os demais disponíveis.
 */
async function resolveModelsToTry(forceRefresh = false): Promise<string[]> {
  const envOverride = process.env.GROQ_MODEL?.trim();

  const now = Date.now();
  const cacheValid =
    !forceRefresh &&
    cachedModelsToTry &&
    now - cachedModelsAt < MODEL_CACHE_TTL_MS;

  if (cacheValid && cachedModelsToTry) {
    return envOverride
      ? uniqueModels([envOverride, ...cachedModelsToTry])
      : cachedModelsToTry;
  }

  try {
    const available = await fetchAvailableModelIds();
    const resolved = buildOrderedModelList(available);
    cachedModelsToTry = resolved;
    cachedModelsAt = now;
    if (resolved[0]) {
      console.info(`[GROQ] Modelos disponíveis (prioridade): ${resolved.slice(0, 4).join(", ")}${resolved.length > 4 ? "…" : ""}`);
    }
    return envOverride ? uniqueModels([envOverride, ...resolved]) : resolved;
  } catch (error) {
    console.warn("[GROQ] Falha ao listar modelos; usando lista fixa de fallback.", error);
    const staticList = uniqueModels(
      envOverride ? [envOverride, DEFAULT_GROQ_MODEL, ...STATIC_MODEL_FALLBACKS] : [DEFAULT_GROQ_MODEL, ...STATIC_MODEL_FALLBACKS]
    );
    return staticList;
  }
}

function invalidateModelCache(): void {
  cachedModelsToTry = null;
  cachedModelsAt = 0;
}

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

const PALAVRAS_GENERICAS = [
  "Cachorro-quente",
  "Praia",
  "Metrô",
  "Cinema",
  "Biblioteca",
  "Skate",
  "Futebol",
  "Violão",
  "Pizza",
  "Parque",
  "Museu",
  "Karaokê",
  "Picnic",
  "Haltere",
  "Bicicleta",
];

function getGroqErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const err = error as {
    code?: string;
    error?: { code?: string; error?: { code?: string } };
  };
  return err.code ?? err.error?.code ?? err.error?.error?.code;
}

function isModelNotFoundError(error: unknown): boolean {
  if (getGroqErrorCode(error) === "model_not_found") return true;
  if (!error || typeof error !== "object") return false;
  const err = error as { message?: string; status?: number };
  if (err.status === 404 && err.message?.toLowerCase().includes("model")) return true;
  return (
    !!err.message?.includes("model_not_found") ||
    !!err.message?.includes("does not exist")
  );
}

/** Erros em que vale tentar outro modelo antes do fallback local */
function shouldTryNextModel(error: unknown): boolean {
  if (isModelNotFoundError(error)) return true;
  return getGroqErrorCode(error) === "json_validate_failed";
}

function pickFallbackDeck(theme: string): string[] {
  const normalized = theme.toLowerCase();
  if (/natal|christmas|dezembro|papai noel|noel/.test(normalized)) {
    return PALAVRAS_NATAL;
  }
  return PALAVRAS_GENERICAS;
}

function pickFallbackSecretWord(
  theme: string,
  forbiddenWords: string[]
): { secret_word: string; category: string } {
  const forbidden = new Set(forbiddenWords.map((w) => w.toLowerCase()));
  const deck = pickFallbackDeck(theme).filter(
    (word) => !forbidden.has(word.toLowerCase())
  );
  const pool = deck.length > 0 ? deck : pickFallbackDeck(theme);
  const secret_word = pool[Math.floor(Math.random() * pool.length)];
  return {
    secret_word,
    category: theme.trim() || "Tema livre",
  };
}

async function requestSecretWordFromGroq(
  model: string,
  theme: string,
  forbiddenWords: string[]
): Promise<{ secret_word: string; category: string }> {
  const systemPrompt = `Você é um mestre de jogo. Retorne APENAS um JSON válido no formato: { "secret_word": "...", "category": "..." } baseado no tema fornecido pelo usuário. A palavra secreta deve ser algo específico e interessante relacionado ao tema. A categoria deve ser uma descrição breve do tema.`;

  let userMessage = `Tema: ${theme}`;

  if (forbiddenWords.length > 0) {
    const forbiddenList = forbiddenWords.slice(0, 20).join(", ");
    userMessage += `\n\nIMPORTANTE: A palavra secreta NÃO PODE ser nenhuma das seguintes palavras já usadas: ${forbiddenList}. Gere uma palavra NOVA e DIFERENTE relacionada ao tema.`;
  }

  const completion = await groq!.chat.completions.create({
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ],
    model,
    temperature: 0.6,
    max_tokens: 200,
    response_format: { type: "json_object" },
  });

  const content = completion.choices[0]?.message?.content;
  if (!content) {
    throw new Error("Resposta vazia da Groq API");
  }

  const result = JSON.parse(content);
  if (!result.secret_word || !result.category) {
    throw new Error("Formato de resposta inválido: campos secret_word ou category ausentes");
  }
  return result;
}

async function tryModelsForSecretWord(
  models: string[],
  theme: string,
  forbiddenWords: string[]
): Promise<
  | { secret_word: string; category: string }
  | { allModelNotFound: true; lastError: unknown }
> {
  let lastError: unknown;
  let modelNotFoundCount = 0;
  let tryNextCount = 0;

  for (const model of models) {
    try {
      return await requestSecretWordFromGroq(model, theme, forbiddenWords);
    } catch (error) {
      lastError = error;
      console.error(`[GROQ] Falha com modelo "${model}":`, error);
      if (shouldTryNextModel(error)) {
        tryNextCount++;
        if (isModelNotFoundError(error)) modelNotFoundCount++;
        continue;
      }
      break;
    }
  }

  if (modelNotFoundCount === models.length && models.length > 0) {
    return { allModelNotFound: true, lastError };
  }

  throw lastError;
}

/**
 * Gera uma palavra secreta e categoria baseada no tema fornecido
 */
export async function generateSecretWord(
  theme: string,
  forbiddenWords: string[] = []
): Promise<{ secret_word: string; category: string }> {
  if (!groq) {
    console.warn("[GROQ] GROQ_API_KEY ausente — usando palavras de reserva.");
    return pickFallbackSecretWord(theme, forbiddenWords);
  }

  try {
    let models = await resolveModelsToTry();
    let result = await tryModelsForSecretWord(models, theme, forbiddenWords);

    if ("allModelNotFound" in result && result.allModelNotFound) {
      invalidateModelCache();
      models = await resolveModelsToTry(true);
      result = await tryModelsForSecretWord(models, theme, forbiddenWords);
    }

    if ("allModelNotFound" in result) {
      throw result.lastError;
    }

    return result;
  } catch (lastError) {
    console.error("[GROQ] API indisponível — usando palavras de reserva.", lastError);
    return pickFallbackSecretWord(theme, forbiddenWords);
  }
}