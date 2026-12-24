import { describe, expect, it } from "vitest";
import { normalizeRoomCode, parseGameAction, parseRoomMessage, sanitizeName } from "../messages";

describe("sanitizeName", () => {
  it.each([
    ["  Ann   Lee ", "Ann Lee"],
    ["Zoë", "Zoë"],
    ["日本語", "日本語"],
    ["a\u202eb\u200bc\u0007", "abc"],
    ["x".repeat(60), "x".repeat(20)],
    ["e" + "\u0301".repeat(40), "é\u0301\u0301"],
    ["😀".repeat(30), "😀".repeat(20)],
  ])("%j becomes %j", (input, expected) => {
    expect(sanitizeName(input)).toBe(expected);
  });

  it.each([undefined, null, 5, {}, "", " \t ", "\u200b\u200d", "x".repeat(201)])("rejects %j", (input) => {
    expect(sanitizeName(input)).toBeNull();
  });
});

describe("parseGameAction", () => {
  it("keeps known fields only", () => {
    expect(
      parseGameAction({ type: "take_gems", gems: { ruby: 1, onyx: 0 }, discard: { gold: 1 }, extra: "x" })
    ).toEqual({ type: "take_gems", gems: { ruby: 1 }, discard: { gold: 1 } });
    expect(parseGameAction({ type: "reserve_deck", level: 2, cardIndex: 9 })).toEqual({ type: "reserve_deck", level: 2 });
  });

  it.each([
    null,
    [],
    { type: "take_gems" },
    { type: "take_gems", gems: { ruby: 1.5 } },
    { type: "take_gems", gems: { ruby: -1 } },
    { type: "take_gems", gems: { pearl: 1 } },
    { type: "take_gems", gems: { ruby: 1 }, discard: "all" },
    { type: "purchase_card", level: 4, cardIndex: 0 },
    { type: "purchase_card", level: 1, cardIndex: "0" },
    { type: "purchase_reserved_card", cardIndex: 3 },
    { type: "select_noble", nobleIndex: -1 },
    { type: "constructor" },
  ])("rejects %j", (input) => {
    expect(parseGameAction(input)).toBeNull();
  });
});

it("limits message size and shape", () => {
  expect(parseRoomMessage(JSON.stringify({ type: "leave", pad: "x".repeat(3000) }))).toBeNull();
  expect(parseRoomMessage('{"type":"leave","pad":1}')).toEqual({ type: "leave" });
  expect(parseRoomMessage('{"type":"removePlayer","userId":"../x"}')).toBeNull();
});

it("normalizes room codes", () => {
  expect(normalizeRoomCode(" ab12cd ")).toBe("AB12CD");
  expect(normalizeRoomCode("ab12c")).toBeNull();
  expect(normalizeRoomCode("ab/2cd")).toBeNull();
});
