export const OFFICIAL_CRITERIA_GAP_MESSAGE =
  "BUSINESS-DATA-GAP / معیار رسمی موجود نیست — هیچ معیار کنترل‌شده جاری و ERP READY برای محصول و خانواده دقیق در دسترس نیست.";

const exactOfficialStatus = "Official Controlled Current";

export function resolveInProcessCriteria(product, templates = []) {
  const exactMatches = templates.filter(
    (template) =>
      template?.governanceStatus === exactOfficialStatus &&
      template?.ready === true &&
      String(template?.id || "").trim() &&
      template?.productId === product?.id &&
      template?.productFamily === product?.family,
  );
  const [exact] = exactMatches;
  const parameters = Array.isArray(exact?.parameters) ? exact.parameters : [];
  const parameterIds = parameters.map((parameter) => String(parameter?.id || "").trim());
  const hasValidParameters =
    parameters.length > 0 &&
    parameterIds.every(Boolean) &&
    new Set(parameterIds).size === parameterIds.length &&
    parameters.every((parameter) => ["pass_fail", "number"].includes(String(parameter?.resultType || "pass_fail")));
  if (exactMatches.length !== 1 || !hasValidParameters) {
    return {
      ready: false,
      templateId: "",
      templateName: "",
      parameters: [],
      message: OFFICIAL_CRITERIA_GAP_MESSAGE,
    };
  }
  return {
    ready: true,
    templateId: String(exact.id || ""),
    templateName: String(exact.name || ""),
    parameters,
    message: "",
  };
}

export function createProductionInspection(criteriaResolution, inspectionTime = "") {
  const ready = criteriaResolution?.ready === true;
  return {
    inspectionTime,
    cumulativeTotalCount: 0,
    sampleCount: 0,
    healthyCount: 0,
    rejectedCount: 0,
    result: "healthy",
    notes: "",
    criteriaTemplateId: ready ? String(criteriaResolution.templateId || "") : "",
    criteriaTemplateNameSnapshot: ready ? String(criteriaResolution.templateName || "") : "",
    parameterResults: ready
      ? (criteriaResolution.parameters || []).map((parameter) => ({
          criterionId: String(parameter.id || ""),
          criterionSnapshot: String(parameter.criterion || ""),
          specificationSnapshot: String(parameter.specification || ""),
          resultValue: "",
          status: "",
          notes: "",
        }))
      : [],
  };
}

export function applyProductionEditorAction(state, action) {
  const wasteRows = Array.isArray(state?.wasteRows) ? state.wasteRows : [];
  const inspections = Array.isArray(state?.inspections) ? state.inspections : [];
  if (action?.type === "add-waste") {
    return {
      ...state,
      wasteRows: [...wasteRows, action.row || { itemName: "", quantity: 0, reason: "" }],
      inspections,
    };
  }
  if (action?.type === "remove-waste") {
    return { ...state, wasteRows: wasteRows.filter((_, index) => index !== action.index), inspections };
  }
  if (action?.type === "add-inspection") {
    return {
      ...state,
      wasteRows,
      inspections: [
        ...inspections,
        action.row || createProductionInspection(action.criteriaResolution, action.inspectionTime || ""),
      ],
    };
  }
  if (action?.type === "remove-inspection") {
    return { ...state, wasteRows, inspections: inspections.filter((_, index) => index !== action.index) };
  }
  return { ...state, wasteRows, inspections };
}

export function choosePersonnelId(candidateId, activePersonnel = []) {
  const normalized = String(candidateId || "").trim();
  return activePersonnel.some((person) => String(person?.id || "") === normalized)
    ? normalized
    : "";
}

function nonnegativeInteger(value) {
  return Number.isInteger(value) && value >= 0;
}

function requiredParameter(parameter) {
  return parameter?.isRequired === true || Number(parameter?.isRequired) === 1;
}

export function deriveProductionParameterStatus(parameter, resultValue) {
  const value = String(resultValue ?? "").trim();
  if (String(parameter?.resultType || "pass_fail") !== "number" || !value) return "";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "";
  const minimum = parameter?.minValue == null ? null : Number(parameter.minValue);
  const maximum = parameter?.maxValue == null ? null : Number(parameter.maxValue);
  return (minimum == null || numeric >= minimum) && (maximum == null || numeric <= maximum)
    ? "healthy"
    : "rejected";
}

function validateParameterResult(parameter, result) {
  const resultType = String(parameter?.resultType || "pass_fail");
  const resultValue = String(result?.resultValue ?? "").trim();
  if (resultType === "number") {
    if (!resultValue) return { complete: false, valid: true, resultValue, status: "" };
    const status = deriveProductionParameterStatus(parameter, resultValue);
    return { complete: Boolean(status), valid: Boolean(status), resultValue, status };
  }
  const status = String(result?.status || "");
  return {
    complete: ["healthy", "rejected"].includes(status),
    valid: !status || ["healthy", "rejected"].includes(status),
    resultValue,
    status,
  };
}

export function validateProductionChildren({
  totalCount,
  operatorPersonnelId,
  wasteRows = [],
  inspections = [],
  criteriaResolution,
}) {
  if (!String(operatorPersonnelId || "").trim()) {
    return { ok: false, error: "انتخاب پرسنل فعال از Personnel Master الزامی است." };
  }
  if (!nonnegativeInteger(totalCount)) {
    return { ok: false, error: "تعداد کل تولید باید عدد صحیح نامنفی باشد." };
  }
  for (const [index, row] of wasteRows.entries()) {
    if (!String(row?.itemName || "").trim() || !nonnegativeInteger(row?.quantity)) {
      return { ok: false, error: `ردیف ضایعات ${index + 1} باید قلم و تعداد صحیح نامنفی داشته باشد.` };
    }
  }
  let previousCumulative = 0;
  for (const [index, row] of inspections.entries()) {
    const position = index + 1;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(row?.inspectionTime || ""))) {
      return { ok: false, error: `ساعت بازرسی ${position} معتبر نیست.` };
    }
    const counts = [
      row?.cumulativeTotalCount,
      row?.sampleCount,
      row?.healthyCount,
      row?.rejectedCount,
    ];
    if (!counts.every(nonnegativeInteger)) {
      return { ok: false, error: `شمارش‌های بازرسی ${position} باید عدد صحیح نامنفی باشند.` };
    }
    if (row.healthyCount + row.rejectedCount !== row.sampleCount) {
      return { ok: false, error: `جمع سالم و رد بازرسی ${position} باید با تعداد نمونه برابر باشد.` };
    }
    if (row.cumulativeTotalCount > totalCount) {
      return { ok: false, error: `تولید تجمعی بازرسی ${position} نمی‌تواند از کل تولید بیشتر باشد.` };
    }
    if (row.cumulativeTotalCount < previousCumulative) {
      return { ok: false, error: "تولید تجمعی بازرسی‌ها در ترتیب ثبت نباید نزولی باشد." };
    }
    if (!["healthy", "rejected"].includes(String(row.result || ""))) {
      return { ok: false, error: `نتیجه بازرسی ${position} فقط می‌تواند سالم یا ردشده باشد.` };
    }
    const templateId = String(row.criteriaTemplateId || "").trim();
    const parameterResults = Array.isArray(row.parameterResults) ? row.parameterResults : [];
    const hasCriteria = Boolean(templateId || parameterResults.length > 0);
    if (criteriaResolution?.ready !== true && hasCriteria) {
      return {
        ok: false,
        error:
          "ثبت پارامتر محصول تا تصویب و نگاشت معیار Official Controlled Current مسدود است.",
      };
    }
    if (criteriaResolution?.ready === true) {
      if (!templateId) {
        return { ok: false, error: `هویت قالب رسمی بازرسی ${position} الزامی است.` };
      }
      if (templateId !== String(criteriaResolution.templateId || "")) {
        return { ok: false, error: `قالب معیار بازرسی ${position} با نگاشت رسمی محصول تطابق ندارد.` };
      }
      const authoritative = new Map(
        (criteriaResolution.parameters || []).map((parameter) => [String(parameter.id || ""), parameter]),
      );
      const seen = new Set();
      for (const parameter of parameterResults) {
        const criterionId = String(parameter?.criterionId || "").trim();
        if (!criterionId || !authoritative.has(criterionId) || seen.has(criterionId)) {
          return { ok: false, error: `نتیجه بازرسی ${position} شامل معیار رسمی معتبر و یکتا نیست.` };
        }
        const normalized = validateParameterResult(authoritative.get(criterionId), parameter);
        if (!normalized.valid) return { ok: false, error: `نتیجه معیار رسمی بازرسی ${position} معتبر نیست.` };
        seen.add(criterionId);
      }
      const missingRequired = [...authoritative.entries()].find(
        ([criterionId, parameter]) => {
          if (!requiredParameter(parameter)) return false;
          const submitted = parameterResults.find(
            (result) => String(result?.criterionId || "").trim() === criterionId,
          );
          return !submitted || !validateParameterResult(parameter, submitted).complete;
        },
      );
      if (missingRequired) {
        return { ok: false, error: `نتیجه معیار رسمی الزامی بازرسی ${position} کامل نیست.` };
      }
    }
    previousCumulative = row.cumulativeTotalCount;
  }
  return { ok: true, error: "" };
}

export function canonicalizeProductionInspections(inspections = [], criteriaResolution) {
  if (criteriaResolution?.ready !== true) {
    return inspections.map((row) => ({
      ...row,
      criteriaTemplateId: "",
      criteriaTemplateNameSnapshot: "",
      parameterResults: [],
    }));
  }
  const authoritative = new Map(
    (criteriaResolution.parameters || []).map((parameter) => [String(parameter.id || ""), parameter]),
  );
  return inspections.map((row) => {
    const submitted = new Map(
      (row.parameterResults || []).map((result) => [String(result?.criterionId || ""), result]),
    );
    const parameterResults = [...authoritative.entries()].flatMap(([criterionId, parameter]) => {
      const result = submitted.get(criterionId);
      const normalized = validateParameterResult(parameter, result);
      if (!normalized.complete) return [];
      return [{
        criterionId,
        criterionSnapshot: String(parameter.criterion || ""),
        specificationSnapshot: String(parameter.specification || ""),
        resultValue: normalized.resultValue,
        status: normalized.status,
        notes: String(result?.notes || "").trim(),
      }];
    });
    return {
      ...row,
      criteriaTemplateId: String(criteriaResolution.templateId || ""),
      criteriaTemplateNameSnapshot: String(criteriaResolution.templateName || ""),
      parameterResults,
    };
  });
}
