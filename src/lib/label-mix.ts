export type LabelRateUnit = "ml" | "g";

export interface LabelMixCalculation {
  label_rate_amount: number;
  label_rate_unit: LabelRateUnit;
  label_rate_basis_liters: number;
  sprayer_water_liters: number;
  amount_to_add: number;
  amount_unit: LabelRateUnit;
}

export class LabelMixValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LabelMixValidationError";
  }
}

function requirePositiveFinite(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new LabelMixValidationError(`${field} must be a positive number.`);
  }
  if (value > 100_000) {
    throw new LabelMixValidationError(`${field} is outside the supported range.`);
  }
  return value;
}

export function calculateLabelMix(input: {
  labelRateAmount: unknown;
  labelRateUnit: unknown;
  labelRateBasisLiters: unknown;
  sprayerWaterLiters: unknown;
}): LabelMixCalculation {
  const labelRateAmount = requirePositiveFinite(
    input.labelRateAmount,
    "label_rate_amount"
  );
  const labelRateBasisLiters = requirePositiveFinite(
    input.labelRateBasisLiters,
    "label_rate_basis_liters"
  );
  const sprayerWaterLiters = requirePositiveFinite(
    input.sprayerWaterLiters,
    "sprayer_water_liters"
  );
  if (input.labelRateUnit !== "ml" && input.labelRateUnit !== "g") {
    throw new LabelMixValidationError(
      "label_rate_unit must use the same printed unit: ml or g."
    );
  }

  const amountToAdd = Number(
    (
      (labelRateAmount * sprayerWaterLiters) /
      labelRateBasisLiters
    ).toFixed(6)
  );
  if (!Number.isFinite(amountToAdd) || amountToAdd <= 0) {
    throw new LabelMixValidationError("Calculated amount is invalid.");
  }

  return {
    label_rate_amount: labelRateAmount,
    label_rate_unit: input.labelRateUnit,
    label_rate_basis_liters: labelRateBasisLiters,
    sprayer_water_liters: sprayerWaterLiters,
    amount_to_add: amountToAdd,
    amount_unit: input.labelRateUnit,
  };
}
