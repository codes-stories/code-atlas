import { memo } from "react";
import { Handle, Position } from "reactflow";
import type { NodeProps } from "reactflow";
import type { ComplexityMetrics, SignatureInfo, SourceLocation } from "../../../shared/models";
import { SignatureTokens } from "./SignatureTokens";

// ---------------------------------------------------------------------------
// Shared node data shape
// ---------------------------------------------------------------------------

export interface AtlasNodeData {
  label: string;
  signature: string;
  signatureInfo?: SignatureInfo;
  module: string;
  language: string;
  kind: string;
  complexity: ComplexityMetrics;
  isFocal: boolean;
  loc: SourceLocation;
  /** Tentacle highlight state: dimmed when unrelated to the hovered node. */
  dimmed?: boolean;
  hovered?: boolean;
  connected?: boolean;
}

// ---------------------------------------------------------------------------
// Shared handles — all node types expose the same connection points
// ---------------------------------------------------------------------------

function NodeHandles(): React.ReactElement {
  return (
    <>
      <Handle id="target-left" type="target" position={Position.Left} className="ca-node__handle ca-node__handle--target" />
      <Handle id="source-right" type="source" position={Position.Right} className="ca-node__handle ca-node__handle--source" />
      <Handle id="target-top" type="target" position={Position.Top} className="ca-node__handle ca-node__handle--target" />
      <Handle id="source-bottom" type="source" position={Position.Bottom} className="ca-node__handle ca-node__handle--source" />
    </>
  );
}

function cardClasses(modifier: string, selected: boolean, data: AtlasNodeData): string {
  return [
    "ca-node",
    modifier,
    selected ? "ca-node--selected" : "",
    data.isFocal ? "ca-node--focal" : "",
    data.hovered ? "ca-node--hovered" : "",
    data.connected ? "ca-node--connected" : "",
    data.dimmed ? "ca-node--dimmed" : "",
  ].filter(Boolean).join(" ");
}

// ---------------------------------------------------------------------------
// FunctionNode — default for function/method symbols
// ---------------------------------------------------------------------------

export const FunctionNode = memo(({ data, selected }: NodeProps<AtlasNodeData>): React.ReactElement => {
  const arityBadge =
    data.signatureInfo ? data.signatureInfo.params.length : undefined;

  return (
    <div className={cardClasses("ca-node--function", selected, data)} aria-label={`Function: ${data.label}`}>
      <NodeHandles />
      <div className="ca-node__header">
        <span className="ca-node__kind-icon" aria-hidden="true">ƒ</span>
        <span className="ca-node__label" title={data.signature}>{data.label}</span>
        {arityBadge !== undefined && (
          <span className="ca-node__arity" title="Arity (parameter count)">/{arityBadge}</span>
        )}
      </div>
      <SignatureTokens signatureInfo={data.signatureInfo} />
      <div className="ca-node__meta">
        <span className="ca-node__module" title={data.module}>{data.module || data.language}</span>
        <span className="ca-node__complexity" title={`Cyclomatic complexity: ${data.complexity.cyclomatic} • LOC: ${data.complexity.loc}`}>
          cc:{data.complexity.cyclomatic}
        </span>
      </div>
    </div>
  );
});
FunctionNode.displayName = "FunctionNode";

// ---------------------------------------------------------------------------
// ModuleNode — top-level module / namespace
// ---------------------------------------------------------------------------

export const ModuleNode = memo(({ data, selected }: NodeProps<AtlasNodeData>): React.ReactElement => {
  return (
    <div className={cardClasses("ca-node--module", selected, data)} aria-label={`Module: ${data.label}`}>
      <NodeHandles />
      <div className="ca-node__header">
        <span className="ca-node__kind-icon" aria-hidden="true">◈</span>
        <span className="ca-node__label">{data.label}</span>
      </div>
      <div className="ca-node__meta">
        <span className="ca-node__lang-badge">{data.language}</span>
        <span className="ca-node__module">module</span>
      </div>
    </div>
  );
});
ModuleNode.displayName = "ModuleNode";

// ---------------------------------------------------------------------------
// GenServerNode — OTP gen_server / actor process
// ---------------------------------------------------------------------------

export const GenServerNode = memo(({ data, selected }: NodeProps<AtlasNodeData>): React.ReactElement => {
  return (
    <div className={cardClasses("ca-node--genserver", selected, data)} aria-label={`GenServer: ${data.label}`}>
      <NodeHandles />
      <div className="ca-node__header">
        <span className="ca-node__kind-icon" aria-hidden="true">⚙</span>
        <span className="ca-node__label">{data.label}</span>
      </div>
      <div className="ca-node__meta">
        <span className="ca-node__kind-badge">gen_server</span>
        <span className="ca-node__module">{data.module}</span>
      </div>
    </div>
  );
});
GenServerNode.displayName = "GenServerNode";

// ---------------------------------------------------------------------------
// nodeTypes map — passed directly to <ReactFlow nodeTypes={…} />
// ---------------------------------------------------------------------------

export const NODE_TYPES = {
  functionNode:  FunctionNode,
  moduleNode:    ModuleNode,
  genServerNode: GenServerNode,
} as const;
