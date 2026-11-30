import { Compose } from "@dappnode/types";

/**
 * Checks of the manifest `nodes` field (doc/package-spec.md, SPEC-M12 and SPEC-M13).
 * The service references in it are checked with the other references (SPEC-M10).
 */

export interface NodeFinding {
  rule: "SPEC-M12" | "SPEC-M13";
  /** Manifest field the finding is about, used to find the source fragment that defines it. */
  field: string;
  message: string;
  /** The fix belongs in the manifest that names the package (the variant, in a template). */
  fixInVariant?: boolean;
  /** The result depends on the variant's compose, not only on the manifest. */
  perVariant?: boolean;
}

/** Contract values the dappmanager knows today. Other values are allowed: the contract only grows. */
export const nodeRoles = ["execution", "consensus", "node", "validator"];
export const nodeProbeKinds = [
  "ethereum-execution",
  "ethereum-beacon",
  "status-report"
];

/** Ports each known probe kind is called on. */
const probePorts: Record<string, string[]> = {
  "ethereum-execution": ["rpcPort", "enginePort"],
  "ethereum-beacon": ["apiPort"]
};

/** Words that name an address in a key such as rpcUrl, beacon_host or ENDPOINT. */
const addressWords = new Set([
  "url",
  "urls",
  "uri",
  "uris",
  "host",
  "hosts",
  "hostname",
  "hostnames",
  "endpoint",
  "endpoints"
]);
/** Keys whose values are not addresses even when they contain dots: an HTTP path, a compose service. */
const notHostnameKeys = new Set(["path", "validatorService"]);

/** The manifest `nodes` field, if it is an object. `@dappnode/types` 0.1.41 does not type it yet. */
export function getManifestNodes(
  manifest: unknown
): Record<string, unknown> | undefined {
  const nodes = isObject(manifest) ? manifest.nodes : undefined;
  return isObject(nodes) ? nodes : undefined;
}

/** `nodes.reth`, or `nodes["bind.dnp.dappnode.eth"]` for a service name with dots. */
export function nodeField(service: string, ...rest: string[]): string {
  const key = /^[\w-]+$/.test(service)
    ? `.${service}`
    : `[${JSON.stringify(service)}]`;
  return ["nodes" + key, ...rest].join(".");
}

/** Checks the merged manifest of one package (root and variant) against its merged compose. */
export function checkNodes(
  manifest: unknown,
  compose: Compose,
  { inTemplate = false }: { inTemplate?: boolean } = {}
): NodeFinding[] {
  const findings: NodeFinding[] = [];
  const nodes = getManifestNodes(manifest);
  if (!nodes) return findings;
  const services = compose.services || {};

  for (const [service, node] of Object.entries(nodes)) {
    const field = nodeField(service);
    if (!isObject(node)) {
      findings.push({
        rule: "SPEC-M12",
        field,
        message: `${field} must be an object with role, probe and network.`
      });
      continue;
    }
    const complete = (sub: string, message: string, extra = {}) =>
      findings.push({
        rule: "SPEC-M12",
        field: nodeField(service, ...sub.split(".").filter(Boolean)),
        message,
        ...extra
      });

    if (typeof node.role !== "string")
      complete(
        "role",
        `${field}.role must be a string: ${nodeRoles.join(", ")}.`
      );

    const probe = isObject(node.probe) ? node.probe : undefined;
    const kind = probe?.kind;
    if (typeof kind !== "string")
      complete(
        "probe.kind",
        `${field}.probe.kind must be a string: ${nodeProbeKinds.join(", ")}.`
      );

    if (typeof node.network !== "string")
      complete(
        "network",
        inTemplate
          ? `${field} has no network after merging the root and variant manifests; set "network" in each variant manifest.`
          : `${field} has no network; set "network", for example "mainnet".`,
        { fixInVariant: true }
      );

    if (typeof kind === "string" && Object.hasOwn(probePorts, kind)) {
      const missing = probePorts[kind].filter(port => !isPort(probe?.[port]));
      if (missing.length > 0)
        complete(
          "probe",
          `${field}.probe has no valid ${missing.join(
            " or "
          )}; ${kind} nodes declare ${probePorts[kind].join(
            " and "
          )} as port numbers.`
        );
    }

    if (kind === "status-report" && node.report === undefined)
      complete(
        "probe.kind",
        `${field} uses probe kind status-report but has no report; set "report": "healthcheck".`
      );

    if (node.report === "healthcheck" && service in services) {
      const healthcheck = (services[service] as { healthcheck?: unknown })
        .healthcheck;
      if (!hasHealthcheck(healthcheck))
        complete(
          "report",
          `${field} reports through its healthcheck, but service "${service}" defines no healthcheck in the compose.`,
          { perVariant: true }
        );
    }

    findings.push(...findAddresses(node, field));
  }
  return findings;
}

/** Keys named like an address, and string values that look like a URL or a hostname. */
function findAddresses(value: unknown, field: string, key = ""): NodeFinding[] {
  if (Array.isArray(value))
    return value.flatMap((item, i) =>
      findAddresses(item, `${field}[${i}]`, key)
    );
  if (isObject(value))
    return Object.entries(value).flatMap(([k, v]) => {
      const sub = `${field}.${k}`;
      return keyNamesAddress(k)
        ? [
            {
              rule: "SPEC-M13" as const,
              field: sub,
              message: `${sub} names an address; declare ports only, the dappmanager decides which address to call.`
            }
          ]
        : findAddresses(v, sub, k);
    });
  if (typeof value === "string" && looksLikeAddress(value, key))
    return [
      {
        rule: "SPEC-M13",
        field,
        message: `${field} is "${value}", which looks like a URL or hostname; declare ports only, the dappmanager decides which address to call.`
      }
    ];
  return [];
}

function keyNamesAddress(key: string): boolean {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some(word => addressWords.has(word));
}

function looksLikeAddress(value: string, key: string): boolean {
  const text = value.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || text.startsWith("//"))
    return true;
  if (notHostnameKeys.has(key)) return false;
  return (
    /^localhost(:\d+)?(\/.*)?$/i.test(text) ||
    /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(text) ||
    /^[a-z0-9-]+(\.[a-z0-9-]+)*:\d+(\/.*)?$/i.test(text) ||
    /^([a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9](\/.*)?$/i.test(text)
  );
}

function hasHealthcheck(healthcheck: unknown): boolean {
  if (!isObject(healthcheck) || healthcheck.disable === true) return false;
  const test = healthcheck.test;
  return !(
    (Array.isArray(test) && test[0] === "NONE") ||
    (typeof test === "string" && test.trim() === "NONE")
  );
}

function isPort(value: unknown): boolean {
  return Number.isInteger(value) && Number(value) > 0 && Number(value) < 65536;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
