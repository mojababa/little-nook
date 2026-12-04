/** The stitch names of US patterns, or of UK ones. */
export const terminologies = ["us", "uk"] as const;

export type Terminology = (typeof terminologies)[number];

export function isTerminology(value: unknown): value is Terminology {
  return terminologies.includes(value as Terminology);
}
