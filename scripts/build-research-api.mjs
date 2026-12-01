import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "dist-api");
const checkerDir = path.join(root, "verification", "research");
const publicKeyPath = path.join(root, "data", "research-verifier-key.json");
const backendRegistryPath = path.join(root, "data", "research-verifier-backends.json");

await rm(output, { recursive: true, force: true });
await cp(path.join(root, "api"), output, { recursive: true });

const sharedDir = path.join(output, "src", "shared", "research");
await mkdir(sharedDir, { recursive: true });
const checkerFiles = ["checkers.mjs", "rational.mjs", "research-verifier-key.json"];
const checkerHash = createHash("sha256");
for (const file of checkerFiles) {
  const sourcePath = file === "research-verifier-key.json" ? publicKeyPath : path.join(checkerDir, file);
  const contents = await readFile(sourcePath);
  checkerHash.update(file).update("\0").update(contents).update("\0");
  await writeFile(path.join(sharedDir, file), contents);
}
await cp(backendRegistryPath, path.join(sharedDir, "research-verifier-backends.json"));
await writeFile(path.join(sharedDir, "build-info.json"), `${JSON.stringify({ checkerBundleSha256: checkerHash.digest("hex") }, null, 2)}\n`);
process.stdout.write(`Packaged hosted research verifier API with checker bundle ${path.basename(output)}.\n`);
