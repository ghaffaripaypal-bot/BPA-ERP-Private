export const OFFICIAL_CRITERIA_GAP_MESSAGE: string;

export type ProductionInspectionRow = {
  inspectionTime: string;
  cumulativeTotalCount: number;
  sampleCount: number;
  healthyCount: number;
  rejectedCount: number;
  result: "healthy" | "rejected";
  notes?: string;
  criteriaTemplateId?: string;
  criteriaTemplateNameSnapshot?: string;
  parameterResults?: Array<{
    criterionId?: string;
    criterionSnapshot?: string;
    specificationSnapshot?: string;
    resultValue?: string;
    status?: "" | "healthy" | "rejected";
    notes?: string;
  }>;
};

export type ProductionWasteRow = {
  itemName: string;
  quantity: number;
  reason?: string;
};

export type ProductionCriteriaParameter = {
  id: string;
  criterion: string;
  specification: string;
  resultType?: "pass_fail" | "number";
  minValue?: number | null;
  maxValue?: number | null;
  unit?: string;
  isRequired?: boolean | number;
};

export type ProductionCriteriaResolution = {
  ready: boolean;
  templateId: string;
  templateName: string;
  parameters: ProductionCriteriaParameter[];
  message: string;
};

export function resolveInProcessCriteria(
  product: { id?: string; family?: string } | null | undefined,
  templates?: unknown[],
): ProductionCriteriaResolution;

export function createProductionInspection(
  criteriaResolution?: ProductionCriteriaResolution,
  inspectionTime?: string,
): ProductionInspectionRow;

export function applyProductionEditorAction(
  state: { wasteRows: ProductionWasteRow[]; inspections: ProductionInspectionRow[] },
  action: Record<string, unknown>,
): { wasteRows: ProductionWasteRow[]; inspections: ProductionInspectionRow[] };

export function choosePersonnelId(
  candidateId: string,
  activePersonnel?: Array<{ id?: string }>,
): string;

export function validateProductionChildren(input: {
  totalCount: number;
  operatorPersonnelId: string;
  wasteRows?: ProductionWasteRow[];
  inspections?: ProductionInspectionRow[];
  criteriaResolution?: ProductionCriteriaResolution;
}): { ok: boolean; error: string };

export function deriveProductionParameterStatus(
  parameter: ProductionCriteriaParameter,
  resultValue: string,
): "" | "healthy" | "rejected";

export function canonicalizeProductionInspections(
  inspections: ProductionInspectionRow[],
  criteriaResolution?: ProductionCriteriaResolution,
): ProductionInspectionRow[];
