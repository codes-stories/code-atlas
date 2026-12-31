import { useCallback, useMemo, useRef, useEffect, useState } from "react";
import ReactFlow, {
  Background,
  BackgroundVariant,
  MiniMap,
  Controls,
  useNodesState,
  useEdgesState,
  useReactFlow,
  addEdge,
  type Connection,
  type Edge,
  type Node,
  type NodeMouseHandler,
  type EdgeMouseHandler,
  ReactFlowProvider,
} from "reactflow";
import "reactflow/dist/style.css";

import { GraphLayoutEngine } from "../graph/GraphLayoutEngine";
import { NODE_TYPES }        from "../graph/AtlasNodes";
import { EDGE_TYPES }        from "../graph/AtlasEdges";
import { computeTentacles }  from "../graph/tentacles";
import { GraphToolbar }      from "./GraphToolbar";
import { SearchPanel }       from "./SearchPanel";
import { StatusBar }         from "./StatusBar";
import {
  useAtlasStore,
  selectGraph,
  selectFocalNodeId,
  selectLayout,
  selectTentaclesEnabled,
  selectTentacleDepth,
} from "../store/store";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_RENDER_NODES = 500;

// ---------------------------------------------------------------------------
// GraphLayoutEngine singleton — stateless, safe to share
// ---------------------------------------------------------------------------

const layoutEngine = new GraphLayoutEngine();

// ---------------------------------------------------------------------------
// GraphViewInner — must be inside <ReactFlowProvider>
// ---------------------------------------------------------------------------

function GraphViewInner(): React.ReactElement {
  const graph       = useAtlasStore(selectGraph);
  const focalNodeId = useAtlasStore(selectFocalNodeId);
  const layout      = useAtlasStore(selectLayout);
  const tentaclesEnabled = useAtlasStore(selectTentaclesEnabled);
  const tentacleDepth = useAtlasStore(selectTentacleDepth);

  const requestNodeDetails = useAtlasStore((s) => s.requestNodeDetails);
  const requestEdgeDetails = useAtlasStore((s) => s.requestEdgeDetails);
  const { fitView } = useReactFlow();

  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [pinnedNodeId, setPinnedNodeId] = useState<string | null>(null);

  const activeTentacleRoot =
    tentaclesEnabled ? (hoveredNodeId ?? pinnedNodeId) : null;

  const neighbourhood = useMemo(() => {
    if (!graph || !activeTentacleRoot) return null;
    if (!graph.nodes[activeTentacleRoot]) return null;
    return computeTentacles(graph, activeTentacleRoot, tentacleDepth);
  }, [graph, activeTentacleRoot, tentacleDepth]);

  // --------------------------------------------------------------------------
  // Derived layout — recomputed whenever the graph snapshot or layout changes
  // --------------------------------------------------------------------------

  const { initialNodes, initialEdges } = useMemo(() => {
    if (!graph) return { initialNodes: [], initialEdges: [] };
    const { nodes, edges } = layoutEngine.layout(graph, layout, focalNodeId, MAX_RENDER_NODES);
    return { initialNodes: nodes, initialEdges: edges };
  }, [graph, layout, focalNodeId]);

  // --------------------------------------------------------------------------
  // React Flow state
  // --------------------------------------------------------------------------

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // Sync when layout or graph changes
  const layoutKey = useRef<string>("");
  useEffect(() => {
    const key = `${graph?.id ?? ""}:${layout}:${focalNodeId ?? ""}`;
    if (key !== layoutKey.current) {
      layoutKey.current = key;
      setNodes(initialNodes);
      setEdges(initialEdges);
      if (graph && layout !== "dagre") {
        setTimeout(() => fitView({ duration: 450, padding: 0.15 }), 40);
      }
    }
  }, [initialNodes, initialEdges, graph, layout, focalNodeId, setNodes, setEdges, fitView]);

  // Decorate nodes & edges with tentacle highlight / dimming (client-side, instant).
  useEffect(() => {
    setNodes((curr) =>
      curr.map((n) => ({
        ...n,
        data: {
          ...n.data,
          hovered: n.id === activeTentacleRoot,
          connected: Boolean(neighbourhood && n.id !== activeTentacleRoot && neighbourhood.nodeIds.has(n.id)),
          dimmed: Boolean(neighbourhood && !neighbourhood.nodeIds.has(n.id)),
        },
      })),
    );
    setEdges((curr) =>
      curr.map((e) => {
        const dir = neighbourhood?.edgeDirs.get(e.id);
        return {
          ...e,
          data: {
            ...e.data,
            tentacle: Boolean(neighbourhood && dir),
            tentacleDirection: dir,
            dimmed: Boolean(neighbourhood && !dir),
          },
        };
      }),
    );
  }, [neighbourhood, activeTentacleRoot, setNodes, setEdges]);

  // --------------------------------------------------------------------------
  // Interaction handlers
  // --------------------------------------------------------------------------

  const onNodeMouseEnter: NodeMouseHandler = useCallback((_event, node) => {
    setHoveredNodeId(node.id);
  }, []);

  const onNodeMouseLeave: NodeMouseHandler = useCallback(() => {
    setHoveredNodeId(null);
  }, []);

  const onPaneClick = useCallback(() => {
    setPinnedNodeId(null);
    setHoveredNodeId(null);
  }, []);

  const onNodeClick: NodeMouseHandler = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      setPinnedNodeId((prev) => (prev === node.id ? null : node.id));
      requestNodeDetails(node.id);
    },
    [requestNodeDetails],
  );

  const onEdgeClick: EdgeMouseHandler = useCallback(
    (_event: React.MouseEvent, edge: Edge) => {
      requestEdgeDetails(edge.id);
    },
    [requestEdgeDetails],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((eds) => addEdge(connection, eds));
    },
    [setEdges],
  );

  // --------------------------------------------------------------------------
  // Large-graph warning & empty state
  // --------------------------------------------------------------------------

  const totalNodeCount = graph ? Object.keys(graph.nodes).length : 0;
  const showLargeGraphWarning = totalNodeCount > MAX_RENDER_NODES && !focalNodeId;

  if (!graph) {
    return (
      <div className="ca-graph ca-graph--empty" role="main" aria-label="Graph canvas">
        <span>No graph data available.</span>
      </div>
    );
  }

  const legend = activeTentacleRoot ? graph.nodes[activeTentacleRoot] : null;

  // --------------------------------------------------------------------------
  // Full canvas
  // --------------------------------------------------------------------------

  return (
    <div className="ca-graph" role="main" aria-label="Code relationship graph">
      <GraphToolbar />

      <SearchPanel />

      <div className="ca-graph__body">
        <div className="ca-graph__canvas">
          {showLargeGraphWarning && (
            <div
              role="status"
              aria-live="polite"
              style={{
                position: "absolute",
                top: 8,
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 10,
                background: "var(--vscode-editorWarning-foreground, #e2b13c)",
                color: "var(--vscode-editor-background, #1e1e1e)",
                padding: "6px 16px",
                borderRadius: 4,
                fontSize: 12,
                fontWeight: 600,
                pointerEvents: "none",
                whiteSpace: "nowrap",
                boxShadow: "0 2px 8px rgba(0,0,0,0.4)",
              }}
            >
              {`Large graph: showing top ${MAX_RENDER_NODES} nodes. Use "Show Code Atlas for Symbol" to focus on a specific symbol.`}
            </div>
          )}

          {legend && neighbourhood && (
            <div className="ca-tentacle-legend" role="status">
              <span className="ca-tentacle-legend__title">
                {hoveredNodeId ? "Hovering" : "Pinned"}: <strong>{legend.displayName}</strong>
              </span>
              <span className="ca-tentacle-legend__chip ca-tentacle-legend__chip--out">
                → {countDirection(neighbourhood.edgeDirs, "out")} outgoing
              </span>
              <span className="ca-tentacle-legend__chip ca-tentacle-legend__chip--in">
                ← {countDirection(neighbourhood.edgeDirs, "in")} incoming
              </span>
            </div>
          )}

          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={onNodeClick}
            onEdgeClick={onEdgeClick}
            onNodeMouseEnter={onNodeMouseEnter}
            onNodeMouseLeave={onNodeMouseLeave}
            onPaneClick={onPaneClick}
            fitView
            fitViewOptions={{ padding: 0.12 }}
            minZoom={0.05}
            maxZoom={3}
            deleteKeyCode={null}
            attributionPosition="bottom-right"
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={18}
              size={1}
              color="var(--ca-border)"
            />
            <MiniMap
              nodeColor={minimapNodeColor}
              nodeStrokeWidth={2}
              zoomable
              pannable
              style={{ bottom: 48 }}
            />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      </div>

      <StatusBar />
    </div>
  );
}

function countDirection(map: ReadonlyMap<string, "out" | "in">, dir: "out" | "in"): number {
  let count = 0;
  for (const v of map.values()) if (v === dir) count++;
  return count;
}

// ---------------------------------------------------------------------------
// GraphView — wraps inner component in ReactFlowProvider
// ---------------------------------------------------------------------------

export function GraphView(): React.ReactElement {
  return (
    <ReactFlowProvider>
      <GraphViewInner />
    </ReactFlowProvider>
  );
}

// ---------------------------------------------------------------------------
// Minimap helpers
// ---------------------------------------------------------------------------

function minimapNodeColor(node: Node): string {
  switch (node.type) {
    case "moduleNode":    return "#1e4a6e";
    case "genServerNode": return "#3a1e5c";
    default:              return "#2a2a4e";
  }
}
