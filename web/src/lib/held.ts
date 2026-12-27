/** What would be lost if the page loaded again: open terminals, a running stream, files on their way. */
const holds = new Set<string>();

export const pageHeld = () => holds.size > 0;
export const holdPage = (what: string, on: boolean) => void (on ? holds.add(what) : holds.delete(what));
