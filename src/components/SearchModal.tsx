"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, FileText, Search, X } from "lucide-react";
import type { SearchHit } from "@/types";
import { cn } from "@/lib/utils";

const OPEN_EVENT = "open-blog-search";

/** Open the blog search modal from anywhere. */
export function openSearch(initialQuery?: string) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: initialQuery }));
}

function groupHits(hits: SearchHit[]) {
  const map = new Map<string, { slug: string; title: string; sections: SearchHit[] }>();
  for (const h of hits) {
    if (!map.has(h.slug)) map.set(h.slug, { slug: h.slug, title: h.title, sections: [] });
    map.get(h.slug)!.sections.push(h);
  }
  return [...map.values()];
}

function snippet(content: string) {
  return content
    .split("\n")
    .slice(1)
    .join(" ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*`|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function SearchModal() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const runSearch = useCallback(async (queryText: string) => {
    const q = queryText.trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    setSearchedQuery(q);
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "검색에 실패했습니다.");
      setHits(data.hits ?? []);
    } catch (e) {
      setError((e as Error).message);
      setHits([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      setOpen(true);
      const q = (e as CustomEvent<string | undefined>).detail;
      if (q) {
        setInput(q);
        runSearch(q);
      }
      setTimeout(() => inputRef.current?.focus(), 50);
    };
    window.addEventListener(OPEN_EVENT, handler);
    return () => window.removeEventListener(OPEN_EVENT, handler);
  }, [runSearch]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const grouped = groupHits(hits);

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-start justify-center bg-[#091E42]/40 px-4 pt-16 sm:pt-24 transition-opacity duration-200",
        open ? "opacity-100" : "pointer-events-none opacity-0"
      )}
      onClick={() => setOpen(false)}
    >
      <div
        className={cn(
          "w-full max-w-xl overflow-hidden rounded-xl border border-[#DFE1E6] bg-white shadow-2xl transition-transform duration-200",
          open ? "scale-100" : "scale-95"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header & Search Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(input);
          }}
          className="flex items-center gap-2 border-b border-[#EBECF0] px-4 py-3"
        >
          <Search className="h-4 w-4 shrink-0 text-[#6B778C]" />
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="블로그 검색 (키워드 + 임베딩 하이브리드 검색)..."
            className="flex-1 bg-transparent text-sm text-[#172B4D] placeholder:text-[#8993A4] focus:outline-none"
          />
          {input && (
            <button
              type="button"
              onClick={() => {
                setInput("");
                setHits([]);
                setSearchedQuery("");
                setError(null);
                inputRef.current?.focus();
              }}
              className="rounded p-1 text-[#8993A4] hover:bg-[#F4F5F7] hover:text-[#172B4D]"
              aria-label="입력 지우기"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="rounded-md bg-[#0052CC] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0747A6] disabled:opacity-40"
          >
            {loading ? "검색 중..." : "검색"}
          </button>
        </form>

        {/* Results */}
        <div className="max-h-[60vh] overflow-y-auto p-4">
          {!searchedQuery && !loading && (
            <p className="py-8 text-center text-xs text-[#6B778C]">
              키워드(FTS · Trigram)와 pgvector 시맨틱 임베딩을 결합해 관련 글을 찾습니다.
            </p>
          )}

          {error && (
            <div className="rounded-lg border border-[#FFBDAD] bg-[#FFEBE6] px-3 py-2.5 text-xs text-[#BF2600]">
              {error}
            </div>
          )}

          {loading && (
            <p className="py-8 text-center text-xs text-[#6B778C]">
              키워드 + 임베딩 검색 중...
            </p>
          )}

          {!loading && searchedQuery && !error && grouped.length === 0 && (
            <p className="py-8 text-center text-xs text-[#6B778C]">
              &lsquo;{searchedQuery}&rsquo;에 대한 검색 결과가 없습니다.
            </p>
          )}

          {!loading && grouped.length > 0 && (
            <div className="space-y-3">
              {grouped.map((post) => (
                <Link
                  key={post.slug}
                  href={`/blog/${post.slug}`}
                  onClick={() => setOpen(false)}
                  className="group block rounded-lg border border-[#EBECF0] bg-[#FAFBFC] p-3.5 transition-colors hover:border-[#B3D4FF] hover:bg-white"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="h-4 w-4 shrink-0 text-[#0052CC]" />
                      <span className="truncate text-sm font-bold text-[#172B4D] group-hover:text-[#0052CC]">
                        {post.title}
                      </span>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#8993A4] group-hover:text-[#0052CC]" />
                  </div>
                  <div className="mt-2 space-y-1.5 pl-6">
                    {post.sections.slice(0, 2).map((s) => (
                      <div key={s.chunk_id} className="text-xs text-[#5E6C84]">
                        {s.heading && (
                          <span className="font-semibold text-[#42526E]">[{s.heading}] </span>
                        )}
                        <span>{snippet(s.content)}</span>
                      </div>
                    ))}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
