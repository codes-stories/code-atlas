import { memo } from "react";
import type { SignatureInfo, SignatureParam } from "../../../shared/models";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface SignatureTokensProps {
  readonly signatureInfo?: SignatureInfo | undefined;
  readonly variant?: "compact" | "full";
}

function ParamToken({ param }: { param: SignatureParam }): React.ReactElement {
  return (
    <span className="ca-sig__param">
      <span className="ca-sig__param-name">{param.name}</span>
      {param.type && (
        <>
          <span className="ca-sig__sep">: </span>
          <span className="ca-sig__type">{param.type}</span>
        </>
      )}
    </span>
  );
}

/**
 * Language-independent renderer for a structured function signature.
 *
 * Colour key (VS Code theme tokens with sensible fallbacks):
 * - Parameter names → light blue (`--vscode-symbolIcon-variableForeground` / `#9cdcfe`)
 * - Parameter/return types → teal-green (`--vscode-symbolIcon-classForeground` / `#4ec9b0`)
 * - Return type arrow → amber (`#f9e2af`)
 */
export const SignatureTokens = memo(function SignatureTokens({
  signatureInfo,
  variant = "compact",
}: SignatureTokensProps): React.ReactElement | null {
  if (!signatureInfo) return null;

  const { params, returnTypes } = signatureInfo;
  const visibleParams = variant === "compact" ? params.slice(0, 4) : params;
  const hiddenCount = params.length - visibleParams.length;
  const shownReturns = variant === "compact" ? returnTypes.slice(0, 2) : returnTypes;

  return (
    <div className={`ca-sig ca-sig--${variant}`}>
      <span className="ca-sig__parens">(</span>
      {visibleParams.map((p, idx) => (
        <span key={`${p.name}-${idx}`}>
          <ParamToken param={p} />
          {idx < visibleParams.length - 1 && <span className="ca-sig__comma">, </span>}
        </span>
      ))}
      {hiddenCount > 0 && <span className="ca-sig__ellipsis"> +{hiddenCount}…</span>}
      <span className="ca-sig__parens">)</span>
      {shownReturns.length > 0 && (
        <span className="ca-sig__returns">
          <span className="ca-sig__arrow"> → </span>
          {shownReturns.map((rt, idx) => (
            <span key={`${rt}-${idx}`}>
              <span className="ca-sig__return-type">{rt}</span>
              {idx < shownReturns.length - 1 && <span className="ca-sig__comma">, </span>}
            </span>
          ))}
        </span>
      )}
    </div>
  );
});
