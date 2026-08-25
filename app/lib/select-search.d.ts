export type SelectSearchOption = {
  value: string;
  label: string;
  group?: string;
  disabled?: boolean;
};

export function shouldUseSelectSearch(attributes?: {
  searchableSelect?: string;
  nativeSelect?: string;
  disabled?: boolean;
  multiple?: boolean;
}): boolean;
export function normalizeSelectSearch(value: unknown): string;
export function filterSelectOptions<T extends SelectSearchOption>(options: T[], query: string, selectedValue?: string, limit?: number): { matches: T[]; total: number };
export function nextEnabledOptionIndex<T extends SelectSearchOption>(options: T[], currentIndex: number, direction: 1 | -1): number;
export function commitSelectValue(
  target: Pick<HTMLSelectElement, "value" | "dispatchEvent">,
  value: string,
  createEvent?: (type: "input" | "change") => Event,
): string;
