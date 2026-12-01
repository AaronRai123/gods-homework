import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { biologyCheckers } from "../verification/biology/checkers.mjs";
import { loadChallenges, projectRoot } from "../verification/biology/registry.mjs";

const submissionsRoot = path.join(projectRoot, "submissions");
const challenges = new Map(loadChallenges().map((item) => [item.id, item]));
const checkerBytes = fs.readFileSync(path.join(projectRoot, "verification/biology/checkers.mjs"));
const verifierDigest = crypto.createHash("sha256").update(checkerBytes).digest("hex");
let failed = false;
let checked = 0;

if (fs.existsSync(submissionsRoot)) {
  for (const dirent of fs.readdirSync(submissionsRoot, { withFileTypes: true })) {
    if (!dirent.isDirectory() || !/^[a-z0-9][a-z0-9-]{2,100}$/.test(dirent.name)) continue;
    const challenge = challenges.get(dirent.name);
    if (!challenge) throw new Error(`Submission directory names unknown challenge ${dirent.name}.`);
    const challengeDir = path.join(submissionsRoot, dirent.name);
    const answerFiles = [];
    const legacyAnswer = path.join(challengeDir, "answer.json");
    if (fs.existsSync(legacyAnswer)) answerFiles.push({ file: legacyAnswer, pullRequest: null });
    for (const entry of fs.readdirSync(challengeDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^pr-[1-9][0-9]*$/.test(entry.name)) continue;
      const file = path.join(challengeDir, entry.name, "answer.json");
      if (fs.existsSync(file)) answerFiles.push({ file, pullRequest: Number(entry.name.slice(3)) });
    }
    for (const { file: answerFile, pullRequest } of answerFiles) {
      const bytes = fs.readFileSync(answerFile);
      if (bytes.length > 128 * 1024) throw new Error(`${answerFile} exceeds the 128 KiB artifact limit.`);
      const envelope = JSON.parse(bytes.toString("utf8"));
      const artifact = envelope && typeof envelope === "object" && Object.hasOwn(envelope, "artifact") ? envelope.artifact : envelope;
      const result = await biologyCheckers.get(challenge.checker)({ challenge, artifact });
      const receipt = {
        challengeId: challenge.id,
        pullRequest,
        accepted: Boolean(result.accepted),
        checker: challenge.checker,
        checkerVersion: challenge.checkerVersion,
        verifierDigest,
        artifactSha256: crypto.createHash("sha256").update(bytes).digest("hex"),
        verificationScope: challenge.verificationScope,
        result
      };
      console.log(JSON.stringify(receipt));
      checked += 1;
      if (!receipt.accepted) failed = true;
    }
  }
}

console.log(`Checked ${checked} machine-checkable submission${checked === 1 ? "" : "s"}.`);
if (failed) process.exitCode = 1;
