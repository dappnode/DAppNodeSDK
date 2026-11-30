import { Compose, GLOBAL_ENVS, Manifest } from "@dappnode/types";
import { getManifestNodes, nodeField } from "./nodes.js";

interface ManifestReferenceFinding {
  rule: "SPEC-M10" | "SPEC-M11";
  field: string;
  message: string;
}

const globalEnvPrefix = "_DAPPNODE_GLOBAL_";
// The installer prefixes manifest envs before looking them up in this catalogue.
// Use values rather than keys: ACTIVE, for example, maps to ENVS_ACTIVE.
const globalEnvNames = new Set(
  Object.values(GLOBAL_ENVS).map(name => name.slice(globalEnvPrefix.length))
);

/** Checks the resolved manifest against its resolved compose, after variant merging. */
export function checkManifestReferences(
  manifest: Manifest,
  compose: Compose
): ManifestReferenceFinding[] {
  const findings: ManifestReferenceFinding[] = [];
  const services = new Set(Object.keys(compose.services || {}));
  const checkService = (field: string, value: unknown) => {
    // Schema validation owns malformed values; spec checks must not throw first.
    if (typeof value === "string" && !services.has(value))
      findings.push({
        rule: "SPEC-M10",
        field,
        message: `${field} refers to service "${value}", which is not in the compose.`
      });
  };

  checkService("mainService", manifest.mainService);
  if (manifest.chain && typeof manifest.chain === "object")
    checkService("chain.serviceName", manifest.chain.serviceName);
  if (Array.isArray(manifest.backup))
    manifest.backup.forEach((entry, i) =>
      checkService(`backup[${i}].service`, entry?.service)
    );

  for (const [service, node] of Object.entries(
    getManifestNodes(manifest) || {}
  )) {
    const field = nodeField(service);
    if (!services.has(service))
      findings.push({
        rule: "SPEC-M10",
        field,
        message: `${field} declares a node for service "${service}", which is not in the compose.`
      });
    if (node && typeof node === "object" && "validatorService" in node)
      checkService(`${field}.validatorService`, node.validatorService);
  }

  if (Array.isArray(manifest.globalEnvs))
    manifest.globalEnvs.forEach((entry, i) => {
      if (Array.isArray(entry?.services))
        entry.services.forEach((service, j) =>
          checkService(`globalEnvs[${i}].services[${j}]`, service)
        );
      if (Array.isArray(entry?.envs))
        entry.envs.forEach((env, j) => {
          if (typeof env !== "string" || globalEnvNames.has(env)) return;
          const shortName = env.startsWith(globalEnvPrefix)
            ? env.slice(globalEnvPrefix.length)
            : undefined;
          const suggestion =
            shortName && globalEnvNames.has(shortName)
              ? ` Use "${shortName}"; DAPPMANAGER adds ${globalEnvPrefix} when installing.`
              : " Use a short name from the shared GLOBAL_ENVS catalogue.";
          const field = `globalEnvs[${i}].envs[${j}]`;
          findings.push({
            rule: "SPEC-M11",
            field,
            message: `${field} requests unsupported global env "${env}".${suggestion}`
          });
        });
    });

  return findings;
}

/** Used to attribute an inherited reference to the source fragment that defines it. */
export function manifestFieldIsDefined(
  manifest: Partial<Manifest>,
  field: string
): boolean {
  let value: unknown = manifest;
  // Paths such as backup[0].service or nodes["bind.dnp.dappnode.eth"].role
  const keys = [
    ...field.matchAll(/([^.[\]]+)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/g)
  ].map(([, name, index, quoted]) => name ?? index ?? JSON.parse(quoted));
  for (const key of keys) {
    if (
      value === null ||
      typeof value !== "object" ||
      !Object.hasOwn(value, key)
    )
      return false;
    value = (value as Record<string, unknown>)[key];
  }
  return value !== undefined;
}
