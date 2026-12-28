import { writeFileSync } from "fs";
if (process.env.BACKEND_URL) writeFileSync("public/config.js", `window.BACKEND_URL = ${JSON.stringify(process.env.BACKEND_URL)};\n`);
