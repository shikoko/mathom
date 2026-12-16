import { describe, expect, it } from "vitest";
import type { Renewal } from "../api";
import { byDate, datesAhead, doneWord, needsYou, nextDate, remark, sentence, shortSpan, stateOf, tinySpan, when } from "./model";

const today = new Date(2026, 11, 15, 10, 0);

function renewal(over: Partial<Renewal> = {}): Renewal {
  return {
    id: "r",
    name: "Passport",
    kind: "documents",
    date: "2027-02-17",
    verb: "ends",
    every: { n: 10, unit: "year" },
    remindDays: 90,
    placeId: null,
    placePath: [],
    itemId: null,
    itemName: null,
    note: null,
    renewedOn: null,
    snoozedUntil: null,
    fromItem: false,
    files: [],
    ...over,
  };
}

describe("stateOf", () => {
  it("is now inside the reminder window, soon within 90 days, later after", () => {
    expect(stateOf(renewal({ date: "2027-02-17" }), today)).toBe("now");
    expect(stateOf(renewal({ date: "2027-02-17", remindDays: 30 }), today)).toBe("soon");
    expect(stateOf(renewal({ date: "2027-06-01", remindDays: 30 }), today)).toBe("later");
  });

  it("is overdue once the day has gone, but a warranty just ends", () => {
    expect(stateOf(renewal({ date: "2026-12-11" }), today)).toBe("overdue");
    expect(stateOf(renewal({ date: "2026-12-11", fromItem: true, every: null }), today)).toBe("ended");
  });

  it("stays renewed for two weeks after it's dealt with", () => {
    expect(stateOf(renewal({ renewedOn: "2026-12-05" }), today)).toBe("renewed");
    expect(stateOf(renewal({ renewedOn: "2026-11-25" }), today)).toBe("now");
  });

  it("is snoozed while put off, then needs you again", () => {
    const snoozed = renewal({ date: "2026-12-11", snoozedUntil: "2026-12-22" });
    expect(stateOf(snoozed, today)).toBe("snoozed");
    expect(needsYou(snoozed, today)).toBe(false);
    expect(stateOf(snoozed, new Date(2026, 11, 22))).toBe("overdue");
  });
});

describe("words", () => {
  it("says when like the notifications do", () => {
    expect([0, 1, -1, 9, 64, 141, 1460, -4].map(when)).toEqual([
      "today",
      "tomorrow",
      "yesterday",
      "in 9 days",
      "in 9 weeks",
      "in 5 months",
      "in 4 years",
      "4 days ago",
    ]);
  });

  it("writes the board's columns short", () => {
    expect(shortSpan(9)).toBe("9 DAYS");
    expect(shortSpan(1)).toBe("1 DAY");
    expect(shortSpan(-4)).toBe("-4 DAYS");
    expect(shortSpan(42)).toBe("6 WK");
    expect([9, -4, 42, 141, 1460].map(tinySpan)).toEqual(["9d", "-4d", "6w", "5mo", "4y"]);
  });

  it("follows the verb", () => {
    expect(sentence(renewal({ date: "2026-12-24", verb: "renews" }), today)).toBe("Renews in 9 days");
    expect(sentence(renewal({ date: "2026-12-11", verb: "due" }), today)).toBe("Was due 4 days ago");
    expect(doneWord(renewal({ verb: "renews" }))).toBe("Checked");
    expect(doneWord(renewal({ fromItem: true }))).toBe("Extended");
    expect(remark(renewal({ verb: "due", date: "2026-12-20", remindDays: 7 }), today)).toBe("DUE NOW");
    expect(remark(renewal({ date: "2027-06-01", remindDays: 30 }), today)).toBe("ON TIME");
  });
});

describe("dates", () => {
  it("moves on a month or a year, keeping to the month's last day", () => {
    expect(nextDate("2027-01-31", { n: 1, unit: "month" })).toBe("2027-02-28");
    expect(nextDate("2028-02-29", { n: 1, unit: "year" })).toBe("2029-02-28");
    expect(nextDate("2026-12-15", { n: 3, unit: "month" })).toBe("2027-03-15");
  });

  it("lists the days it comes round on in a window", () => {
    const monthly = renewal({ date: "2026-12-20", every: { n: 1, unit: "month" } });
    expect(datesAhead(monthly, 70, today)).toEqual(["2026-12-20", "2027-01-20", "2027-02-20"]);
    expect(datesAhead(renewal({ every: null }), 365, today)).toEqual(["2027-02-17"]);
  });

  it("puts ones dealt with after the rest", () => {
    const list = [
      renewal({ id: "done", date: "2026-12-16", renewedOn: "2026-12-14" }),
      renewal({ id: "late", date: "2026-12-11" }),
      renewal({ id: "soon", date: "2027-01-02" }),
    ];
    expect(byDate(list, today).map((r) => r.id)).toEqual(["late", "soon", "done"]);
  });
});
