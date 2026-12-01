"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Maximize2, Minus, Plus } from "lucide-react";
import type { Post } from "@/types";
import { cosineSimilarity, EMBEDDING_DIM } from "@/lib/vector";

interface KnowledgeGraphProps {
  posts: Post[];
}

interface GraphNode {
  id: string;
  kind: "hub" | "tag" | "post";
  label: string;
  category: string;
  post?: Post;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  color: string;
  glow: string;
}

interface GraphEdge {
  source: string;
  target: string;
  kind: "category" | "tag" | "semantic";
  similarity?: number;
  restLength: number;
  stiffness: number;
}

const CATEGORY_PALETTE: Record<string, { color: string; glow: string }> = {
  AI: { color: "#2563EB", glow: "rgba(37, 99, 235, 0.28)" },
  "Spring Boot": { color: "#059669", glow: "rgba(5, 150, 105, 0.28)" },
  DB: { color: "#7C3AED", glow: "rgba(124, 58, 237, 0.28)" },
  Android: { color: "#EA580C", glow: "rgba(234, 88, 12, 0.28)" },
  알고리즘: { color: "#D97706", glow: "rgba(217, 119, 6, 0.28)" },
  DevOps: { color: "#0891B2", glow: "rgba(8, 145, 178, 0.28)" },
  기타: { color: "#475569", glow: "rgba(71, 85, 105, 0.24)" },
  default: { color: "#64748B", glow: "rgba(100, 116, 139, 0.24)" },
};

const TAG_PALETTE = { color: "#0284C7", glow: "rgba(2, 132, 199, 0.22)" };

function getPalette(category: string) {
  return CATEGORY_PALETTE[category] || CATEGORY_PALETTE.default;
}

const SIMILARITY_THRESHOLD = 0.84;
const MAX_SEMANTIC_NEIGHBORS = 2;
const MAX_SHARED_TAGS = 14;
const GENERIC_TAGS = new Set(["architecture", "trend", "performance"]);

export function KnowledgeGraph({ posts }: KnowledgeGraphProps) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const selectedRef = useRef<string | null>(null);
  const hoveredRef = useRef<string | null>(null);
  selectedRef.current = selectedNodeId;
  hoveredRef.current = hoveredNodeId;

  const cameraRef = useRef({ x: 0, y: 0, scale: 1 });

  // Build 3-tier graph: Category Hubs + Shared Tech Tag Entities + Posts + pgvector Semantic Links
  const { initialNodes, edges, nodeMap, neighborMap } = useMemo(() => {
    const parsed = posts.map((p) => {
      let vec: number[] = [];
      if (Array.isArray(p.embedding) && p.embedding.length === EMBEDDING_DIM) {
        vec = p.embedding;
      } else if (typeof p.embedding === "string" && p.embedding.trim().startsWith("[")) {
        try {
          const arr = JSON.parse(p.embedding);
          if (Array.isArray(arr) && arr.length === EMBEDDING_DIM) vec = arr;
        } catch {
          vec = [];
        }
      }
      if (vec.length !== EMBEDDING_DIM) vec = new Array(EMBEDDING_DIM).fill(0);
      return { post: p, vector: vec };
    });

    const categories = [...new Set(posts.map((p) => p.category))];
    const categoryLowerSet = new Set(categories.map((c) => c.toLowerCase()));
    const nodes: GraphNode[] = [];
    const graphEdges: GraphEdge[] = [];

    // 1. Category Hub Nodes arranged in an outer ring
    const hubRadiusLayout = 340;
    const hubCoords = new Map<string, { x: number; y: number }>();
    categories.forEach((cat, idx) => {
      const angle = (idx / Math.max(categories.length, 1)) * Math.PI * 2 - Math.PI / 2;
      const hx = Math.cos(angle) * hubRadiusLayout;
      const hy = Math.sin(angle) * hubRadiusLayout;
      hubCoords.set(cat, { x: hx, y: hy });
      const pal = getPalette(cat);

      nodes.push({
        id: `hub-${cat}`,
        kind: "hub",
        label: cat,
        category: cat,
        x: hx,
        y: hy,
        vx: 0,
        vy: 0,
        radius: 18,
        mass: 4.0,
        color: pal.color,
        glow: pal.glow,
      });
    });

    // 2. Select top shared non-category tech tags (>= 2 posts) as intermediate Knowledge Graph entity nodes
    const tagCounts = new Map<string, number>();
    for (const p of posts) {
      for (const t of p.tags) {
        const lower = t.toLowerCase();
        if (!categoryLowerSet.has(lower) && !GENERIC_TAGS.has(lower)) {
          tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
        }
      }
    }
    const sharedTags = [...tagCounts.entries()]
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_SHARED_TAGS);

    const selectedTagSet = new Set(sharedTags.map(([tag]) => tag));
    const tagRadiusLayout = 145;
    sharedTags.forEach(([tag, count], idx) => {
      const angle = (idx / Math.max(sharedTags.length, 1)) * Math.PI * 2;
      nodes.push({
        id: `tag-${tag}`,
        kind: "tag",
        label: `#${tag}`,
        category: tag,
        x: Math.cos(angle) * tagRadiusLayout,
        y: Math.sin(angle) * tagRadiusLayout,
        vx: 0,
        vy: 0,
        radius: 9.5 + Math.min(count, 8) * 0.45,
        mass: 2.0,
        color: TAG_PALETTE.color,
        glow: TAG_PALETTE.glow,
      });
    });

    // 3. Compute high-similarity pgvector semantic pairs
    const n = parsed.length;
    const semNeighbors: { j: number; sim: number }[][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const sim = cosineSimilarity(parsed[i].vector, parsed[j].vector);
        if (sim >= SIMILARITY_THRESHOLD) {
          semNeighbors[i].push({ j, sim });
        }
      }
      semNeighbors[i].sort((a, b) => b.sim - a.sim);
    }

    const seenPairs = new Set<string>();
    const semanticPairs: { i: number; j: number; sim: number }[] = [];
    const degree = new Array<number>(n).fill(1);

    for (let i = 0; i < n; i++) {
      for (const nb of semNeighbors[i].slice(0, MAX_SEMANTIC_NEIGHBORS)) {
        const a = Math.min(i, nb.j);
        const b = Math.max(i, nb.j);
        const key = `${a}-${b}`;
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          semanticPairs.push({ i: a, j: b, sim: nb.sim });
          degree[a] += 1;
          degree[b] += 1;
        }
      }
    }

    // 4. Create Post nodes & connect to Category Hub + top shared Tech Tags
    const catCounters = new Map<string, number>();
    const catTotals = new Map<string, number>();
    for (const p of posts) {
      catTotals.set(p.category, (catTotals.get(p.category) ?? 0) + 1);
    }

    parsed.forEach(({ post }, idx) => {
      const hub = hubCoords.get(post.category) ?? { x: 0, y: 0 };
      const countIdx = catCounters.get(post.category) ?? 0;
      catCounters.set(post.category, countIdx + 1);
      const total = catTotals.get(post.category) ?? 1;

      const baseAngle = Math.atan2(hub.y, hub.x);
      const spreadAngle = baseAngle + (countIdx - (total - 1) / 2) * 0.42;
      const dist = 130 + (countIdx % 3) * 42;
      const pal = getPalette(post.category);

      const postId = `post-${post.id}`;

      const linkedTags = post.tags.filter((t) => selectedTagSet.has(t));

      nodes.push({
        id: postId,
        kind: "post",
        label: post.title,
        category: post.category,
        post,
        x: hub.x + Math.cos(spreadAngle) * dist,
        y: hub.y + Math.sin(spreadAngle) * dist,
        vx: 0,
        vy: 0,
        radius: 6.5 + Math.min(degree[idx] + linkedTags.length, 5) * 1.1,
        mass: 1,
        color: pal.color,
        glow: pal.glow,
      });

      graphEdges.push({
        source: `hub-${post.category}`,
        target: postId,
        kind: "category",
        restLength: 135,
        stiffness: 0.032,
      });

      for (const tag of linkedTags) {
        graphEdges.push({
          source: postId,
          target: `tag-${tag}`,
          kind: "tag",
          restLength: 185,
          stiffness: 0.012,
        });
      }
    });

    for (const { i, j, sim } of semanticPairs) {
      graphEdges.push({
        source: `post-${parsed[i].post.id}`,
        target: `post-${parsed[j].post.id}`,
        kind: "semantic",
        similarity: sim,
        restLength: 195,
        stiffness: 0.011,
      });
    }

    const nMap = new Map<string, GraphNode>();
    nodes.forEach((node) => nMap.set(node.id, node));

    const adjMap = new Map<string, Set<string>>();
    nodes.forEach((node) => adjMap.set(node.id, new Set()));
    for (const e of graphEdges) {
      adjMap.get(e.source)?.add(e.target);
      adjMap.get(e.target)?.add(e.source);
    }

    return {
      initialNodes: nodes,
      edges: graphEdges,
      nodeMap: nMap,
      neighborMap: adjMap,
    };
  }, [posts]);

  const nodesRef = useRef<GraphNode[]>(initialNodes);
  const nodeMapRef = useRef<Map<string, GraphNode>>(nodeMap);

  useEffect(() => {
    nodesRef.current = initialNodes.map((n) => ({ ...n }));
    const m = new Map<string, GraphNode>();
    nodesRef.current.forEach((n) => m.set(n.id, n));
    nodeMapRef.current = m;
  }, [initialNodes]);

  const dragRef = useRef<{
    type: "node" | "pan" | null;
    nodeId?: string;
    startX: number;
    startY: number;
    moved: boolean;
  }>({ type: null, startX: 0, startY: 0, moved: false });

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);
  const wasPinchingRef = useRef(false);

  const screenToWorld = useCallback((sx: number, sy: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const cam = cameraRef.current;
    return {
      x: (sx - cx - cam.x) / cam.scale,
      y: (sy - cy - cam.y) / cam.scale,
    };
  }, []);

  const findNodeAt = useCallback((wx: number, wy: number): GraphNode | null => {
    const list = nodesRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const node = list[i];
      const hitRadius = node.radius + 14 / Math.max(cameraRef.current.scale, 0.5);
      const dx = wx - node.x;
      const dy = wy - node.y;
      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        return node;
      }
    }
    return null;
  }, []);

  const resetCamera = useCallback(() => {
    const container = containerRef.current;
    const w = container?.clientWidth ?? 1200;
    const h = container?.clientHeight ?? 700;
    const fitScale = Math.min(0.95, Math.max(0.42, Math.min(w, h) / 1080));
    cameraRef.current = { x: 0, y: 0, scale: fitScale };
  }, []);

  // Main physics + Canvas 60fps loop
  useEffect(() => {
    resetCamera();
    let rafId = 0;
    let time = 0;

    const stepPhysics = () => {
      const list = nodesRef.current;
      const map = nodeMapRef.current;
      const n = list.length;
      time += 0.016;

      for (let i = 0; i < n; i++) {
        const a = list[i];
        a.vx += -a.x * 0.00045;
        a.vy += -a.y * 0.00045;

        const phase = i * 1.7;
        a.vx += Math.sin(time * 0.85 + phase) * 0.011;
        a.vy += Math.cos(time * 0.75 + phase) * 0.011;

        for (let j = i + 1; j < n; j++) {
          const b = list[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let distSq = dx * dx + dy * dy;
          if (distSq < 1) {
            dx = (Math.random() - 0.5) * 2;
            dy = (Math.random() - 0.5) * 2;
            distSq = 4;
          }
          const dist = Math.sqrt(distSq);
          const repulsionStrength =
            a.kind === "hub" && b.kind === "hub"
              ? 5200
              : a.kind === "tag" && b.kind === "tag"
              ? 2400
              : 1550;
          const force = repulsionStrength / distSq;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;

          a.vx -= fx / a.mass;
          a.vy -= fy / a.mass;
          b.vx += fx / b.mass;
          b.vy += fy / b.mass;
        }
      }

      for (const edge of edges) {
        const a = map.get(edge.source);
        const b = map.get(edge.target);
        if (!a || !b) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const displacement = dist - edge.restLength;
        const force = displacement * edge.stiffness;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        a.vx += fx / a.mass;
        a.vy += fy / a.mass;
        b.vx -= fx / b.mass;
        b.vy -= fy / b.mass;
      }

      const draggedId = dragRef.current.type === "node" ? dragRef.current.nodeId : null;
      for (const node of list) {
        if (node.id === draggedId) {
          node.vx = 0;
          node.vy = 0;
          continue;
        }
        node.vx *= 0.87;
        node.vy *= 0.87;
        node.x += node.vx;
        node.y += node.vy;
      }
    };

    const render = () => {
      stepPhysics();

      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (canvas && container) {
        const dpr = window.devicePixelRatio || 1;
        const width = container.clientWidth;
        const height = container.clientHeight;

        if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
          canvas.width = Math.floor(width * dpr);
          canvas.height = Math.floor(height * dpr);
        }

        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, width, height);

          const cam = cameraRef.current;
          const cx = width / 2 + cam.x;
          const cy = height / 2 + cam.y;

          ctx.fillStyle = "#F8FAFC";
          ctx.fillRect(0, 0, width, height);

          const gridSpacing = 28 * cam.scale;
          if (gridSpacing >= 12) {
            ctx.fillStyle = "#E2E8F0";
            const startX = ((cx % gridSpacing) + gridSpacing) % gridSpacing;
            const startY = ((cy % gridSpacing) + gridSpacing) % gridSpacing;
            for (let gx = startX; gx < width; gx += gridSpacing) {
              for (let gy = startY; gy < height; gy += gridSpacing) {
                ctx.beginPath();
                ctx.arc(gx, gy, 1, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }

          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(cam.scale, cam.scale);

          const activeId = hoveredRef.current ?? selectedRef.current;
          const activeNeighbors = activeId ? neighborMap.get(activeId) : null;
          const map = nodeMapRef.current;

          // Draw edges
          for (const edge of edges) {
            const a = map.get(edge.source);
            const b = map.get(edge.target);
            if (!a || !b) continue;

            const isConnected =
              activeId !== null && (edge.source === activeId || edge.target === activeId);
            const dimmed = activeId !== null && !isConnected;

            ctx.save();
            ctx.beginPath();

            if (edge.kind === "semantic") {
              const mx = (a.x + b.x) / 2;
              const my = (a.y + b.y) / 2;
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const curveX = mx - dy * 0.14;
              const curveY = my + dx * 0.14;
              ctx.moveTo(a.x, a.y);
              ctx.quadraticCurveTo(curveX, curveY, b.x, b.y);
              ctx.setLineDash(isConnected ? [] : [4, 4]);
              ctx.strokeStyle = isConnected ? "#2563EB" : "#CBD5E1";
              ctx.lineWidth = isConnected ? 2 : 1.0;
              ctx.globalAlpha = dimmed ? 0.14 : isConnected ? 0.95 : 0.55;
              ctx.stroke();

              // Show similarity % ONLY when clicked/selected
              if (
                selectedRef.current !== null &&
                (edge.source === selectedRef.current || edge.target === selectedRef.current) &&
                typeof edge.similarity === "number"
              ) {
                const lx = (a.x + 2 * curveX + b.x) / 4;
                const ly = (a.y + 2 * curveY + b.y) / 4;
                const label = `${Math.round(edge.similarity * 100)}%`;

                ctx.setLineDash([]);
                ctx.globalAlpha = 1;
                ctx.font = "700 10px Pretendard, system-ui, sans-serif";
                const tw = ctx.measureText(label).width;
                const bw = tw + 10;
                const bh = 18;

                ctx.fillStyle = "#FFFFFF";
                ctx.strokeStyle = "#93C5FD";
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.roundRect(lx - bw / 2, ly - bh / 2, bw, bh, 5);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = "#1D4ED8";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(label, lx, ly + 0.5);
              }
            } else if (edge.kind === "tag") {
              // Tech entity bridge edge
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.strokeStyle = isConnected ? "#0284C7" : "#BAE6FD";
              ctx.lineWidth = isConnected ? 1.8 : 0.9;
              ctx.globalAlpha = dimmed ? 0.12 : isConnected ? 0.9 : 0.6;
              ctx.stroke();
            } else {
              // Category spoke edge
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.strokeStyle = isConnected ? a.color : "#CBD5E1";
              ctx.lineWidth = isConnected ? 1.8 : 1.05;
              ctx.globalAlpha = dimmed ? 0.14 : isConnected ? 0.85 : 0.5;
              ctx.stroke();
            }
            ctx.restore();
          }

          // Draw nodes (posts -> tags -> hubs)
          const kindOrder = { post: 0, tag: 1, hub: 2 };
          const sortedNodes = [...nodesRef.current].sort(
            (a, b) => kindOrder[a.kind] - kindOrder[b.kind]
          );

          for (const node of sortedNodes) {
            const isActive = node.id === activeId;
            const isNeighbor = activeNeighbors?.has(node.id) ?? false;
            const dimmed = activeId !== null && !isActive && !isNeighbor;

            ctx.save();
            ctx.globalAlpha = dimmed ? 0.22 : 1;

            if (isActive || node.kind === "hub" || node.kind === "tag") {
              ctx.beginPath();
              ctx.arc(node.x, node.y, node.radius + (isActive ? 9 : 5), 0, Math.PI * 2);
              ctx.fillStyle = node.glow;
              ctx.fill();
            }

            if (node.kind === "tag") {
              // Distinct diamond/ring style for shared Tech Tag entity nodes
              ctx.beginPath();
              ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
              ctx.fillStyle = isActive ? node.color : "#F0F9FF";
              ctx.fill();
              ctx.lineWidth = isActive ? 2.5 : 1.8;
              ctx.strokeStyle = node.color;
              ctx.stroke();

              ctx.font = isActive
                ? "700 11px Pretendard, system-ui, sans-serif"
                : "600 10.5px Pretendard, system-ui, sans-serif";
              ctx.textAlign = "center";
              ctx.textBaseline = "top";
              ctx.fillStyle = isActive ? "#0369A1" : "#0284C7";
              ctx.fillText(node.label, node.x, node.y + node.radius + 5);
            } else if (node.kind === "hub") {
              ctx.beginPath();
              ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
              ctx.fillStyle = node.color;
              ctx.fill();
              ctx.lineWidth = 2.5;
              ctx.strokeStyle = "#FFFFFF";
              ctx.stroke();

              ctx.font = "700 12px Pretendard, system-ui, sans-serif";
              ctx.textAlign = "center";
              ctx.textBaseline = "top";
              ctx.fillStyle = "#0F172A";
              ctx.fillText(node.label, node.x, node.y + node.radius + 6);
            } else {
              ctx.beginPath();
              ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
              ctx.fillStyle = isActive ? node.color : "#FFFFFF";
              ctx.fill();
              ctx.lineWidth = isActive ? 2.5 : 2;
              ctx.strokeStyle = node.color;
              ctx.stroke();

              const showLabel = isActive || isNeighbor || cam.scale >= 0.78;
              if (showLabel) {
                const maxLen = isActive ? 34 : 18;
                const text =
                  node.label.length > maxLen ? `${node.label.slice(0, maxLen)}…` : node.label;
                ctx.font = isActive
                  ? "700 11.5px Pretendard, system-ui, sans-serif"
                  : "500 10.5px Pretendard, system-ui, sans-serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "top";

                if (isActive) {
                  const tw = ctx.measureText(text).width;
                  ctx.fillStyle = "rgba(255,255,255,0.92)";
                  ctx.beginPath();
                  ctx.roundRect(node.x - tw / 2 - 5, node.y + node.radius + 4, tw + 10, 17, 4);
                  ctx.fill();
                }

                ctx.fillStyle = isActive ? "#0F172A" : "#475569";
                ctx.fillText(text, node.x, node.y + node.radius + 6);
              }
            }

            ctx.restore();
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [edges, neighborMap, resetCamera]);

  // Pointer & Wheel Handlers (supports mobile pinch-to-zoom + touch drag)
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: sx, y: sy });

    if (activePointersRef.current.size === 2) {
      const pts = [...activePointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2 - rect.width / 2;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.height / 2;
      pinchRef.current = { dist, midX, midY };
      wasPinchingRef.current = true;
      dragRef.current = { type: null, startX: 0, startY: 0, moved: true };
      return;
    }

    if (activePointersRef.current.size === 1) {
      wasPinchingRef.current = false;
      const { x: wx, y: wy } = screenToWorld(sx, sy);
      const hit = findNodeAt(wx, wy);

      if (hit) {
        dragRef.current = {
          type: "node",
          nodeId: hit.id,
          startX: sx,
          startY: sy,
          moved: false,
        };
      } else {
        dragRef.current = {
          type: "pan",
          startX: e.clientX - cameraRef.current.x,
          startY: e.clientY - cameraRef.current.y,
          moved: false,
        };
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: sx, y: sy });
    }

    if (activePointersRef.current.size === 2 && pinchRef.current) {
      const pts = [...activePointersRef.current.values()];
      const newDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const newMidX = (pts[0].x + pts[1].x) / 2 - rect.width / 2;
      const newMidY = (pts[0].y + pts[1].y) / 2 - rect.height / 2;

      const cam = cameraRef.current;
      const ratio = newDist / pinchRef.current.dist;
      const nextScale = Math.min(2.4, Math.max(0.3, cam.scale * ratio));
      const scaleRatio = nextScale / cam.scale;

      cam.x = newMidX - (pinchRef.current.midX - cam.x) * scaleRatio;
      cam.y = newMidY - (pinchRef.current.midY - cam.y) * scaleRatio;
      cam.scale = nextScale;

      pinchRef.current = { dist: newDist, midX: newMidX, midY: newMidY };
      return;
    }

    if (dragRef.current.type === "node" && dragRef.current.nodeId) {
      const distMoved = Math.hypot(sx - dragRef.current.startX, sy - dragRef.current.startY);
      if (distMoved > 4) dragRef.current.moved = true;
      const { x: wx, y: wy } = screenToWorld(sx, sy);
      const node = nodeMapRef.current.get(dragRef.current.nodeId);
      if (node) {
        node.x = wx;
        node.y = wy;
        node.vx = 0;
        node.vy = 0;
      }
      return;
    }

    if (dragRef.current.type === "pan") {
      dragRef.current.moved = true;
      cameraRef.current.x = e.clientX - dragRef.current.startX;
      cameraRef.current.y = e.clientY - dragRef.current.startY;
      return;
    }

    const { x: wx, y: wy } = screenToWorld(sx, sy);
    const hit = findNodeAt(wx, wy);
    const nextHover = hit?.id ?? null;
    if (nextHover !== hoveredRef.current) {
      setHoveredNodeId(nextHover);
    }
    e.currentTarget.style.cursor = hit ? "pointer" : "grab";
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);

    if (activePointersRef.current.size < 2) {
      pinchRef.current = null;
    }

    if (activePointersRef.current.size === 1) {
      const remaining = [...activePointersRef.current.values()][0];
      const rect = e.currentTarget.getBoundingClientRect();
      dragRef.current = {
        type: "pan",
        startX: rect.left + remaining.x - cameraRef.current.x,
        startY: rect.top + remaining.y - cameraRef.current.y,
        moved: true,
      };
      return;
    }

    const drag = dragRef.current;
    if (!drag.moved && !wasPinchingRef.current) {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const { x: wx, y: wy } = screenToWorld(sx, sy);
      const hit = findNodeAt(wx, wy);
      if (hit) {
        setSelectedNodeId((prev) => (prev === hit.id ? null : hit.id));
      } else {
        setSelectedNodeId(null);
      }
    }
    dragRef.current = { type: null, startX: 0, startY: 0, moved: false };
    if (activePointersRef.current.size === 0) {
      wasPinchingRef.current = false;
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const { x: wx, y: wy } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const hit = findNodeAt(wx, wy);
    if (hit?.kind === "post" && hit.post) {
      router.push(`/blog/${hit.post.slug}`);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left - rect.width / 2;
    const sy = e.clientY - rect.top - rect.height / 2;
    const cam = cameraRef.current;
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextScale = Math.min(2.4, Math.max(0.3, cam.scale * factor));
    const ratio = nextScale / cam.scale;
    cam.x = sx - (sx - cam.x) * ratio;
    cam.y = sy - (sy - cam.y) * ratio;
    cam.scale = nextScale;
  };

  const selectedPost = useMemo(() => {
    if (!selectedNodeId) return null;
    const node = nodeMap.get(selectedNodeId);
    return node?.kind === "post" ? node.post ?? null : null;
  }, [selectedNodeId, nodeMap]);

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#F8FAFC] select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        className="h-full w-full touch-none"
      />

      {/* Minimal Zoom Controls */}
      <div className="absolute bottom-4 left-4 flex flex-col overflow-hidden rounded-lg border border-[#E2E8F0] bg-white/90 shadow-sm backdrop-blur">
        <button
          onClick={() => {
            cameraRef.current.scale = Math.min(2.4, cameraRef.current.scale * 1.18);
          }}
          className="p-2 text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          title="확대"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          onClick={() => {
            cameraRef.current.scale = Math.max(0.3, cameraRef.current.scale * 0.85);
          }}
          className="border-t border-[#E2E8F0] p-2 text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          title="축소"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          onClick={resetCamera}
          className="border-t border-[#E2E8F0] p-2 text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          title="화면 맞추기"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>

      {/* Subtle Floating Action Pill only when a post node is clicked */}
      {selectedPost && (
        <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[#CBD5E1] bg-white/95 px-4 py-2 shadow-lg backdrop-blur">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: getPalette(selectedPost.category).color }}
          />
          <span className="max-w-[240px] truncate text-xs font-semibold text-[#0F172A] sm:max-w-sm">
            {selectedPost.title}
          </span>
          <Link
            href={`/blog/${selectedPost.slug}`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#2563EB] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#1D4ED8] transition-colors"
          >
            <span>글 읽기</span>
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      )}
    </div>
  );
}
