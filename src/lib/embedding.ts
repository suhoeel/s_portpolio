import { normalizeVector } from "@/lib/vector";

export const EMBEDDING_DIM = 768;

export type EmbeddingTaskType =
  | "RETRIEVAL_DOCUMENT"
  | "RETRIEVAL_QUERY"
  | "SEMANTIC_SIMILARITY";

/**
 * Generates a 768-dimensional L2-normalized semantic embedding via Google Gemini Embedding API.
 * Server-only: requires GEMINI_API_KEY in environment variables.
 */
export async function generateGoogleEmbedding(
  text: string,
  taskType: EmbeddingTaskType = "RETRIEVAL_DOCUMENT"
): Promise<number[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set");
  }

  const model = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
  const cleaned = text.trim().slice(0, 8000);
  if (!cleaned) {
    return new Array(EMBEDDING_DIM).fill(0);
  }

  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: `models/${model}`,
          content: { parts: [{ text: cleaned }] },
          taskType,
          outputDimensionality: EMBEDDING_DIM,
        }),
      }
    );

    if (res.status === 429 && attempt < maxAttempts) {
      const waitMs = attempt * 4000;
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini Embedding API failed (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as { embedding?: { values?: number[] } };
    const values = json?.embedding?.values;
    if (!Array.isArray(values) || values.length !== EMBEDDING_DIM) {
      throw new Error(
        `Unexpected embedding dimension: expected ${EMBEDDING_DIM}, got ${values?.length ?? 0}`
      );
    }

    // Normalize so truncated MRL (768-dim) vectors are unit-length for cosine & L2 metrics
    return normalizeVector(values);
  }

  throw new Error("Gemini Embedding API failed after retries (429)");
}

/** Format a blog post consistently for document-level embedding generation. */
export function buildPostEmbeddingText(post: {
  title: string;
  summary?: string;
  category?: string;
  tags?: string[];
  content: string;
}): string {
  const tags = Array.isArray(post.tags) && post.tags.length > 0 ? post.tags.join(", ") : "";
  return [
    `제목: ${post.title}`,
    post.category ? `카테고리: ${post.category}` : "",
    tags ? `태그: ${tags}` : "",
    post.summary ? `요약: ${post.summary}` : "",
    post.content,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Format a numeric vector as pgvector text literal `[v1,v2,...]`. */
export function toPgVectorString(vec: number[]): string {
  return `[${vec.join(",")}]`;
}
