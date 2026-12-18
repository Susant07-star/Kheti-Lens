import { describe, expect, it } from "vitest";
import {
  calculateLabelMix,
  LabelMixValidationError,
} from "@/lib/label-mix";

describe("calculateLabelMix", () => {
  it("scales only the photographed label rate without changing its unit", () => {
    expect(
      calculateLabelMix({
        labelRateAmount: 2,
        labelRateUnit: "ml",
        labelRateBasisLiters: 1,
        sprayerWaterLiters: 16,
      })
    ).toEqual({
      label_rate_amount: 2,
      label_rate_unit: "ml",
      label_rate_basis_liters: 1,
      sprayer_water_liters: 16,
      amount_to_add: 32,
      amount_unit: "ml",
    });
  });

  it("rejects unsupported units and non-positive values", () => {
    expect(() =>
      calculateLabelMix({
        labelRateAmount: 2,
        labelRateUnit: "teaspoon",
        labelRateBasisLiters: 1,
        sprayerWaterLiters: 16,
      })
    ).toThrow(LabelMixValidationError);
    expect(() =>
      calculateLabelMix({
        labelRateAmount: 2,
        labelRateUnit: "g",
        labelRateBasisLiters: 1,
        sprayerWaterLiters: 0,
      })
    ).toThrow(LabelMixValidationError);
  });
});
