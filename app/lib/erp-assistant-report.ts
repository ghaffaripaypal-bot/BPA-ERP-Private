export type AssistantReport = {
  title: string;
  readAt: string;
  sourceLabel: string;
  columns: { key: string; label: string; type: 'text' | 'number' | 'date' }[];
  rows: Record<string, string | number | null>[];
};
