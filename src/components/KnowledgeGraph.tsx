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
  "Search & RAG": {
    bg: "#E0EFFF",
    text: "#0052CC",
    border: "#B3D4FF",
    dot: "#0052CC",
  },
  "Information Retrieval": {
    bg: "#E3FCEF",
    text: "#00875A",
    border: "#ABF5D1",
    dot: "#00875A",
  },
  "Ranking Algorithm": {
    bg: "#FFEBE6",
    text: "#DE350B",
    border: "#FFBDAD",
    dot: "#DE350B",
  },
  "Data Visualization": {
    bg: "#EAE6FF",
    text: "#5243AA",
    border: "#C0B6F2",
    dot: "#5243AA",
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

export function KnowledgeGraph({ posts }: KnowledgeGraphProps) {
  const router = useRouter();
  const [selectedPostId, setSelectedPostId] = useState<number | null>(posts[0]?.id ?? null);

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

  // 2. PCA 2D Projection
  const pcaPositions = useMemo(() => {
    const rawVectors = postVectors.map((pv) => pv.vector);
    return projectPCA2D(rawVectors, { width: 880, height: 540, padding: 90 });
  }, [postVectors]);

  // 3. Build Flow Nodes & Edges
  const { initialNodes, initialEdges } = useMemo(() => {
    const nodes: Node[] = [];
    const edges: Edge[] = [];

    postVectors.forEach((pv, idx) => {
      const pos = pcaPositions[idx] || { x: 300 + idx * 100, y: 300 };
      const color = getNotionColor(pv.post.category);
      const isSelected = pv.post.id === selectedPostId;

      nodes.push({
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
          background: isSelected ? "#FFFFFF" : "#FAFBFC",
          border: isSelected ? "2px solid #0052CC" : "1px solid #DFE1E6",
          borderRadius: "8px",
          padding: "10px 12px",
          width: 210,
          boxShadow: isSelected
            ? "0 4px 12px rgba(9, 30, 66, 0.15)"
            : "0 1px 3px rgba(9, 30, 66, 0.05)",
          cursor: "pointer",
          transition: "border-color 0.15s ease, box-shadow 0.15s ease",
        },
      });
    });

    for (let i = 0; i < postVectors.length; i++) {
      for (let j = i + 1; j < postVectors.length; j++) {
        const p1 = postVectors[i];
        const p2 = postVectors[j];
        const sim = cosineSimilarity(p1.vector, p2.vector);

        if (sim >= 0.68) {
          const isRelatedToSelected =
            selectedPostId !== null &&
            (p1.post.id === selectedPostId || p2.post.id === selectedPostId);

          edges.push({
            id: `edge-${p1.post.id}-${p2.post.id}`,
            source: `post-${p1.post.id}`,
            target: `post-${p2.post.id}`,
            label: `${(sim * 100).toFixed(0)}%`,
            labelStyle: {
              fontSize: 10,
              fontWeight: 700,
              fill: isRelatedToSelected ? "#0052CC" : "#6B778C",
            },
            labelBgPadding: [4, 2],
            labelBgBorderRadius: 4,
            labelBgStyle: {
              fill: "#FFFFFF",
              stroke: isRelatedToSelected ? "#B3D4FF" : "#DFE1E6",
              strokeWidth: 1,
            },
            style: {
              stroke: isRelatedToSelected ? "#0052CC" : "#C1C7D0",
              strokeWidth: isRelatedToSelected ? 2 : 1,
              strokeDasharray: isRelatedToSelected ? undefined : "3,3",
            },
          });
        }
      }
    }

    return { initialNodes: nodes, initialEdges: edges };
  }, [postVectors, pcaPositions, selectedPostId]);

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [initialNodes, initialEdges, setNodes, setEdges]);

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    const data = node.data as { post?: Post };
    if (data?.post) {
      setSelectedPostId(data.post.id);
    }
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
        onNodeDoubleClick={onNodeDoubleClick}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.3}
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
