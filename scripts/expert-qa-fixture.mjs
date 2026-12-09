import { readFile, writeFile } from "node:fs/promises";

if (process.env.NEXT_PUBLIC_EXPERT_QA !== "1") {
  throw new Error("Release fixtures are only for Expert QA builds.");
}

const path = new URL("../lib/releases/real-releases.generated.ts", import.meta.url);
const source = await readFile(path, "utf8");
const targetDate = source.match(/"targetDate":\s*"(\d{4}-\d{2}-\d{2})"/)?.[1];
const marker = "export const realReleases: MusicRelease[] = ";
const start = source.indexOf(marker);
if (!targetDate || start < 0) throw new Error("Could not load generated release metadata.");

const releases = [["DE", "Testsignal"], ["US", "Signal Test"]].map(([country, title]) => ({
  id: `expert-qa-${country.toLowerCase()}`,
  artist: `Fixture ${country}`,
  title,
  releaseDate: targetDate,
  country,
  kind: "single",
  coverUrl: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#3267af"/></svg>')}`,
  source: "Expert QA fixture",
}));

// The CI checkout is disposable; the synthetic data must never reach the Pages build.
await writeFile(path, `${source.slice(0, start)}${marker}${JSON.stringify(releases, null, 2)};\n`);
