import { nullable, optional } from "./protocol-fields";
import type { Methods } from "./rpc-methods";
import type { QuotaLimit } from "#src/shared/rpc";
import { isDefined } from "#src/shared/optional";
import { isObject } from "./rpc-requests";

type QuotaWindow = QuotaLimit["windows"][number];
type LimitsResponse = Methods["account/rateLimits/read"][1];
const NO_MATCH = -1;
const windowKinds = ["primary", "secondary"] as const;

const numberField = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  return nullable();
};

const textField = (value: unknown): string | null => {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return nullable();
};

const readWindow = (kind: QuotaWindow["kind"], value: unknown): QuotaWindow | undefined => {
  if (isObject(value) && typeof value.usedPercent === "number" && Number.isFinite(value.usedPercent)) {
    return {
      kind,
      resetsAt: numberField(value.resetsAt),
      usedPercent: value.usedPercent,
      windowDurationMins: numberField(value.windowDurationMins),
    };
  }
  return optional();
};

const readLimit = (value: Readonly<Record<string, unknown>>, key?: string): QuotaLimit => ({
  id: key ?? textField(value.limitId) ?? "codex",
  name: textField(value.limitName),
  windows: windowKinds.map((kind) => readWindow(kind, value[kind])).filter((window) => isDefined(window)),
});

const quotaLimits = (result: LimitsResponse): QuotaLimit[] => {
  const limits: QuotaLimit[] = [];
  for (const [id, snapshot] of Object.entries(result.rateLimitsByLimitId ?? {})) {
    if (isObject(snapshot)) {
      limits.push(readLimit(snapshot, id));
    }
  }
  if (limits.length > 0) {
    return limits;
  }
  if (isObject(result.rateLimits)) {
    return [readLimit(result.rateLimits)];
  }
  throw new Error("Codex returned an invalid quota response.");
};

const quotaUpdate = (params: Readonly<Record<string, unknown>>): QuotaLimit | undefined => {
  if (isObject(params.rateLimits)) {
    return readLimit(params.rateLimits);
  }
  return optional();
};

const mergeQuotaLimit = (limits: readonly QuotaLimit[], update: QuotaLimit): QuotaLimit[] => {
  const index = limits.findIndex(({ id }) => id === update.id);
  if (index === NO_MATCH) {
    return [...limits, update];
  }
  const previous = limits[index];
  const windows = windowKinds.map((kind) => {
    const before = previous.windows.find((window) => window.kind === kind);
    const after = update.windows.find((window) => window.kind === kind);
    if (!after || !before) {
      return after ?? before;
    }
    return {
      kind,
      resetsAt: after.resetsAt ?? before.resetsAt,
      usedPercent: after.usedPercent,
      windowDurationMins: after.windowDurationMins ?? before.windowDurationMins,
    };
  }).filter((window) => isDefined(window));
  return limits.with(index, { id: update.id, name: update.name ?? previous.name, windows });
};

export { mergeQuotaLimit, quotaLimits, quotaUpdate };
