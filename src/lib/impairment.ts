export function calculateCashScenario(inputs: { delay: number; utilization: number; price: number }) {
  const { delay, utilization, price } = inputs;
  if (!Number.isFinite(delay) || delay < 0 || delay > 36 ||
      !Number.isFinite(utilization) || utilization < 0 || utilization > 100 ||
      !Number.isFinite(price) || price < 0 || price > 120) {
    throw new RangeError('Assumptions are outside the illustrative model range.');
  }
  const onlineMonths = 36 - delay;
  const revenue = Math.round(onlineMonths * 1_000_000 * utilization / 100 * price / 100);
  const operatingCosts = Math.round(onlineMonths * (200_000 + 250_000 * utilization / 100));
  const financingAndHoldingCosts = 36 * 350_000;
  return { onlineMonths, revenue, operatingCosts, financingAndHoldingCosts,
    cash: revenue - operatingCosts - financingAndHoldingCosts };
}
