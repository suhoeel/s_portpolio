import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  EMBEDDING_DIM,
  buildPostEmbeddingText,
  generateGoogleEmbedding,
  toPgVectorString,
} from "../src/lib/embedding";

// Load .env.local if present when running standalone via tsx / node
function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:55321";
const key =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU";

const supabase = createClient(url, key, { auth: { persistSession: false } });

async function main() {
  console.log(`🚀 Starting Google Embedding (${EMBEDDING_DIM}-dim) synchronization...`);

  const { data: posts, error: postErr } = await supabase
    .from("posts")
    .select("id, slug, title, summary, content, category, tags");

  if (postErr || !posts) {
    console.error("Failed to load posts:", postErr);
    return;
  }

  console.log(`Loaded ${posts.length} posts. Generating Google embeddings...`);

  for (const post of posts) {
    const embedding = await generateGoogleEmbedding(
      buildPostEmbeddingText(post),
      "RETRIEVAL_DOCUMENT"
    );

    const { error: updErr } = await supabase
      .from("posts")
      .update({ embedding: toPgVectorString(embedding) })
      .eq("id", post.id);

    if (updErr) {
      console.error(`Failed to update embedding for post ${post.slug}:`, updErr.message);
    } else {
      console.log(`✓ Updated post [${post.slug}] (${embedding.length} dims)`);
    }
  }

  const { data: chunks, error: chunkErr } = await supabase
    .from("post_chunks")
    .select("id, post_id, heading, content");

  if (chunkErr || !chunks) {
    console.error("Failed to load chunks:", chunkErr);
    return;
  }

  console.log(`Loaded ${chunks.length} chunks. Generating Google embeddings...`);

  for (const chunk of chunks) {
    const parent = posts.find((p) => p.id === chunk.post_id);
    const chunkText = parent
      ? `${parent.title}\n${chunk.heading ?? ""}\n${chunk.content}`
      : `${chunk.heading ?? ""}\n${chunk.content}`;
    const embedding = await generateGoogleEmbedding(chunkText, "RETRIEVAL_DOCUMENT");

    const { error: updErr } = await supabase
      .from("post_chunks")
      .update({ embedding: toPgVectorString(embedding) })
      .eq("id", chunk.id);

    if (updErr) {
      console.error(`Failed to update chunk ${chunk.id}:`, updErr.message);
    }
  }

  console.log("🎉 All embeddings successfully synchronized with Supabase pgvector (768-dim)!");
}

main().catch(console.error);
