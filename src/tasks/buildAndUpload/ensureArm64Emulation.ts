import fs from "fs";
import { shell } from "../../utils/shell.js";

const qemuAarch64BinfmtPath = "/proc/sys/fs/binfmt_misc/qemu-aarch64";

/**
 * Make sure the host can run arm64 binaries through QEMU.
 *
 * The binfmt_misc registration is shared by the whole machine, so it must
 * never be removed here: uninstalling it breaks any arm64 build that another
 * process is running at that moment. QEMU is installed only when missing.
 */
export async function ensureArm64Emulation(
  binfmtPath = qemuAarch64BinfmtPath
): Promise<void> {
  if (isBinfmtEntryEnabled(binfmtPath)) return;

  await shell([
    "docker",
    "run",
    "--privileged",
    "--rm",
    "tonistiigi/binfmt",
    "--install",
    "arm64"
  ]);
}

/**
 * A binfmt_misc entry starts with the line `enabled` when it is active.
 * A missing or unreadable entry counts as not enabled.
 */
function isBinfmtEntryEnabled(binfmtPath: string): boolean {
  try {
    const entry = fs.readFileSync(binfmtPath, "utf8");
    return entry.split("\n")[0].trim() === "enabled";
  } catch {
    return false;
  }
}
