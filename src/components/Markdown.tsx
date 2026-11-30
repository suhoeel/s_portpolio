import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeSlug from "rehype-slug";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import { cn } from "@/lib/utils";

function normalizeKoreanBold(markdown: string): string {
  return markdown
    .split(/(```[\s\S]*?```)/g)
    .map((part, idx) =>
      idx % 2 === 1
        ? part
        : part.replace(/\*\*([^\n*]+?["'`)\]}.,!?:;>])\*\*([0-9A-Za-z가-힣]+)/g, "**$1$2**")
    )
    .join("");
}

export function Markdown({ content, className }: { content: string; className?: string }) {
  const normalized = normalizeKoreanBold(content);
  return (
    <div
      className={cn(
        "article prose prose-gray max-w-none prose-headings:font-bold prose-headings:text-[#191f28] prose-a:text-[#3182f6] prose-a:no-underline hover:prose-a:underline prose-strong:text-[#191f28] prose-li:my-1",
        className
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeSlug, rehypeHighlight, rehypeKatex]}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
