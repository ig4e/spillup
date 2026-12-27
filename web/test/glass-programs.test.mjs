import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { programsFor, withParts } from "../src/lib/glass-programs.ts";

const engine = readFileSync(new URL("../src/components/liquid-glass/engine.ts", import.meta.url), "utf8");

test("a program's parts go where the kit writes them, and are parts it knows", () => {
  assert.equal(withParts("#version 300 es\nbody", "FACE,LIT"), "#version 300 es\n#define FACE\n#define LIT\nbody");
  assert.ok(engine.includes("FRAGMENT.replace('\\n', `\\n${DEFINES.map((name, i) => (parts & (1 << i) ? `#define ${name}\\n` : '')).join('')}`)"));
  const known = engine.match(/const DEFINES = \[(.*?)\]/)[1].match(/\w+/g);
  for (const look of ["clear", "regular", "frosted"]) for (const { fragment } of programsFor(look, true, ["v", "\nf", "mix"], ["v", "f"])) {
    const parts = [...fragment.matchAll(/#define (\w+)/g)].map(m => m[1]);
    assert.ok(parts.every(p => known.includes(p)));
    assert.deepEqual(parts, known.filter(p => parts.includes(p)));
  }
});

test("a computer doesn't compile what only the tab bar needs", () => {
  const count = phone => programsFor("regular", phone, ["v", "\nf", "mix"], ["v", "f"]).length;
  assert.ok(count(false) < count(true));
});
