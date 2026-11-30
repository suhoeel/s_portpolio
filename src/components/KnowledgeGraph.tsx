"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  Node,
  Edge,
  BackgroundVariant,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Post } from "@/types";
import { cosineSimilarity, EMBEDDING_DIM, projectPCA2D } from "@/lib/vector";

interface KnowledgeGraphProps {
  posts: Post[];
}

interface ParsedPostVector {
  post: Post;
  vector: number[];
}

const NOTION_COLORS: Record<string, { bg: string; text: string; border: string; dot: string }> = {
  AI: {
    bg: "#E0EFFF",
    text: "#0052CC",
    border: "#B3D4FF",
    dot: "#0052CC",
  },
  "Spring Boot": {
    bg: "#E3FCEF",
    text: "#00875A",
    border: "#ABF5D1",
    dot: "#00875A",
  },
  DB: {
    bg: "#EAE6FF",
    text: "#5243AA",
    border: "#C0B6F2",
    dot: "#5243AA",
  },
  Android: {
    bg: "#FFEBE6",
    text: "#DE350B",
    border: "#FFBDAD",
    dot: "#DE350B",
  },
  알고리즘: {
    bg: "#FFF0B3",
    text: "#974F0C",
    border: "#FFE380",
    dot: "#FF991F",
  },
  default: {
    bg: "#F4F5F7",
    text: "#42526E",
    border: "#DFE1E6",
    dot: "#42526E",
  },
};

function getNotionColor(category: string) {
  return NOTION_COLORS[category] || NOTION_COLORS.default;
}

/**
 * Spread nodes apart so 210x90 cards never overlap or clump in the center,
 * while preserving their relative PCA semantic positions.
 */
function spreadPositions(
  coords: { x: number; y: number }[],
  minDx = 290,
  minDy = 150,
  iterations = 40
): { x: number; y: number }[] {
  const pts = coords.map((c) => ({ ...c }));
  const n = pts.length;
  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = pts[j].x - pts[i].x;
        const dy = pts[j].y - pts[i].y;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (absX < minDx && absY < minDy) {
          const overlapX = minDx - absX;
          const overlapY = minDy - absY;
          if (overlapX < overlapY) {
            const push = (overlapX / 2 + 2) * (dx >= 0 ? 1 : -1);
            pts[i].x -= push;
            pts[j].x += push;
          } else {
            const push = (overlapY / 2 + 2) * (dy >= 0 ? 1 : -1);
            pts[i].y -= push;
            pts[j].y += push;
          }
        }
      }
    }
  }
  return pts;
}

const SIMILARITY_THRESHOLD = 0.82;
const MAX_NEIGHBORS_PER_NODE = 2;

export function KnowledgeGraph({ posts }: KnowledgeGraphProps) {
  const router = useRouter();
  const [selectedPostId, setSelectedPostId] = useState<number | null>(null);

  // 1. Load 768-dim pgvector embeddings from DB
  const postVectors = useMemo<ParsedPostVector[]>(() => {
    return posts.map((p) => {
      let vec: number[] = [];
      if (Array.isArray(p.embedding) && p.embedding.length === EMBEDDING_DIM) {
        vec = p.embedding;
      } else if (typeof p.embedding === "string" && p.embedding.trim().startsWith("[")) {
        try {
          const arr = JSON.parse(p.embedding);
          if (Array.isArray(arr) && arr.length === EMBEDDING_DIM) {
            vec = arr;
          }
        } catch {
          vec = [];
        }
      }

      if (vec.length !== EMBEDDING_DIM) {
        vec = new Array(EMBEDDING_DIM).fill(0);
      }

      return { post: p, vector: vec };
    });
  }, [posts]);

  // 2. Wide PCA 2D projection + collision-free spreading (computed only when posts change)
  const layoutPositions = useMemo(() => {
    const rawVectors = postVectors.map((pv) => pv.vector);
    const projected = projectPCA2D(rawVectors, { width: 1500, height: 950, padding: 100 });
    return spreadPositions(projected);
  }, [postVectors]);

  // 3. Sparse top-K high-similarity edges (no N:M hairball)
  const edgePairs = useMemo(() => {
    const n = postVectors.length;
    const neighbors: { j: number; sim: number }[][] = Array.from({ length: n }, () => []);

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const sim = cosineSimilarity(postVectors[i].vector, postVectors[j].vector);
        if (sim >= SIMILARITY_THRESHOLD) {
          neighbors[i].push({ j, sim });
        }
      }
      neighbors[i].sort((a, b) => b.sim - a.sim);
    }

    const seen = new Set<string>();
    const result: { i: number; j: number; sim: number }[] = [];

    for (let i = 0; i < n; i++) {
      for (const nb of neighbors[i].slice(0, MAX_NEIGHBORS_PER_NODE)) {
        const a = Math.min(i, nb.j);
        const b = Math.max(i, nb.j);
        const key = `${a}-${b}`;
        if (!seen.has(key)) {
          seen.add(key);
          result.push({ i: a, j: b, sim: nb.sim });
        }
      }
    }

    return result;
  }, [postVectors]);

  // 4. Initial nodes (positions stay stable across clicks)
  const initialNodes = useMemo<Node[]>(() => {
    return postVectors.map((pv, idx) => {
      const pos = layoutPositions[idx] || { x: 300 + idx * 100, y: 300 };
      const color = getNotionColor(pv.post.category);

      return {
        id: `post-${pv.post.id}`,
        position: pos,
        data: {
          post: pv.post,
          label: (
            <div className="flex flex-col text-left">
              <div className="mb-1.5 flex items-center justify-between gap-1">
                <span
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold"
                  style={{ backgroundColor: color.bg, color: color.text }}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color.dot }} />
                  {pv.post.category}
                </span>
              </div>
              <h3 className="text-[13px] font-semibold leading-snug text-[#172B4D] line-clamp-2">
                {pv.post.title}
              </h3>
            </div>
          ),
        },
        style: {
          background: "#FAFBFC",
          border: "1px solid #DFE1E6",
          borderRadius: "8px",
          padding: "10px 12px",
          width: 210,
          boxShadow: "0 1px 3px rgba(9, 30, 66, 0.05)",
          cursor: "pointer",
          transition: "border-color 0.15s ease, box-shadow 0.15s ease",
        },
      };
    });
  }, [postVectors, layoutPositions]);

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Reset node positions only when the underlying posts change
  useEffect(() => {
    setNodes(initialNodes);
  }, [initialNodes, setNodes]);

  // Update node highlight styles without resetting positions
  useEffect(() => {
    setNodes((prev) =>
      prev.map((node) => {
        const post = (node.data as { post?: Post })?.post;
        const isSelected = post?.id === selectedPostId;
        return {
          ...node,
          style: {
            ...node.style,
            background: isSelected ? "#FFFFFF" : "#FAFBFC",
            border: isSelected ? "2px solid #0052CC" : "1px solid #DFE1E6",
            boxShadow: isSelected
              ? "0 4px 12px rgba(9, 30, 66, 0.15)"
              : "0 1px 3px rgba(9, 30, 66, 0.05)",
          },
        };
      })
    );
  }, [selectedPostId, setNodes]);

  // Update edges: show similarity percentage label ONLY when connected to the clicked node
  useEffect(() => {
    const nextEdges: Edge[] = edgePairs.map(({ i, j, sim }) => {
      const p1 = postVectors[i];
      const p2 = postVectors[j];
      const isRelatedToSelected =
        selectedPostId !== null &&
        (p1.post.id === selectedPostId || p2.post.id === selectedPostId);

      return {
        id: `edge-${p1.post.id}-${p2.post.id}`,
        source: `post-${p1.post.id}`,
        target: `post-${p2.post.id}`,
        label: isRelatedToSelected ? `${(sim * 100).toFixed(0)}%` : undefined,
        labelStyle: isRelatedToSelected
          ? {
              fontSize: 11,
              fontWeight: 700,
              fill: "#0052CC",
            }
          : undefined,
        labelBgPadding: [5, 2],
        labelBgBorderRadius: 4,
        labelBgStyle: isRelatedToSelected
          ? {
              fill: "#FFFFFF",
              stroke: "#B3D4FF",
              strokeWidth: 1,
            }
          : undefined,
        style: {
          stroke: isRelatedToSelected ? "#0052CC" : "#D0D5DD",
          strokeWidth: isRelatedToSelected ? 2 : 1.2,
          strokeDasharray: isRelatedToSelected ? undefined : "4,4",
          opacity: selectedPostId !== null && !isRelatedToSelected ? 0.35 : 1,
        },
      };
    });

    setEdges(nextEdges);
  }, [edgePairs, postVectors, selectedPostId, setEdges]);

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    const data = node.data as { post?: Post };
    if (data?.post) {
      setSelectedPostId((prev) => (prev === data.post!.id ? null : data.post!.id));
    }
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedPostId(null);
  }, []);

  const onNodeDoubleClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      const data = node.data as { post?: Post };
      if (data?.post) {
        router.push(`/blog/${data.post.slug}`);
      }
    },
    [router]
  );

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#FFFFFF] text-[#172B4D]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        onNodeDoubleClick={onNodeDoubleClick}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.25}
        maxZoom={1.8}
        className="h-full w-full"
      >
        <Background color="#EBECF0" gap={20} size={1} variant={BackgroundVariant.Dots} />
        <Controls
          showInteractive={false}
          className="!rounded-lg !border !border-[#DFE1E6] !shadow-none !left-4 !bottom-4 !bg-white"
        />
        <MiniMap
          nodeColor={(node) => {
            const data = node.data as { post?: Post };
            return data?.post ? getNotionColor(data.post.category).border : "#EBECF0";
          }}
          className="!rounded-lg !border !border-[#DFE1E6] !bg-white !bottom-4 !right-4"
        />
      </ReactFlow>
    </div>
  );
}
