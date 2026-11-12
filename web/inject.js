import { Buffer } from "buffer";
export { Buffer };
export const process = { pid: 1, platform: "browser", env: {}, cwd: () => "/", nextTick: (f, ...a) => Promise.resolve().then(() => f(...a)), versions: {} };
