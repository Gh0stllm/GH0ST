/// <reference types="vite/client" />

// Vinext serves the original studio at /; the standalone build lives at /forkroom/.
export const studioBase = import.meta.env?.BASE_URL || "/";
