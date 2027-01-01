import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  Folder,
  FolderOpen,
  GitFork,
  Loader2,
  MessageSquareText,
  Package,
  RotateCcw,
  Search,
  ShieldAlert,
  User,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../api.ts';
import type {
  GraphEdge,
  GraphNode,
  QueryFocusScope,
  RepoGraphResponse,
} from '../types.ts';

interface TreeGraphViewProps {
  repoId: string;
  onInspectFile: (filePath: string, startLine?: number, endLine?: number) => void;
  onAskNode: (question: string, focus: QueryFocusScope) => void;
}

const ROLE_ORDER: Record<GraphNode['role'], number> = {
  entry_point: 0,
  service: 1,
  config: 2,
  manifest: 3,
  docs: 4,
  dependency: 5,
  module: 6,
  symbol: 7,
};

const ROLE_LABEL: Record<GraphNode['role'], string> = {
  entry_point: 'Entry point',
  service: 'Service',
  config: 'Config',
  manifest: 'Manifest',
  docs: 'Docs / ADR',
  dependency: 'Package',
  module: 'Module',
  symbol: 'Symbol',
};

type EdgeFilterKey = 'imports' | 'docs_ref' | 'depends_on';

export function TreeGraphView({ repoId, onInspectFile, onAskNode }: TreeGraphViewProps) {
  const [graph, setGraph] = useState<RepoGraphResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'tree' | 'graph'>('graph');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showPackages, setShowPackages] = useState(true);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [nodeSearch, setNodeSearch] = useState('');
  const [edgeFilters, setEdgeFilters] = useState<Record<EdgeFilterKey, boolean>>({
    imports: true,
    docs_ref: true,
    depends_on: true,
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getGraph(repoId)
      .then((res) => {
        if (cancelled) return;
        setGraph(res);
        // Auto-expand repo and top-level folders
        const initial = new Set<string>();
        for (const n of res.nodes) {
          if (n.kind === 'repo' || (n.kind === 'folder' && !n.path?.includes('/'))) {
            initial.add(n.id);
          }
        }
        setExpanded(initial);
        const firstEntry = res.nodes.find((n) => n.kind === 'file' && n.role === 'entry_point');
        setSelectedId(firstEntry?.id ?? res.nodes.find((n) => n.kind === 'file')?.id ?? res.nodes[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to build repository graph.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [repoId]);

  const nodesById = useMemo(() => {
    const map = new Map<string, GraphNode>();
    graph?.nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [graph]);

  const searchTerm = nodeSearch.trim().toLowerCase();

  const matchesSearch = useMemo(() => {
    return (node: GraphNode) => {
      if (!searchTerm) return true;
      return (
        node.label.toLowerCase().includes(searchTerm) ||
        (node.path?.toLowerCase().includes(searchTerm) ?? false) ||
        (node.topContributor?.toLowerCase().includes(searchTerm) ?? false)
      );
    };
  }, [searchTerm]);

  const isEdgeEnabled = useMemo(() => {
    return (kind: GraphEdge['kind']) => {
      if (kind === 'imports') return edgeFilters.imports;
      if (kind === 'docs_ref') return edgeFilters.docs_ref;
      if (kind === 'depends_on') return edgeFilters.depends_on;
      return false;
    };
  }, [edgeFilters]);

  const activeNonContainEdges = useMemo(() => {
    if (!graph) return [] as GraphEdge[];
    return graph.edges.filter((e) => e.kind !== 'contains' && isEdgeEnabled(e.kind));
  }, [graph, isEdgeEnabled]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, GraphNode[]>();
    if (!graph) return map;
    const rawChildren = new Map<string, GraphNode[]>();
    for (const n of graph.nodes) {
      if (!n.parentId) continue;
      if (onlyFlagged && n.securityCount === 0 && !n.busFactorOne && n.kind !== 'folder') continue;
      const list = rawChildren.get(n.parentId) ?? [];
      list.push(n);
      rawChildren.set(n.parentId, list);
    }

    const subtreeHasMatch = (node: GraphNode): boolean => {
      if (!searchTerm) return true;
      if (matchesSearch(node)) return true;
      const kids = rawChildren.get(node.id) ?? [];
      return kids.some(subtreeHasMatch);
    };

    for (const [parentId, list] of rawChildren.entries()) {
      const filtered = searchTerm ? list.filter(subtreeHasMatch) : list;
      if (filtered.length === 0) continue;
      filtered.sort((a, b) => {
        const kindRank = { repo: 0, folder: 1, file: 2, symbol: 3, package: 4 };
        return kindRank[a.kind] - kindRank[b.kind] || a.label.localeCompare(b.label);
      });
      map.set(parentId, filtered);
    }
    return map;
  }, [graph, onlyFlagged, searchTerm, matchesSearch]);

  const selectedNode = selectedId ? nodesById.get(selectedId) ?? null : null;

  const selectedEdges = useMemo(() => {
    if (!selectedNode) return { inbound: [] as GraphEdge[], outbound: [] as GraphEdge[] };
    return {
      inbound: activeNonContainEdges.filter((e) => e.target === selectedNode.id),
      outbound: activeNonContainEdges.filter((e) => e.source === selectedNode.id),
    };
  }, [activeNonContainEdges, selectedNode]);

  // 2-hop transitive blast radius (undirected adjacency over enabled relationship edges)
  const blastRadius = useMemo(() => {
    const hop1 = new Set<string>();
    const hop2 = new Set<string>();
    if (!selectedId) return { hop1, hop2 };

    const adj = new Map<string, Set<string>>();
    for (const e of activeNonContainEdges) {
      if (!adj.has(e.source)) adj.set(e.source, new Set());
      if (!adj.has(e.target)) adj.set(e.target, new Set());
      adj.get(e.source)!.add(e.target);
      adj.get(e.target)!.add(e.source);
    }

    const direct = adj.get(selectedId);
    if (direct) {
      for (const id of direct) {
        if (id !== selectedId) hop1.add(id);
      }
    }

    for (const id of hop1) {
      const second = adj.get(id);
      if (!second) continue;
      for (const nId of second) {
        if (nId !== selectedId && !hop1.has(nId)) {
          hop2.add(nId);
        }
      }
    }

    return { hop1, hop2 };
  }, [activeNonContainEdges, selectedId]);

  // Layered SVG coordinates for Visual Dependency Graph
  const svgLayout = useMemo(() => {
    if (!graph) return null;
    const cols: Array<{ title: string; roles: GraphNode['role'][] }> = [
      { title: 'Entry points & routes', roles: ['entry_point'] },
      { title: 'Services & logic', roles: ['service'] },
      { title: 'Config & manifests', roles: ['config', 'manifest'] },
      { title: 'Docs & ADRs', roles: ['docs'] },
      ...(showPackages ? [{ title: 'Packages', roles: ['dependency'] as GraphNode['role'][] }] : []),
    ];

    const colWidth = 230;
    const colGap = 54;
    const nodeW = 200;
    const nodeH = 54;
    const rowGap = 16;
    const padX = 24;
    const padY = 48;

    const positions = new Map<string, { x: number; y: number; w: number; h: number }>();
    const columnHeaders: Array<{ title: string; x: number; count: number }> = [];
    let maxRows = 1;

    cols.forEach((col, cIdx) => {
      const items = graph.nodes
        .filter((n) => (n.kind === 'file' || (showPackages && n.kind === 'package')) && col.roles.includes(n.role))
        .filter((n) => !onlyFlagged || n.securityCount > 0 || n.busFactorOne)
        .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || b.securityCount - a.securityCount || a.label.localeCompare(b.label))
        .slice(0, 14);

      const x = padX + cIdx * (colWidth + colGap);
      columnHeaders.push({ title: col.title, x, count: items.length });
      maxRows = Math.max(maxRows, items.length);

      items.forEach((node, rIdx) => {
        const y = padY + rIdx * (nodeH + rowGap);
        positions.set(node.id, { x, y, w: nodeW, h: nodeH });
      });
    });

    const visibleEdges = activeNonContainEdges.filter(
      (e) => positions.has(e.source) && positions.has(e.target)
    );
    const width = padX * 2 + cols.length * colWidth + Math.max(0, cols.length - 1) * colGap;
    const height = Math.max(380, padY + maxRows * (nodeH + rowGap) + 32);

    return { positions, visibleEdges, columnHeaders, width, height };
  }, [graph, showPackages, onlyFlagged, activeNonContainEdges]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderTreeRows = (nodeId: string, depth: number): React.ReactNode => {
    const node = nodesById.get(nodeId);
    if (!node) return null;
    const kids = childrenByParent.get(nodeId) ?? [];
    const isExpanded = searchTerm ? true : expanded.has(nodeId);
    const isSelected = selectedId === nodeId;
    const isMatch = searchTerm ? matchesSearch(node) : false;
    const isHop1 = blastRadius.hop1.has(nodeId);
    const isHop2 = blastRadius.hop2.has(nodeId);
    const hasKids = kids.length > 0;

    return (
      <React.Fragment key={node.id}>
        <div
          onClick={() => {
            setSelectedId(node.id);
            if (hasKids) toggleExpand(node.id);
          }}
          style={{ paddingLeft: `${12 + depth * 18}px` }}
          className={`flex items-center justify-between gap-2 pr-3 py-2 cursor-pointer text-[12.5px] transition-colors border-b border-slate-100/70 dark:border-slate-800/50 ${
            isSelected
              ? 'bg-brand-50/80 dark:bg-brand-950/40 text-brand-900 dark:text-brand-200'
              : isMatch
              ? 'bg-amber-50/70 dark:bg-amber-950/30 text-slate-900 dark:text-white'
              : isHop1
              ? 'bg-brand-50/30 dark:bg-brand-950/20 text-slate-800 dark:text-slate-200'
              : isHop2
              ? 'bg-indigo-50/25 dark:bg-indigo-950/15 text-slate-700 dark:text-slate-300'
              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {hasKids ? (
              isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              )
            ) : (
              <span className="w-3.5 shrink-0" />
            )}

            {node.kind === 'folder' || node.kind === 'repo' ? (
              isExpanded ? (
                <FolderOpen className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )
            ) : node.kind === 'file' ? (
              <FileCode2 className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
            ) : (
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 w-3.5 text-center shrink-0">ƒ</span>
            )}

            <span className={`font-mono truncate ${node.kind === 'folder' || node.kind === 'repo' || isMatch ? 'font-medium' : ''}`}>
              {node.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-[11px] tabular-nums">
            {isHop1 && <span className="text-brand-600 dark:text-brand-400 font-mono">1-hop</span>}
            {isHop2 && <span className="text-indigo-500 dark:text-indigo-400 font-mono">2-hop</span>}
            {node.securityCount > 0 && (
              <span className="text-amber-700 dark:text-amber-400 font-medium">
                {node.securityCount} flag{node.securityCount > 1 ? 's' : ''}
              </span>
            )}
            {node.busFactorOne && node.kind === 'file' && (
              <span className="text-slate-500 dark:text-slate-400">BF-1</span>
            )}
            {node.lineCount > 0 && (
              <span className="text-slate-500 dark:text-slate-400 font-mono">{node.lineCount}L</span>
            )}
          </div>
        </div>
        {hasKids && isExpanded && kids.map((child) => renderTreeRows(child.id, depth + 1))}
      </React.Fragment>
    );
  };

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        Building repository tree &amp; dependency graph...
      </div>
    );
  }

  if (error || !graph) {
    return (
      <div className="p-6 text-sm text-rose-600 dark:text-rose-400">
        {error ?? 'Unable to load repository graph.'}
      </div>
    );
  }

  const rootNode = graph.nodes.find((n) => n.kind === 'repo');

  return (
    <div className="flex flex-col h-full min-h-0 px-6 py-5">
      <div className="max-w-[1400px] w-full mx-auto flex flex-col flex-1 min-h-0 space-y-4">
        {/* Header & controls */}
        <div className="shrink-0 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              How everything works
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {graph.stats.fileCount} files · {graph.stats.symbolCount} symbols · {graph.stats.importEdgeCount} import edges · {graph.stats.packageCount} dependencies · {graph.stats.securityFlaggedFiles} security-flagged · {graph.stats.busFactorOneFiles} bus-factor-1
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={showPackages}
                onChange={(e) => setShowPackages(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Packages
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyFlagged}
                onChange={(e) => setOnlyFlagged(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Only flagged
            </label>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setViewMode('graph')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'graph'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Dependency graph
              </button>
              <button
                type="button"
                onClick={() => setViewMode('tree')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'tree'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Hierarchy tree
              </button>
            </div>
          </div>
        </div>

        {/* Search, edge filters, and zoom toolbar */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-xs">
          <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
            <div className="relative flex items-center min-w-[200px] max-w-xs flex-1">
              <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={nodeSearch}
                onChange={(e) => setNodeSearch(e.target.value)}
                placeholder="Filter nodes by file, symbol, or owner..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-400">
              <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={edgeFilters.imports}
                  onChange={(e) =>
                    setEdgeFilters((prev) => ({ ...prev, imports: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-brand-600"
                />
                <span className="inline-block w-3 h-[2px] bg-brand-500" />
                imports
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={edgeFilters.docs_ref}
                  onChange={(e) =>
                    setEdgeFilters((prev) => ({ ...prev, docs_ref: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-brand-600"
                />
                <span className="inline-block w-3 border-t-2 border-dashed border-slate-400" />
                docs_ref
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={edgeFilters.depends_on}
                  onChange={(e) =>
                    setEdgeFilters((prev) => ({ ...prev, depends_on: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-brand-600"
                />
                <span className="inline-block w-3 h-[2px] bg-amber-500" />
                depends_on
              </label>
            </div>
          </div>

          {viewMode === 'graph' && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                aria-label="Zoom out"
                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] tabular-nums w-10 text-center text-slate-600 dark:text-slate-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
                aria-label="Zoom in"
                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Reset zoom"
                title="Reset zoom"
                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Main Split: Visualization + Selected Node Context */}
        <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-8 min-h-[360px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-auto">
            {viewMode === 'tree' ? (
              <div>{rootNode && renderTreeRows(rootNode.id, 0)}</div>
            ) : (
              svgLayout && (
                <div className="p-2 min-w-max">
                  <svg
                    width={Math.round(svgLayout.width * zoom)}
                    height={Math.round(svgLayout.height * zoom)}
                    viewBox={`0 0 ${svgLayout.width} ${svgLayout.height}`}
                    className="select-none"
                    role="img"
                    aria-label="Repository dependency and architecture graph"
                  >
                    <defs>
                      <marker
                        id="arrow-blue"
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" fill="#2563EB" />
                      </marker>
                      <marker
                        id="arrow-indigo"
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="5.5"
                        markerHeight="5.5"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" fill="#6366F1" />
                      </marker>
                      <marker
                        id="arrow-muted"
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="5"
                        markerHeight="5"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 0 L 10 5 L 0 10 z" fill="#94A3B8" />
                      </marker>
                    </defs>

                    {/* Column headers */}
                    {svgLayout.columnHeaders.map((col) => (
                      <text
                        key={col.title}
                        x={col.x}
                        y={28}
                        className="fill-slate-500 dark:fill-slate-400 text-[11px] font-medium"
                      >
                        {col.title} ({col.count})
                      </text>
                    ))}

                    {/* Edges */}
                    {svgLayout.visibleEdges.map((edge) => {
                      const from = svgLayout.positions.get(edge.source);
                      const to = svgLayout.positions.get(edge.target);
                      if (!from || !to) return null;

                      const isHop1Edge =
                        selectedId === edge.source || selectedId === edge.target;
                      const isHop2Edge =
                        !isHop1Edge &&
                        ((blastRadius.hop1.has(edge.source) && blastRadius.hop2.has(edge.target)) ||
                          (blastRadius.hop2.has(edge.source) && blastRadius.hop1.has(edge.target)));

                      const x1 = from.x <= to.x ? from.x + from.w : from.x;
                      const y1 = from.y + from.h / 2;
                      const x2 = from.x <= to.x ? to.x : to.x + to.w;
                      const y2 = to.y + to.h / 2;
                      const midX = (x1 + x2) / 2;
                      const d =
                        from.x === to.x
                          ? `M ${from.x + from.w} ${y1} C ${from.x + from.w + 26} ${y1}, ${to.x + to.w + 26} ${y2}, ${to.x + to.w} ${y2}`
                          : `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;

                      const baseStroke =
                        edge.kind === 'depends_on'
                          ? '#F59E0B'
                          : edge.kind === 'docs_ref'
                          ? '#94A3B8'
                          : '#CBD5E1';

                      return (
                        <path
                          key={edge.id}
                          d={d}
                          fill="none"
                          stroke={
                            isHop1Edge
                              ? '#2563EB'
                              : isHop2Edge
                              ? '#6366F1'
                              : baseStroke
                          }
                          strokeWidth={isHop1Edge ? 2 : isHop2Edge ? 1.5 : 1.15}
                          strokeDasharray={
                            edge.kind === 'docs_ref' ? '4 4' : isHop2Edge ? '5 3' : undefined
                          }
                          opacity={selectedId && !isHop1Edge && !isHop2Edge ? 0.18 : 0.9}
                          markerEnd={
                            isHop1Edge
                              ? 'url(#arrow-blue)'
                              : isHop2Edge
                              ? 'url(#arrow-indigo)'
                              : 'url(#arrow-muted)'
                          }
                        />
                      );
                    })}

                    {/* Nodes */}
                    {Array.from(svgLayout.positions.entries()).map(([id, pos]) => {
                      const node = nodesById.get(id);
                      if (!node) return null;
                      const isSelected = id === selectedId;
                      const isHop1 = blastRadius.hop1.has(id);
                      const isHop2 = blastRadius.hop2.has(id);
                      const isSearchMatch = !searchTerm || matchesSearch(node);
                      const hasSec = node.securityCount > 0;
                      const stroke = isSelected
                        ? '#2563EB'
                        : isHop1
                        ? '#60A5FA'
                        : isHop2
                        ? '#818CF8'
                        : hasSec
                        ? '#D97706'
                        : '#CBD5E1';
                      const dimNode = searchTerm ? !isSearchMatch : Boolean(selectedId && !isSelected && !isHop1 && !isHop2);

                      return (
                        <g
                          key={id}
                          transform={`translate(${pos.x}, ${pos.y})`}
                          onClick={() => setSelectedId(id)}
                          className="cursor-pointer"
                          opacity={dimNode ? 0.35 : 1}
                        >
                          <rect
                            width={pos.w}
                            height={pos.h}
                            rx={8}
                            fill={
                              isSelected
                                ? '#EFF6FF'
                                : searchTerm && isSearchMatch
                                ? '#FFFBEB'
                                : '#FFFFFF'
                            }
                            stroke={stroke}
                            strokeWidth={isSelected ? 2 : isHop1 || isHop2 ? 1.5 : 1}
                            strokeDasharray={isHop2 && !isSelected ? '4 2' : undefined}
                            className={
                              isSelected
                                ? 'dark:fill-brand-950/70'
                                : searchTerm && isSearchMatch
                                ? 'dark:fill-amber-950/40'
                                : 'dark:fill-slate-900'
                            }
                          />
                          <text
                            x={11}
                            y={22}
                            className="fill-slate-900 dark:fill-slate-100 text-[12px] font-mono font-medium"
                          >
                            {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                          </text>
                          <text
                            x={11}
                            y={40}
                            className="fill-slate-500 dark:fill-slate-400 text-[10.5px]"
                          >
                            {node.kind === 'package'
                              ? `${node.ecosystem} · ${node.versionSpec ?? ''}`
                              : `${node.lineCount}L · ${node.inCount} in / ${node.outCount} out`}
                          </text>
                          {hasSec && (
                            <text
                              x={pos.w - 10}
                              y={40}
                              textAnchor="end"
                              className="fill-amber-700 dark:fill-amber-400 text-[10px] font-semibold"
                            >
                              {node.securityCount}!
                            </text>
                          )}
                          {!hasSec && node.busFactorOne && node.kind === 'file' && (
                            <text
                              x={pos.w - 10}
                              y={40}
                              textAnchor="end"
                              className="fill-slate-400 text-[10px] font-mono"
                            >
                              BF-1
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )
            )}
          </div>

          {/* Right Node Inspector & RAG Handoff */}
          <div className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col gap-4 overflow-y-auto">
            {selectedNode ? (
              <>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {ROLE_LABEL[selectedNode.role]}
                    {selectedNode.language ? ` · ${selectedNode.language}` : ''}
                    {selectedNode.ecosystem ? ` · ${selectedNode.ecosystem}` : ''}
                  </div>
                  <h2 className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white break-all">
                    {selectedNode.label}
                  </h2>
                  {selectedNode.path && (
                    <div className="mt-0.5 font-mono text-[11.5px] text-slate-500 dark:text-slate-400 break-all">
                      {selectedNode.path}
                      {selectedNode.startLine ? `:${selectedNode.startLine}-${selectedNode.endLine}` : ''}
                    </div>
                  )}
                </div>

                {/* Metadata summary */}
                <div className="grid grid-cols-2 gap-3 py-3 border-y border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Size / Chunks</div>
                    <div className="mt-0.5 font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                      {selectedNode.lineCount} lines · {selectedNode.chunkCount} chunks
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Graph links</div>
                    <div className="mt-0.5 font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                      {selectedNode.inCount} in / {selectedNode.outCount} out
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-500 dark:text-slate-400">Blast radius</div>
                    <div className="mt-0.5 font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                      <span className="text-brand-600 dark:text-brand-400">{blastRadius.hop1.size} direct (1-hop)</span>
                      {' · '}
                      <span className="text-indigo-600 dark:text-indigo-400">{blastRadius.hop2.size} transitive (2-hop)</span>
                    </div>
                  </div>
                  {selectedNode.topContributor && (
                    <div className="col-span-2 flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <User className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                      <span className="truncate">
                        Owner: {selectedNode.topContributor}
                        {selectedNode.busFactorOne ? ' (Bus factor 1)' : ''}
                      </span>
                    </div>
                  )}
                  {selectedNode.securityCount > 0 && (
                    <div className="col-span-2 flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      {selectedNode.securityCount} security or version conflict flag
                      {selectedNode.securityCount > 1 ? 's' : ''} attached
                    </div>
                  )}
                </div>

                {/* Node-scoped RAG actions */}
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      const q =
                        selectedNode.kind === 'package'
                          ? `What breaks if we upgrade or patch ${selectedNode.label}, and are there version conflicts or advisories?`
                          : selectedNode.kind === 'symbol'
                          ? `Explain how ${selectedNode.label} works in ${selectedNode.path} and cite exact lines.`
                          : `Explain the role of ${selectedNode.path || selectedNode.label}, its dependencies, who maintains it, and any security risks.`;
                      onAskNode(q, {
                        filePath: selectedNode.path,
                        symbolName: selectedNode.kind === 'symbol' ? selectedNode.label : undefined,
                        nodeLabel: selectedNode.label,
                      });
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-brand-600 hover:bg-brand-700 rounded-lg transition-colors"
                  >
                    <MessageSquareText className="w-3.5 h-3.5" />
                    Ask RAG about this node
                  </button>
                  {selectedNode.path && (
                    <button
                      type="button"
                      onClick={() =>
                        onInspectFile(
                          selectedNode.path!,
                          selectedNode.startLine,
                          selectedNode.endLine
                        )
                      }
                      className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open source file
                    </button>
                  )}
                </div>

                {/* Connected Edges */}
                {selectedEdges.inbound.length > 0 && (
                  <div>
                    <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <GitFork className="w-3.5 h-3.5" />
                      Imported / referenced by ({selectedEdges.inbound.length})
                    </h3>
                    <div className="space-y-1">
                      {selectedEdges.inbound.map((e) => {
                        const src = nodesById.get(e.source);
                        if (!src) return null;
                        return (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => setSelectedId(src.id)}
                            className="w-full text-left px-2.5 py-1.5 rounded-md font-mono text-[11.5px] bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 truncate"
                          >
                            {src.path ?? src.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedEdges.outbound.length > 0 && (
                  <div>
                    <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5" />
                      Depends on / imports ({selectedEdges.outbound.length})
                    </h3>
                    <div className="space-y-1">
                      {selectedEdges.outbound.map((e) => {
                        const tgt = nodesById.get(e.target);
                        if (!tgt) return null;
                        return (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => setSelectedId(tgt.id)}
                            className="w-full text-left px-2.5 py-1.5 rounded-md font-mono text-[11.5px] bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 truncate"
                          >
                            {tgt.path ?? `${tgt.label} (${tgt.versionSpec ?? tgt.ecosystem})`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-sm text-slate-500">
                Select any node in the tree or graph to inspect dependencies, owner, security flags, and launch node-scoped Q&amp;A.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
