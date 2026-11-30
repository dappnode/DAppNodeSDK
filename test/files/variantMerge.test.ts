import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import { expect } from "chai";
import { readSetupWizardIfExists } from "../../src/files/setupWizard/readSetupWizardIfExists.js";
import { readNotificationsIfExists } from "../../src/files/notifications/readNotificationsIfExists.js";
import { generatePackagesProps } from "../../src/tasks/buildAndUpload/generatePackagesProps.js";
import { readManifest, writeManifest } from "../../src/files/index.js";
import { ManifestFormat } from "../../src/files/manifest/types.js";
import { temporaryDirectory } from "../helpers/fixtures.js";

describe("root and variant config merging", () => {
  let root: string;
  let variant: string;
  beforeEach(() => {
    root = temporaryDirectory();
    variant = path.join(root, "package_variants", "mainnet");
    fs.mkdirSync(variant, { recursive: true });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("deep-merges manifest nodes by service and keeps them when the manifest is written", () => {
    // Root holds what every variant shares, each variant only its network.
    const rootNodes = {
      reth: {
        role: "execution",
        probe: { kind: "ethereum-execution", rpcPort: 8545, enginePort: 8551 },
        report: "healthcheck"
      }
    };
    fs.writeFileSync(
      path.join(root, "dappnode_package.json"),
      JSON.stringify({ description: "Reth", nodes: rootNodes, license: "MIT" })
    );
    fs.writeFileSync(
      path.join(root, "docker-compose.yml"),
      yaml.dump({ services: { reth: { image: "reth:1.0.0" } } })
    );
    const hoodi = path.join(root, "package_variants", "hoodi");
    fs.mkdirSync(hoodi);
    for (const [dir, network] of [
      [variant, "mainnet"],
      [hoodi, "hoodi"]
    ]) {
      fs.writeFileSync(
        path.join(dir, "dappnode_package.json"),
        JSON.stringify({
          name: `reth-${network}.dnp.dappnode.eth`,
          version: "0.1.0",
          nodes: { reth: { network } }
        })
      );
      fs.writeFileSync(
        path.join(dir, "docker-compose.yml"),
        yaml.dump({ services: { reth: {} } })
      );
    }

    const packages = generatePackagesProps({
      variants: ["mainnet", "hoodi"],
      rootDir: root,
      variantsDirPath: path.join(root, "package_variants")
    });
    for (const [pkg, network] of [
      [packages[0], "mainnet"],
      [packages[1], "hoodi"]
    ] as const) {
      const nodes = (pkg.manifest as { nodes?: unknown }).nodes;
      expect(nodes, network).to.deep.equal({
        reth: { ...rootNodes.reth, network }
      });
      // The root position and order of the field and its keys survive a write.
      const out = path.join(root, `out-${network}`);
      fs.mkdirSync(out);
      writeManifest(pkg.manifest, ManifestFormat.json, { dir: out });
      const written = readManifest([{ dir: out }]).manifest;
      expect(JSON.stringify(written)).to.equal(JSON.stringify(pkg.manifest));
      expect(Object.keys(written).slice(0, 3)).to.deep.equal([
        "description",
        "nodes",
        "license"
      ]);
    }
    // The root manifest is not changed by the merge.
    expect(
      JSON.parse(
        fs.readFileSync(path.join(root, "dappnode_package.json"), "utf8")
      ).nodes
    ).to.deep.equal(rootNodes);
  });

  it("replaces arrays inside a setup-wizard field instead of merging them by index", () => {
    fs.writeFileSync(
      path.join(root, "setup-wizard.yml"),
      yaml.dump({
        version: "2",
        fields: [
          {
            id: "network",
            title: "Network",
            description: "Root description",
            enum: ["a", "b", "c"]
          }
        ]
      })
    );
    fs.writeFileSync(
      path.join(variant, "setup-wizard.yml"),
      yaml.dump({
        version: "2",
        fields: [{ id: "network", enum: ["mainnet"] }]
      })
    );
    const wizard = readSetupWizardIfExists([{ dir: root }, { dir: variant }]);
    expect(wizard?.fields).to.deep.equal([
      {
        id: "network",
        title: "Network",
        description: "Root description",
        enum: ["mainnet"]
      }
    ]);
  });

  it("replaces arrays inside a notification endpoint instead of merging them by index", () => {
    const endpoint = {
      name: "Health",
      enabled: true,
      url: "http://pkg.dappnode:8080",
      method: "GET",
      conditions: ["[STATUS] == 200", "[RESPONSE_TIME] < 500"],
      interval: "1m",
      group: "pkg",
      alerts: [],
      definition: { title: "Health", description: "Health check" },
      metric: { min: 0, max: 1, unit: "s" },
      correlationId: "pkg-health",
      isBanner: false
    };
    fs.writeFileSync(
      path.join(root, "notifications.yaml"),
      yaml.dump({ endpoints: [endpoint] })
    );
    fs.writeFileSync(
      path.join(variant, "notifications.yaml"),
      yaml.dump({
        endpoints: [
          { correlationId: "pkg-health", conditions: ["[STATUS] == 204"] }
        ]
      })
    );
    const notifications = readNotificationsIfExists([
      { dir: root },
      { dir: variant }
    ]);
    expect(notifications?.endpoints).to.deep.equal([
      { ...endpoint, conditions: ["[STATUS] == 204"] }
    ]);
  });
});
