/** Set per build in vite.config.ts. */
declare const __BUILD_ID__: string;
/** "build <n>", set in vite.config.ts; shown on the menu and pause card. */
declare const __VERSION__: string;
/** co-op TURN relay login, from the build environment (null when not set) */
declare const __RELAY__: { user: string; pass: string } | null;
