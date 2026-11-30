-- =============================================================================
-- Unify pgvector embeddings to 768 dimensions (Google gemini-embedding-001)
--   - Add embedding vector(768) to public.posts for Knowledge Graph similarity
--   - Migrate public.post_chunks.embedding from vector(384) to vector(768)
--   - Update search_knowledge() for 768-dim hybrid RAG search
--   - Add search_posts_by_embedding() for pgvector-backed Knowledge Graph search
-- =============================================================================

-- 1. posts: ensure 768-dim embedding column + HNSW cosine index
alter table public.posts
  add column if not exists embedding extensions.vector(768);

drop index if exists public.posts_embedding_idx;

alter table public.posts
  alter column embedding type extensions.vector(768)
  using null;

create index posts_embedding_idx
  on public.posts using hnsw (embedding extensions.vector_cosine_ops);

-- 2. post_chunks: recreate HNSW index on 768-dim vector column
drop index if exists public.post_chunks_embedding_idx;

alter table public.post_chunks
  alter column embedding type extensions.vector(768)
  using null;

create index post_chunks_embedding_idx
  on public.post_chunks using hnsw (embedding extensions.vector_cosine_ops);

-- 3. Replace search_knowledge() with 768-dim signature
drop function if exists public.search_knowledge(text, extensions.vector, int, int);

create or replace function public.search_knowledge(
  query_text      text,
  query_embedding extensions.vector(768) default null,
  match_count     int default 6,
  rrf_k           int default 50
)
returns table (
  chunk_id    bigint,
  post_id     bigint,
  slug        text,
  title       text,
  heading     text,
  content     text,
  score       double precision
)
language sql
stable
set search_path = public, extensions
as $$
  with
  raw_words as (
    select regexp_split_to_table(lower(query_text), '[^0-9a-z가-힣_.-]+') as w
  ),
  words as (
    select distinct w
    from (
      select regexp_replace(w, '(으로|에서|에게|이란|이랑|하고|은|는|이|가|을|를|에|의|로|와|과|도|란)$', '') as w
      from raw_words
    ) s
    where length(w) >= 2
      and w not in ('뭐야', '알려줘', '설명해줘', '정리해줘', '어떻게', '무엇', '관련', '대해', '대한', '있어', '해줘')
  ),
  tsq as (
    select to_tsquery('simple', string_agg(quote_literal(w), ' | ')) as q from words
  ),
  fts as (
    select c.id, row_number() over (order by ts_rank_cd(c.fts, tsq.q) desc) as rnk
    from post_chunks c, tsq
    where tsq.q is not null and c.fts @@ tsq.q
    limit 30
  ),
  trgm as (
    select c.id,
           row_number() over (order by count(*) desc, max(word_similarity(w.w, c.content)) desc) as rnk
    from post_chunks c
    join words w on c.content ilike '%' || w.w || '%'
    group by c.id
    limit 30
  ),
  vec as (
    select c.id, row_number() over (order by c.embedding <=> query_embedding) as rnk
    from post_chunks c
    where query_embedding is not null and c.embedding is not null
    order by c.embedding <=> query_embedding
    limit 30
  ),
  fused as (
    select id, sum(1.0 / (rrf_k + rnk)) as score
    from (
      select id, rnk from fts
      union all select id, rnk from trgm
      union all select id, rnk from vec
    ) ranks
    group by id
  )
  select c.id, p.id, p.slug, p.title, c.heading, c.content, f.score
  from fused f
  join post_chunks c on c.id = f.id
  join posts p on p.id = c.post_id
  where p.published
  order by f.score desc
  limit match_count;
$$;

grant execute on function public.search_knowledge(text, extensions.vector, int, int) to anon, authenticated;

-- 4. Knowledge Graph post-level pgvector search (cosine similarity & L2 distance)
create or replace function public.search_posts_by_embedding(
  query_embedding extensions.vector(768),
  match_count     int default 10,
  metric          text default 'cosine'
)
returns table (
  post_id     bigint,
  similarity  double precision,
  distance    double precision
)
language sql
stable
set search_path = public, extensions
as $$
  select
    p.id as post_id,
    1.0 - (p.embedding <=> query_embedding)::double precision as similarity,
    (p.embedding <-> query_embedding)::double precision as distance
  from public.posts p
  where p.published
    and p.embedding is not null
  order by
    case when metric = 'euclidean' then (p.embedding <-> query_embedding)
         else (p.embedding <=> query_embedding)
    end asc
  limit match_count;
$$;

grant execute on function public.search_posts_by_embedding(extensions.vector, int, text) to anon, authenticated;
