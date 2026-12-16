import { stat } from "node:fs/promises";
import { dirname } from "node:path";

export function permissionHint(path: string, processUid: number | undefined, ownerUid: number | undefined): string {
  const lines = [`Cannot write ${path}.`];
  if (processUid !== undefined && ownerUid !== undefined && processUid !== ownerUid) {
    lines.push(`The container runs as UID ${processUid}, but the folder is owned by UID ${ownerUid}${ownerUid === 0 ? " (Docker creates missing bind-mount folders as root)" : ""}.`);
  }
  lines.push(
    "Fix: create the output folder as your user before starting (mkdir -p output),",
    "pass --user \"$(id -u):$(id -g)\" (Compose: GF_UID/GF_GID),",
    "and on SELinux hosts mount it with :Z, e.g. -v \"$PWD/output:/output:Z\"."
  );
  return lines.join("\n  ");
}

export async function describeError(error: unknown): Promise<string> {
  if (!(error instanceof Error)) return "Unexpected execution error.";
  const errno = error as NodeJS.ErrnoException;
  if ((errno.code === "EACCES" || errno.code === "EPERM") && errno.path) {
    const parent = errno.syscall === "mkdir" ? dirname(errno.path) : errno.path;
    const ownerUid = await stat(parent).then((info) => info.uid, () => undefined);
    return permissionHint(parent, process.getuid?.(), ownerUid);
  }
  return error.message;
}
