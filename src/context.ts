type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null;

export interface ModelRefLike {
  providerID?: string;
  modelID?: string;
  id?: string;
}

/** Model of the most recent assistant message (v2: `message.model.{providerID,id}`, v1: `providerID/modelID` on the message). */
export function lastAssistantModel(
  messages: readonly unknown[] | undefined,
): ModelRefLike | undefined {
  const list = messages ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (!isObj(m)) continue;
    const role = m.role ?? m.type;
    if (role !== "assistant") continue;
    const model = isObj(m.model) ? m.model : m;
    const modelID = model === m ? m.modelID : (model.id ?? model.modelID);
    if (typeof modelID === "string" && modelID)
      return {
        providerID:
          typeof model.providerID === "string" ? model.providerID : undefined,
        modelID,
      };
  }
  return undefined;
}

/** Context window (tokens) for a model reference within a model/provider list; undefined if unknown. */
export function contextLimitFor(
  ref: ModelRefLike | undefined,
  models: readonly unknown[] | undefined,
): number | undefined {
  if (!ref?.modelID) return undefined;
  for (const m of models ?? []) {
    if (!isObj(m)) continue;
    if (m.id !== ref.modelID) continue;
    if (
      ref.providerID &&
      m.providerID !== undefined &&
      m.providerID !== ref.providerID
    )
      continue;
    const limit = isObj(m.limit) ? m.limit.context : undefined;
    if (typeof limit === "number" && Number.isFinite(limit) && limit > 0)
      return limit;
  }
  return undefined;
}
