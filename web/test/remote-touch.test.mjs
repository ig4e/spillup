import assert from "node:assert/strict";
import test from "node:test";
import { DesktopInput } from "../src/remote/input.ts";
import { keyFor, typed } from "../src/remote/keys.ts";
import { TouchPad } from "../src/remote/touch.ts";

function setup(mode = "trackpad") {
  const did = [];
  let time = 1000;
  const input = {
    button: (b, down) => did.push(`${down ? "press" : "release"} ${b}`),
    click: b => did.push(`click ${b}`),
    move: (x, y) => did.push(`move ${x},${y}`),
    point: (x, y) => did.push(`point ${x},${y}`),
    scroll: (d, h) => { if (d) did.push(`scroll ${h ? "x" : "y"} ${d}`); },
  };
  let zoomed = false;
  const pad = new TouchPad(input, { mode: () => mode, locate: p => ({ x: p.x / 100, y: p.y / 100 }), zoom: f => { zoomed = true; did.push(`zoom ${f > 1 ? "in" : "out"}`); }, zoomed: () => zoomed }, () => time);
  return { did, pad, wait: ms => { time += ms; } };
}

test("a tap clicks where the pointer already is, and never moves it", () => {
  const { did, pad, wait } = setup();
  pad.down(1, { x: 50, y: 50 }); pad.move(1, { x: 53, y: 52 }); wait(80); pad.up(1);
  assert.deepEqual(did, ["click 0"]);
});

test("a sliding finger moves the pointer and doesn't click", () => {
  const { did, pad, wait } = setup();
  pad.down(1, { x: 50, y: 50 }); pad.move(1, { x: 80, y: 50 }); wait(80); pad.up(1);
  assert.equal(did.length, 1);
  assert.match(did[0], /^move \d+,0$/);
});

test("tap, then tap and slide, drags and always lets go", () => {
  const { did, pad, wait } = setup();
  pad.down(1, { x: 50, y: 50 }); wait(50); pad.up(1); wait(100);
  pad.down(1, { x: 50, y: 50 }); pad.move(1, { x: 90, y: 50 }); wait(500); pad.up(1);
  assert.deepEqual(did.filter(d => !d.startsWith("move")), ["click 0", "press 0", "release 0"]);
  pad.down(1, { x: 50, y: 50 }); wait(50); pad.up(1); wait(100);
  pad.down(1, { x: 50, y: 50 }); pad.reset();
  assert.equal(did.at(-1), "release 0");
});

test("two fingers tap for the right button, scroll together, and pinch apart", () => {
  const tap = setup();
  tap.pad.down(1, { x: 40, y: 50 }); tap.pad.down(2, { x: 60, y: 50 }); tap.wait(80); tap.pad.up(1); tap.pad.up(2);
  assert.deepEqual(tap.did, ["click 2"]);
  const scroll = setup();
  scroll.pad.down(1, { x: 40, y: 50 }); scroll.pad.down(2, { x: 60, y: 50 });
  scroll.pad.move(1, { x: 40, y: 75 }); scroll.pad.move(2, { x: 60, y: 75 }); scroll.wait(80); scroll.pad.up(1); scroll.pad.up(2);
  assert.ok(scroll.did.length && scroll.did.every(d => d.startsWith("scroll y -")), scroll.did.join());
  const pinch = setup();
  pinch.pad.down(1, { x: 40, y: 50 }); pinch.pad.down(2, { x: 60, y: 50 }); pinch.pad.move(2, { x: 95, y: 50 }); pinch.pad.up(1); pinch.pad.up(2);
  assert.deepEqual(pinch.did, ["zoom in"]);
});

test("direct mode puts the pointer under the finger", () => {
  const { did, pad, wait } = setup("direct");
  pad.down(1, { x: 25, y: 50 }); wait(60); pad.up(1);
  assert.deepEqual(did, ["point 0.25,0.5", "click 0"]);
});

test("a phone keyboard's corrections become backspaces and text", () => {
  assert.deepEqual(typed("", "h"), { back: 0, text: "h" });
  assert.deepEqual(typed("teh", "the "), { back: 2, text: "he " });
  assert.deepEqual(typed("hi 🌙", "hi "), { back: 1, text: "" });
  assert.deepEqual(typed("same", "same"), { back: 0, text: "" });
});

test("shortcuts find their key, and a chord releases what it pressed", () => {
  assert.equal(keyFor("c"), 0x43);
  assert.equal(keyFor("/"), 0xbf);
  assert.equal(keyFor("é"), null);
  const packets = [];
  const input = new DesktopInput(p => packets.push(new Uint8Array(p)));
  input.chord([0xa2], 0x43, 2);
  assert.deepEqual(packets.map(p => [p[8], p[13]]), [[3, 0xa2], [3, 0x43], [4, 0x43], [4, 0xa2]]);
  packets.length = 0;
  input.move(-3, 5); input.move(0, 0);
  assert.deepEqual(packets.map(p => [...p.slice(8)]), [[7, 0, 0, 0, 255, 253, 0, 5]]);
});
