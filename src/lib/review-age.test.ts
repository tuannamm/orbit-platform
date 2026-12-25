import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reviewAgeLabel } from "./review-age.ts";

describe("reviewAgeLabel", () => {
  const reviewDay = "2026-12-25";

  it("counts overdue age from dueDate even when plannedDate is newer", () => {
    assert.deepEqual(
      reviewAgeLabel({ plannedDate: "2026-12-24", dueDate: "2026-12-23" }, reviewDay),
      { kind: "overdue", text: "Quá hạn 2 ngày" },
    );
  });

  it("uses dueDate alone when plannedDate is null", () => {
    assert.deepEqual(
      reviewAgeLabel({ plannedDate: null, dueDate: "2026-12-24" }, reviewDay),
      { kind: "overdue", text: "Quá hạn 1 ngày" },
    );
    assert.equal(reviewAgeLabel({ plannedDate: null, dueDate: "2026-12-25" }, reviewDay), null);
    assert.equal(reviewAgeLabel({ plannedDate: null, dueDate: "2026-12-28" }, reviewDay), null);
  });

  it("reports past plannedDate without saying Quá hạn", () => {
    assert.deepEqual(
      reviewAgeLabel({ plannedDate: "2026-12-24", dueDate: null }, reviewDay),
      { kind: "planned-past", text: "Dời từ 24/12" },
    );
    assert.deepEqual(
      reviewAgeLabel({ plannedDate: "2026-12-24", dueDate: "2026-12-28" }, reviewDay),
      { kind: "planned-past", text: "Dời từ 24/12" },
    );
    assert.deepEqual(
      reviewAgeLabel({ plannedDate: "2025-12-31", dueDate: null }, "2026-01-02"),
      { kind: "planned-past", text: "Dời từ 31/12/2025" },
    );
  });

  it("returns null for tasks planned today with no overdue dueDate", () => {
    assert.equal(reviewAgeLabel({ plannedDate: "2026-12-25", dueDate: null }, reviewDay), null);
    assert.equal(reviewAgeLabel({ plannedDate: "2026-12-25", dueDate: "2027-01-02" }, reviewDay), null);
  });
});
