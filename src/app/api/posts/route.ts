import { adminClient, isAuthorized, publicClient } from "@/lib/supabase";
import { buildPostEmbeddingText, generateGoogleEmbedding, toPgVectorString } from "@/lib/embedding";
import { slugify } from "@/lib/utils";

export async function GET() {
  const { data, error } = await publicClient()
    .from("posts")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
  return Response.json({ posts: data });
}

export async function POST(req: Request) {
  if (!isAuthorized(req)) {
    return Response.json({ error: "관리자 인증이 필요합니다." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { title, content, summary, category, tags, cover_image, slug } = body;

    if (!title || !content) {
      return Response.json({ error: "제목과 본문은 필수 입력 사항입니다." }, { status: 400 });
    }

    const generatedSlug = slug ? slugify(slug) : slugify(title);
    const postSummary = summary?.trim() || content.replace(/[#*`>|\-]/g, "").slice(0, 140).trim();

    const newPost = {
      title: title.trim(),
      slug: generatedSlug,
      content,
      summary: postSummary,
      category: category || "General",
      tags: Array.isArray(tags) ? tags : [],
      cover_image: cover_image || null,
      published: true,
      updated_at: new Date().toISOString(),
    };

    const db = adminClient();
    const { data, error } = await db
      .from("posts")
      .upsert(newPost, { onConflict: "slug" })
      .select()
      .single();

    if (error) {
      return Response.json({ error: error.message }, { status: 500 });
    }

    // Generate & store unified 768-dim Google embeddings for the post and its rebuilt chunks
    if (process.env.GEMINI_API_KEY && data) {
      try {
        const postVec = await generateGoogleEmbedding(
          buildPostEmbeddingText({
            title: data.title,
            summary: data.summary,
            category: data.category,
            tags: data.tags,
            content: data.content,
          }),
          "RETRIEVAL_DOCUMENT"
        );
        await db
          .from("posts")
          .update({ embedding: toPgVectorString(postVec) })
          .eq("id", data.id);

        const { data: chunks } = await db
          .from("post_chunks")
          .select("id, heading, content")
          .eq("post_id", data.id);

        if (chunks && chunks.length > 0) {
          for (const chunk of chunks) {
            const chunkText = `${data.title}\n${chunk.heading ?? ""}\n${chunk.content}`;
            const chunkVec = await generateGoogleEmbedding(chunkText, "RETRIEVAL_DOCUMENT");
            await db
              .from("post_chunks")
              .update({ embedding: toPgVectorString(chunkVec) })
              .eq("id", chunk.id);
          }
        }
      } catch (embErr) {
        console.warn("Post saved, but embedding sync failed:", embErr);
      }
    }

    return Response.json({ post: data, success: true });
  } catch (err: any) {
    return Response.json({ error: err.message || "글 저장 중 오류 발생" }, { status: 500 });
  }
}
