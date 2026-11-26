import { describe, expect, it } from "vitest";
import { scanLeadsForTcpaAndDnc } from "@/lib/tcpa-diagnostics";

describe("TCPA and DNC lead diagnostics", () => {
  it("quarantines leads when Federal/State registry status is unknown", () => {
    const report = scanLeadsForTcpaAndDnc([{ phone: "+12145550199", consent: true, state: "TX" }]);

    expect(report).toMatchObject({ cleanCount: 0, blockedCount: 1 });
    expect(report.issues[0]?.reason).toMatch(/registry status is unverified/i);
  });

  it("uses explicit registry results instead of inferring DNC from toll-free prefixes", () => {
    const report = scanLeadsForTcpaAndDnc([
      {
        phone: "+18005550199",
        consent: true,
        state: "TX",
        dncStatus: "clear",
      },
    ]);

    expect(report).toMatchObject({ cleanCount: 1, blockedCount: 0 });
  });

  it("blocks missing written consent, invalid numbers, and prohibited script language", () => {
    const report = scanLeadsForTcpaAndDnc([
      {
        phone: "+12145550199",
        consent: false,
        dncStatus: "clear",
      },
      {
        phone: "not-a-number",
        consent: true,
        dncStatus: "clear",
      },
      {
        phone: "+12145550200",
        consent: true,
        dncStatus: "clear",
        scriptText: "This investment has guaranteed returns.",
      },
    ]);

    expect(report).toMatchObject({ cleanCount: 0, blockedCount: 3 });
    expect(report.issues.map((issue) => issue.reason)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/written consent/i),
        expect.stringMatching(/invalid/i),
        expect.stringMatching(/prohibited insurance script terms/i),
      ]),
    );
  });

  it("blocks potential policy replacement language for NAIC Model 613 review", () => {
    const report = scanLeadsForTcpaAndDnc([
      {
        phone: "+12145550199",
        consent: true,
        dncStatus: "clear",
        scriptText: "I already have a policy and want to replace it.",
      },
    ]);

    expect(report.blockedCount).toBe(1);
    expect(report.issues[0]?.reason).toMatch(/Model 613 review/i);
  });

  it("applies the Sunday blackout in each recipient's local timezone", () => {
    const report = scanLeadsForTcpaAndDnc(
      [
        {
          phone: "+12145550199",
          state: "NY",
          consent: true,
          dncStatus: "clear",
        },
      ],
      new Date("2026-11-29T05:30:00.000Z"),
    );

    expect(report.isSundayBlackout).toBe(true);
  });
});
