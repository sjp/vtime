// Named .jsx so that `node --test scripts/` doesn't run it as a test of its own.
import { onlyTested } from "./values.mjs";

console.warn(onlyTested);
