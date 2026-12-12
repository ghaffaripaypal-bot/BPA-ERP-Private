// Display stored rates without the two-decimal rounding used for report minutes.
import {formatLocalNumber} from "../../lib/locale-format.mjs";
export function moduleRateBand(min: number, max: number) {
  return formatLocalNumber(min) + " تا " + formatLocalNumber(max);
}
