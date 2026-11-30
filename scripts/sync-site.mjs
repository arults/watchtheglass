import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lib = join(root, "site", "lib");
mkdirSync(lib, { recursive: true });
copyFileSync(join(root, "src", "glass.mjs"), join(lib, "glass.mjs"));
copyFileSync(join(root, "src", "places.mjs"), join(lib, "places.mjs"));
