import { hoursDigits } from "./patterns";

// Pricing an offer: what one piece costs to make, and the price the app
// suggests for it, from what its materials cost, the hours it takes and
// what the maker's hour is worth. Money is in minor units of the workspace
// currency throughout.

/** Markups are kept to this many decimals, e.g. 12.5%. */
export const markupDigits = 2;

/** Where the hours to make a piece come from, best first. */
export type HoursSource =
  /** The maker set them on the offer. */
  | "offer"
  /** The average timed on finished projects from the offer's pattern. */
  | "projects"
  /** The estimate on the offer's pattern. */
  | "pattern";

/** The hours a piece takes, without the offer's own. */
export type EstimatedHours = {
  hours: number;
  source: Exclude<HoursSource, "offer">;
  /** For `projects`: how many finished projects were timed. */
  projects: number;
};

/** What an offer's price is worked out from. */
export type PricingInputs = {
  /** What one piece's materials cost, to the minor unit. */
  materialCost: number;
  /** The workspace's markup on materials, in percent. */
  materialsMarkup: number;
  /** Null when neither its pattern nor its projects say. */
  estimatedHours: EstimatedHours | null;
  /** Null until the maker sets one. */
  workspaceRate: number | null;
  /** The offer's own hours, instead of the estimate. */
  offerHours: number | null;
  /** The offer's own hourly rate, instead of the workspace's. */
  offerRate: number | null;
};

/** An offer's price, as worked out from its inputs. */
export type Pricing = {
  /** Null when nothing says how long a piece takes. */
  hours: number | null;
  hoursSource: HoursSource | null;
  /** Null when neither the offer nor the workspace has one. */
  hourlyRate: number | null;
  rateSource: "offer" | "workspace" | null;
  /** Hours × rate; null without either. */
  labour: number | null;
  /** Materials + labour; null without labour. */
  costToMake: number | null;
  /** Materials with the markup + labour; null without labour. */
  suggestedPrice: number | null;
};

/**
 * The hours and rate an offer is priced at, the offer's own first, and its
 * cost to make and suggested price at them, each rounded to the minor unit.
 */
export function priceOffer(inputs: PricingInputs): Pricing {
  const hours = inputs.offerHours ?? inputs.estimatedHours?.hours ?? null;
  const hoursSource: HoursSource | null =
    inputs.offerHours !== null
      ? "offer"
      : (inputs.estimatedHours?.source ?? null);
  const hourlyRate = inputs.offerRate ?? inputs.workspaceRate;
  const rateSource =
    inputs.offerRate !== null
      ? "offer"
      : inputs.workspaceRate !== null
        ? "workspace"
        : null;
  if (hours === null || hourlyRate === null) {
    return {
      hours,
      hoursSource,
      hourlyRate,
      rateSource,
      labour: null,
      costToMake: null,
      suggestedPrice: null,
    };
  }
  // In whole hundredths, so 0.1 hours or 15% don't round the wrong way.
  const hourHundredths = Math.round(hours * 10 ** hoursDigits);
  const labour = Math.round((hourHundredths * hourlyRate) / 10 ** hoursDigits);
  const markupScale = 100 * 10 ** markupDigits;
  const markup = Math.round(inputs.materialsMarkup * 10 ** markupDigits);
  const markedUp = Math.round(
    (inputs.materialCost * (markupScale + markup)) / markupScale,
  );
  return {
    hours,
    hoursSource,
    hourlyRate,
    rateSource,
    labour,
    costToMake: inputs.materialCost + labour,
    suggestedPrice: markedUp + labour,
  };
}

/** `hours` to the `hoursDigits` they are kept to. */
export function roundHours(hours: number): number {
  const scale = 10 ** hoursDigits;
  return Math.round(hours * scale) / scale;
}
