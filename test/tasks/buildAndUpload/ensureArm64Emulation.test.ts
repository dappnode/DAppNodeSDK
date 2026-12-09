import fs from "fs";
import path from "path";
import { expect } from "chai";
import { ensureArm64Emulation } from "../../../src/tasks/buildAndUpload/ensureArm64Emulation.js";
import {
  executable,
  temporaryDirectory,
  useExecutables
} from "../../helpers/fixtures.js";

describe("arm64 emulation setup", () => {
  let dir: string;
  let callsPath: string;
  let binfmtPath: string;
  let restorePath: () => void;

  function dockerCalls(): string[] {
    if (!fs.existsSync(callsPath)) return [];
    return fs.readFileSync(callsPath, "utf8").trim().split("\n");
  }

  beforeEach(() => {
    dir = temporaryDirectory();
    callsPath = path.join(dir, "calls");
    binfmtPath = path.join(dir, "qemu-aarch64");
    restorePath = useExecutables(dir);
    // Fake docker that records the arguments of every call
    executable(
      dir,
      "docker",
      `require("fs").appendFileSync(${JSON.stringify(callsPath)},
         process.argv.slice(2).join(" ") + "\\n");`
    );
  });
  afterEach(() => {
    restorePath();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("leaves an enabled registration untouched", async () => {
    fs.writeFileSync(
      binfmtPath,
      "enabled\ninterpreter /usr/bin/qemu-aarch64\nflags: POCF\n"
    );
    await ensureArm64Emulation(binfmtPath);
    expect(dockerCalls()).to.deep.equal([]);
  });

  it("installs QEMU when the registration is missing", async () => {
    await ensureArm64Emulation(binfmtPath);
    expect(dockerCalls()).to.deep.equal([
      "run --privileged --rm tonistiigi/binfmt --install arm64"
    ]);
  });

  it("installs QEMU when the registration is disabled", async () => {
    fs.writeFileSync(binfmtPath, "disabled\ninterpreter /usr/bin/qemu\n");
    await ensureArm64Emulation(binfmtPath);
    expect(dockerCalls()).to.deep.equal([
      "run --privileged --rm tonistiigi/binfmt --install arm64"
    ]);
  });

  it("never uninstalls the machine-wide registration", async () => {
    await ensureArm64Emulation(binfmtPath);
    expect(dockerCalls().join("\n")).to.not.include("--uninstall");
  });
});
