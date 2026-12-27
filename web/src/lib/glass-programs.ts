/** The worker's answer where there is no graphics card. */
export const NO_CARD = -1;

export interface Shader { vertex: string; fragment: string }

/** Which parts of the kit's shader each look of the glass is drawn with, the first painted first. Found by watching every page. */
const always = ["FACE,TAB,FRAME,BEND,PASS,DROPS,BLOB,NEAR,LIT", "BEND,PASS,DROPS,BLOB,NEAR,LIT"];
const parts = {
  clear: ["LIT", "FACE,LIT", "PASS,LIT", "FACE,TAB,LIT", "FACE,FRAME,BEND,PASS,LIT", "FACE,TAB,FRAME,BEND,PASS,LIT", ...always],
  regular: ["FACE,LIT", "LIT", "PASS,LIT", "FACE,TAB,LIT", "FACE,FRAME,BEND,PASS,LIT", "FACE,TAB,FRAME,BEND,PASS,LIT", ...always],
  frosted: ["FACE,LIT", "FACE", "FACE,TAB,LIT", "FACE,PASS,DROPS", ...always],
};
const onlyPhones = /\bTAB,LIT|^PASS,LIT/;

/** The kit writes a program's parts right under the shader's first line. */
export const withParts = (fragment: string, list: string) => fragment.replace("\n", `\n${list.split(",").map(p => `#define ${p}\n`).join("")}`);

export function programsFor(look: keyof typeof parts, phone: boolean, surface: string[], controls: string[]): Shader[] {
  const [vertex, fragment, mix] = surface;
  const lists = parts[look].filter(p => phone || !onlyPhones.test(p));
  return [...lists.map(p => ({ vertex, fragment: withParts(fragment, p) })), { vertex: controls[0], fragment: controls[1] }, { vertex, fragment: mix }];
}
