/** Pages about one machine follow the machine picker; every other page shows the whole fleet at once. */
const machinePages = new Set(["/", "/accounts", "/sign-in", "/proxy", "/skills", "/tailscale", "/doctor", "/updates", "/settings", "/security"]);

export const aboutOneMachine = (path: string) => machinePages.has(path);
