import { NextRequest } from "next/server";
import { publicClient } from "@/lib/supabase";
import { generateGoogleEmbedding, toPgVectorString } from "@/lib/embedding";

interface PostVectorRow {
  post_id: number;
  similarity: number;
  distance: number;
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    query?: string;
    metric?: "cosine" | "euclidean";
    limit?: number;
  };

  const query = body.query?.trim();
  if (!query) {
    return Response.json({ results: [] });
  }

  const metric = body.metric === "euclidean" ? "euclidean" : "cosine";
  const matchCount = Math.min(Math.max(Number(body.limit) || 10, 1), 30);

  try {
    const queryVec = await generateGoogleEmbedding(query, "RETRIEVAL_QUERY");
    const { data, error } = await publicClient().rpc("search_posts_by_embedding", {
      query_embedding: toPgVectorString(queryVec),
      match_count: matchCount,
      metric,
    });

    if (error) {
      return Response.json({ error: error.message }, { status: 500 });
    }

    return Response.json({
      results: (data ?? []) as PostVectorRow[],
      engine: "pgvector",
      model: process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001",
    });
  } catch (err) {
    return Response.json(
      { error: (err as Error).message || "벡터 검색 중 오류가 발생했습니다." },
      { status: 500 }
    );
  }
}
