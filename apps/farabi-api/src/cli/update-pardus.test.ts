import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const UPDATE_SCRIPT = fileURLToPath(
  new URL("../../../../scripts/ops/update-pardus.sh", import.meta.url),
);
const INSTALL_SHORTCUT_SCRIPT = fileURLToPath(
  new URL("../../../../scripts/ops/install-update-shortcut.sh", import.meta.url),
);

function exec(
  cmd: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
) {
  const result = spawnSync(cmd, args, {
    cwd: options.cwd,
    encoding: "utf8",
    input: "",
    env: options.env ?? process.env,
  });
  return { ...result, output: `${result.stdout}\n${result.stderr}` };
}

function createIsolatedGitSetup(baseDir: string) {
  const remoteDir = path.join(baseDir, "origin.git");
  const repoDir = path.join(baseDir, "repo");
  const binDir = path.join(baseDir, "bin");
  mkdirSync(remoteDir, { recursive: true });
  mkdirSync(repoDir, { recursive: true });
  mkdirSync(binDir, { recursive: true });

  // Fake docker CLI: succeeds on `info` unless DOCKER_INFO_FAIL is set.
  const dockerShim = `#!/bin/sh
if [ "$1" = "info" ]; then
  if [ "\${DOCKER_INFO_FAIL:-}" = "perm" ]; then
    echo "Got permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock" >&2
    exit 1
  fi
  exit 0
fi
exit 0
`;
  writeFileSync(path.join(binDir, "docker"), dockerShim, { mode: 0o755 });

  expect(exec("git", ["init", "--bare", "--initial-branch=main", remoteDir]).status).toBe(0);
  expect(exec("git", ["init", "--initial-branch=main", repoDir]).status).toBe(0);
  expect(exec("git", ["config", "user.email", "test@farabi.local"], { cwd: repoDir }).status).toBe(0);
  expect(exec("git", ["config", "user.name", "Farabi Test"], { cwd: repoDir }).status).toBe(0);
  expect(exec("git", ["remote", "add", "origin", remoteDir], { cwd: repoDir }).status).toBe(0);

  mkdirSync(path.join(repoDir, "scripts/ops"), { recursive: true });
  copyFileSync(UPDATE_SCRIPT, path.join(repoDir, "scripts/ops/update-pardus.sh"));
  chmodSync(path.join(repoDir, "scripts/ops/update-pardus.sh"), 0o755);

  writeFileSync(
    path.join(repoDir, "package.json"),
    JSON.stringify({ name: "farabi-test", version: "2.5.0" }, null, 2) + "\n",
  );
  writeFileSync(
    path.join(repoDir, "tracked.txt"),
    "initial\n",
  );

  expect(exec("git", ["add", "."], { cwd: repoDir }).status).toBe(0);
  expect(exec("git", ["commit", "-m", "chore: initial"], { cwd: repoDir }).status).toBe(0);
  expect(exec("git", ["push", "-u", "origin", "main"], { cwd: repoDir }).status).toBe(0);

  function pushIncomingCommit(nextVersion: string) {
    const cloneDir = path.join(baseDir, "publisher");
    expect(exec("git", ["clone", remoteDir, cloneDir]).status).toBe(0);
    expect(exec("git", ["config", "user.email", "test@farabi.local"], { cwd: cloneDir }).status).toBe(0);
    expect(exec("git", ["config", "user.name", "Farabi Test"], { cwd: cloneDir }).status).toBe(0);
    writeFileSync(
      path.join(cloneDir, "package.json"),
      JSON.stringify({ name: "farabi-test", version: nextVersion }, null, 2) + "\n",
    );
    expect(exec("git", ["add", "package.json"], { cwd: cloneDir }).status).toBe(0);
    expect(
      exec("git", ["commit", "-m", `chore: release v${nextVersion}`], { cwd: cloneDir }).status,
    ).toBe(0);
    expect(exec("git", ["push", "origin", "main"], { cwd: cloneDir }).status).toBe(0);
  }

  function runUpdater(args: string[], extraEnv: NodeJS.ProcessEnv = {}) {
    return exec("bash", [path.join(repoDir, "scripts/ops/update-pardus.sh"), ...args], {
      cwd: baseDir,
      env: {
        PATH: `${binDir}:${process.env.PATH}`,
        HOME: baseDir,
        ...extraEnv,
      },
    });
  }

  return { repoDir, remoteDir, binDir, pushIncomingCommit, runUpdater };
}

describe("ops scripts syntax", () => {
  it("passes bash -n for update-pardus.sh and install-update-shortcut.sh", () => {
    const updateCheck = exec("bash", ["-n", UPDATE_SCRIPT]);
    expect(updateCheck.status, updateCheck.stderr).toBe(0);

    const shortcutCheck = exec("bash", ["-n", INSTALL_SHORTCUT_SCRIPT]);
    expect(shortcutCheck.status, shortcutCheck.stderr).toBe(0);
  });
});

describe("update-pardus.sh", { timeout: 30_000 }, () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "farabi-updater-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("prints Turkish help text with --help", () => {
    const result = exec("bash", [UPDATE_SCRIPT, "--help"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("--check");
    expect(result.stdout).toContain("--dry-run");
    expect(result.stdout).toContain("--yes");
    expect(result.stdout).toContain("--pause");
    expect(result.stdout).toContain("--with-tls");
    expect(result.stdout).toContain("--no-tls");
  });

  it("fast-exits cleanly when HEAD equals origin/main", () => {
    const { runUpdater } = createIsolatedGitSetup(dir);
    const result = runUpdater(["--dry-run"]);
    expect(result.status, result.output).toBe(0);
    expect(result.stdout).toContain("FARABİ zaten güncel (v2.5.0). Herhangi bir işlem gerekmiyor.");
  });

  it("auto-detects TLS OFF in --dry-run when no TLS config exists", () => {
    const { repoDir, pushIncomingCommit, runUpdater } = createIsolatedGitSetup(dir);
    pushIncomingCommit("2.6.0");

    const result = runUpdater(["--dry-run"]);
    expect(result.status, result.output).toBe(0);
    expect(result.stdout).toContain("v2.5.0");
    expect(result.stdout).toContain("v2.6.0");
    expect(result.stdout).toContain("HTTP (port 8080)");
    expect(result.stdout).toContain("backup-db.sh --etiket guncelleme-oncesi");
    expect(result.stdout).toContain("bash scripts/ops/setup-pardus.sh");
    expect(result.stdout).not.toContain("setup-pardus.sh --with-tls");
    // Ensure --dry-run did not pull or create backups.
    expect(readFileSync(path.join(repoDir, "package.json"), "utf8")).toContain('"2.5.0"');
    expect(existsSync(path.join(repoDir, "backups"))).toBe(false);
  });

  it("auto-detects TLS ON from .env.lan COOKIE_SECURE=true in --dry-run", () => {
    const { repoDir, pushIncomingCommit, runUpdater } = createIsolatedGitSetup(dir);
    pushIncomingCommit("2.6.0");
    writeFileSync(path.join(repoDir, ".env.lan"), "COOKIE_SECURE=true\nFARABI_TLS_PORT=8443\n");

    const result = runUpdater(["--dry-run"]);
    expect(result.status, result.output).toBe(0);
    expect(result.stdout).toContain("HTTPS (port 8443)");
    expect(result.stdout).toContain("setup-pardus.sh --with-tls");
  });

  it("auto-detects TLS ON from docker/tls/farabi-lan.crt in --dry-run and respects --no-tls", () => {
    const { repoDir, pushIncomingCommit, runUpdater } = createIsolatedGitSetup(dir);
    pushIncomingCommit("2.6.0");
    mkdirSync(path.join(repoDir, "docker/tls"), { recursive: true });
    writeFileSync(path.join(repoDir, "docker/tls/farabi-lan.crt"), "synthetic-cert\n");

    const detected = runUpdater(["--dry-run"]);
    expect(detected.status, detected.output).toBe(0);
    expect(detected.stdout).toContain("setup-pardus.sh --with-tls");
    expect(detected.stdout).toContain("farabi-lan.crt");

    const forcedOff = runUpdater(["--dry-run", "--no-tls"]);
    expect(forcedOff.status, forcedOff.output).toBe(0);
    expect(forcedOff.stdout).toContain("HTTP (port 8080)");
    expect(forcedOff.stdout).not.toContain("setup-pardus.sh --with-tls");
  });

  it("respects explicit --with-tls override when no TLS files exist", () => {
    const { pushIncomingCommit, runUpdater } = createIsolatedGitSetup(dir);
    pushIncomingCommit("2.6.0");

    const result = runUpdater(["--dry-run", "--with-tls"]);
    expect(result.status, result.output).toBe(0);
    expect(result.stdout).toContain("setup-pardus.sh --with-tls");
  });

  it("refuses to run when tracked working tree is dirty", () => {
    const { repoDir, pushIncomingCommit, runUpdater } = createIsolatedGitSetup(dir);
    pushIncomingCommit("2.6.0");
    writeFileSync(path.join(repoDir, "tracked.txt"), "local edit\n");

    const result = runUpdater(["--dry-run"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("yerel değişiklikler");
    expect(result.stderr).toContain("tracked.txt");
  });

  it("refuses to run when current branch is not main", () => {
    const { repoDir, pushIncomingCommit, runUpdater } = createIsolatedGitSetup(dir);
    pushIncomingCommit("2.6.0");
    expect(exec("git", ["checkout", "-b", "feature/test"], { cwd: repoDir }).status).toBe(0);

    const result = runUpdater(["--dry-run"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("main");
  });

  it("shows clear Turkish remediation when docker.sock permission is denied", () => {
    const { runUpdater } = createIsolatedGitSetup(dir);
    const result = runUpdater(["--dry-run"], { DOCKER_INFO_FAIL: "perm" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("docker.sock");
    expect(result.stderr).toContain("oturumu kapatıp");
  });
});

describe("install-update-shortcut.sh", { timeout: 15_000 }, () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "farabi-shortcut-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("creates an executable, properly quoted .desktop file idempotently", () => {
    const repoDir = path.join(dir, "Farabi School");
    const desktopDir = path.join(dir, "Masaüstü");
    mkdirSync(path.join(repoDir, "scripts/ops"), { recursive: true });
    mkdirSync(path.join(repoDir, "docs/assets/readme"), { recursive: true });
    copyFileSync(UPDATE_SCRIPT, path.join(repoDir, "scripts/ops/update-pardus.sh"));
    writeFileSync(path.join(repoDir, "docs/assets/readme/logo.svg"), "<svg/>");

    const first = exec("bash", [
      INSTALL_SHORTCUT_SCRIPT,
      "--desktop-dir",
      desktopDir,
      "--repo-dir",
      repoDir,
    ]);
    expect(first.status, first.output).toBe(0);

    const desktopFile = path.join(desktopDir, "Farabi-Guncelle.desktop");
    expect(existsSync(desktopFile)).toBe(true);
    expect(statSync(desktopFile).mode & 0o111).toBeGreaterThan(0);

    const content = readFileSync(desktopFile, "utf8");
    expect(content).toContain("Name=FARABİ Güncelle");
    expect(content).toContain("Terminal=true");
    expect(content).toContain(
      `Exec=bash "${path.join(repoDir, "scripts/ops/update-pardus.sh")}" --pause`,
    );
    expect(content).toContain(`Icon=${path.join(repoDir, "docs/assets/readme/logo.svg")}`);

    // Re-running must be idempotent without duplicates or errors.
    const second = exec("bash", [
      INSTALL_SHORTCUT_SCRIPT,
      "--desktop-dir",
      desktopDir,
      "--repo-dir",
      repoDir,
    ]);
    expect(second.status, second.output).toBe(0);
    expect(readFileSync(desktopFile, "utf8")).toBe(content);
  });

  it("falls back to system-software-update icon when logo.svg is absent", () => {
    const repoDir = path.join(dir, "farabi");
    const desktopDir = path.join(dir, "Desktop");
    mkdirSync(path.join(repoDir, "scripts/ops"), { recursive: true });
    copyFileSync(UPDATE_SCRIPT, path.join(repoDir, "scripts/ops/update-pardus.sh"));

    const result = exec("bash", [
      INSTALL_SHORTCUT_SCRIPT,
      "--desktop-dir",
      desktopDir,
      "--repo-dir",
      repoDir,
    ]);
    expect(result.status, result.output).toBe(0);
    const content = readFileSync(path.join(desktopDir, "Farabi-Guncelle.desktop"), "utf8");
    expect(content).toContain("Icon=system-software-update");
  });
});
