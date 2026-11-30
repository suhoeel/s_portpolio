import { publicClient } from "@/lib/supabase";
import { generateGoogleEmbedding, toPgVectorString } from "@/lib/embedding";
import type { SearchHit } from "@/types";

export async function POST(req: Request) {
  const { query } = (await req.json().catch(() => ({}))) as { query?: string };
  const q = query?.trim();
  if (!q) {
    return Response.json({ error: "검색어를 입력해 주세요." }, { status: 400 });
  }

  let queryEmbedding: string | null = null;
  if (process.env.GEMINI_API_KEY) {
    try {
      const vec = await generateGoogleEmbedding(q, "RETRIEVAL_QUERY");
      queryEmbedding = toPgVectorString(vec);
    } catch (e) {
      console.warn("Failed to generate query embedding, falling back to FTS+trigram:", e);
    }
  }

  // Hybrid search in Postgres (keyword FTS + trigram + 768-dim pgvector), merged by RRF.
  const { data, error } = await publicClient().rpc("search_knowledge", {
    query_text: q,
    query_embedding: queryEmbedding,
    match_count: 8,
  });

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({
    hits: (data ?? []) as SearchHit[],
    hasEmbedding: queryEmbedding !== null,
  });
}
