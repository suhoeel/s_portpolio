"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Calendar } from "lucide-react";
import type { Post } from "@/types";
import { formatDate } from "@/lib/utils";

interface BlogFeedProps {
  initialPosts: Post[];
  categories: string[];
  tagCounts: [string, number][];
}

const CATEGORY_STYLES: Record<string, { bg: string; text: string; dot: string }> = {
  AI: { bg: "#E0EFFF", text: "#0052CC", dot: "#0052CC" },
  "Spring Boot": { bg: "#E3FCEF", text: "#00875A", dot: "#00875A" },
  DB: { bg: "#EAE6FF", text: "#5243AA", dot: "#5243AA" },
  Android: { bg: "#FFEBE6", text: "#DE350B", dot: "#DE350B" },
  알고리즘: { bg: "#FFF0B3", text: "#974F0C", dot: "#FF991F" },
  DevOps: { bg: "#E6FCFF", text: "#006680", dot: "#00A3BF" },
  기타: { bg: "#F4F5F7", text: "#42526E", dot: "#6B778C" },
  default: { bg: "#F4F5F7", text: "#42526E", dot: "#42526E" },
};

function getCategoryStyle(category: string) {
  return CATEGORY_STYLES[category] || CATEGORY_STYLES.default;
}

const STORAGE_KEY = "blog_feed_state";

interface SavedFeedState {
  category?: string;
  tag?: string | null;
  scrollY?: number;
  restore?: boolean;
}

export function BlogFeed({ initialPosts, categories }: BlogFeedProps) {
  const defaultCategory = categories[0] ?? "AI";
  const [selectedCategory, setSelectedCategory] = useState(defaultCategory);
  const pendingScrollY = useRef<number | null>(null);

  // Restore category & scroll position on mount (StrictMode-safe)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlCat = params.get("category");
      const raw = sessionStorage.getItem(STORAGE_KEY);
      const saved = raw ? (JSON.parse(raw) as SavedFeedState) : null;

      const targetCategory =
        saved?.restore && saved.category && categories.includes(saved.category)
          ? saved.category
          : urlCat && categories.includes(urlCat)
          ? urlCat
          : null;

      if (targetCategory) {
        setSelectedCategory(targetCategory);
        const qs = new URLSearchParams({ category: targetCategory }).toString();
        window.history.replaceState(null, "", `${window.location.pathname}?${qs}`);
      }

      if (saved?.restore && typeof saved.scrollY === "number" && saved.scrollY > 0) {
        pendingScrollY.current = saved.scrollY;
      }
    } catch {
      // Ignore storage errors
    }
  }, [categories]);

  // Apply restored scroll position after filtered posts for selectedCategory render
  useEffect(() => {
    if (pendingScrollY.current === null) return;
    const targetY = pendingScrollY.current;

    const timer = window.setTimeout(() => {
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: "instant" });
        pendingScrollY.current = null;
        try {
          const raw = sessionStorage.getItem(STORAGE_KEY);
          if (raw) {
            const saved = JSON.parse(raw) as SavedFeedState;
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...saved, restore: false }));
          }
        } catch {
          // Ignore storage errors
        }
      });
    }, 30);

    return () => window.clearTimeout(timer);
  }, [selectedCategory]);

  const handleSelectCategory = (cat: string) => {
    setSelectedCategory(cat);
    const qs = new URLSearchParams({ category: cat }).toString();
    window.history.replaceState(null, "", `${window.location.pathname}?${qs}`);
  };

  const saveFeedState = () => {
    try {
      const qs = new URLSearchParams({ category: selectedCategory }).toString();
      window.history.replaceState(null, "", `${window.location.pathname}?${qs}`);
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          category: selectedCategory,
          scrollY: window.scrollY,
          restore: true,
        })
      );
    } catch {
      // Ignore storage errors
    }
  };

  const filteredPosts = initialPosts.filter((post) => post.category === selectedCategory);

  return (
    <div>
      {/* Category Tabs (Notion Clean Layout) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6 pb-4 border-b border-[#EBECF0]">
        {/* Category Tabs */}
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => handleSelectCategory(cat)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedCategory === cat
                  ? "bg-[#172B4D] text-white"
                  : "bg-[#FAFBFC] text-[#5E6C84] border border-[#EBECF0] hover:bg-[#F4F5F7] hover:text-[#172B4D]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Post List Feed: Document & Material Clean Style */}
      {filteredPosts.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#DFE1E6] bg-[#FAFBFC] py-16 px-6 text-center">
          <p className="text-sm font-semibold text-[#172B4D]">
            조건에 맞는 포스트가 없습니다.
          </p>
          <button
            onClick={() => handleSelectCategory(defaultCategory)}
            className="mt-3 rounded border border-[#DFE1E6] bg-white px-3 py-1.5 text-xs font-semibold text-[#172B4D] hover:bg-[#F4F5F7]"
          >
            필터 초기화
          </button>
        </div>
      ) : (
        <div className="divide-y divide-[#EBECF0]">
          {filteredPosts.map((post) => {
            const catStyle = getCategoryStyle(post.category);

            return (
              <article key={post.id} className="group py-7 transition-colors first:pt-0">
                <div className="flex flex-col-reverse gap-5 sm:flex-row sm:items-start sm:justify-between">
                  {/* Content Area */}
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold"
                        style={{ backgroundColor: catStyle.bg, color: catStyle.text }}
                      >
                        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: catStyle.dot }} />
                        {post.category}
                      </span>
                      <span className="text-[#C1C7D0]">·</span>
                      <span className="flex items-center gap-1 text-xs text-[#6B778C]">
                        <Calendar className="h-3 w-3" />
                        {formatDate(post.created_at)}
                      </span>
                    </div>

                    <Link href={`/blog/${post.slug}`} onClick={saveFeedState} className="block mt-2">
                      <h2 className="text-lg font-bold tracking-tight text-[#172B4D] group-hover:text-[#0052CC] transition-colors sm:text-xl leading-snug">
                        {post.title}
                      </h2>
                    </Link>

                    <p className="mt-2 text-sm leading-relaxed text-[#5E6C84] line-clamp-2">
                      {post.summary}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {post.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-[#FAFBFC] border border-[#EBECF0] px-2 py-0.5 text-[11px] font-medium text-[#5E6C84]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Thumbnail */}
                  {post.cover_image && (
                    <Link
                      href={`/blog/${post.slug}`}
                      onClick={saveFeedState}
                      className="relative block h-40 w-full sm:h-32 sm:w-48 shrink-0 overflow-hidden rounded-lg border border-[#EBECF0] bg-[#FAFBFC] transition-transform duration-200 group-hover:border-[#B3D4FF]"
                    >
                      <Image
                        src={post.cover_image}
                        alt={post.title}
                        fill
                        sizes="(max-width: 640px) 100vw, 192px"
                        className="object-cover"
                      />
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
