import { API_KEY_ERRORS, API_KEY_STATUS_LABELS, API_SCOPE_OPTIONS, fromTehranInput, toTehranInput, validateApiKeyDraft, type ApiKeyScope, type ApiKeySummary, type ApiKeyStatus } from "./api-key-contract";

export type PanelDraft = { label: string; scopes: ApiKeyScope[]; expiresLocal: string };
export type ApiKeyPanelState = { canManage: boolean; keys: ApiKeySummary[]; draft: PanelDraft; editingId: string | null; secret: string; loading: boolean; busy: boolean; error: string; message: string };
type Options = { canManage: boolean; fetcher?: typeof fetch; confirmRevoke?: (label: string) => Promise<boolean>; copyText?: (value: string) => Promise<void> };
const defaultDraft = (): PanelDraft => ({ label: "اتصال گزارش‌گیری", scopes: ["warehouse:read"], expiresLocal: toTehranInput(new Date(Date.now() + 90 * 86400_000).toISOString()) });
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_RESPONSE");
  return value as Record<string, unknown>;
}
function safeMeta(value: unknown): ApiKeySummary {
  const key = object(value);
  const strings = ["id", "label", "prefix", "expiresAt", "createdAt", "revokedAt", "status"] as const;
  if (!strings.every((name) => typeof key[name] === "string") || !Object.hasOwn(API_KEY_STATUS_LABELS, key.status as string) || !Array.isArray(key.scopes) || !key.scopes.every((scope) => API_SCOPE_OPTIONS.some((option) => option.value === scope))) throw new Error("INVALID_RESPONSE");
  return { id: key.id as string, label: key.label as string, prefix: key.prefix as string, scopes: [...key.scopes] as ApiKeyScope[], expiresAt: key.expiresAt as string, createdAt: key.createdAt as string, revokedAt: key.revokedAt as string, status: key.status as ApiKeyStatus };
}

export function createApiKeyController(options: Options) {
  let state: ApiKeyPanelState = { canManage: options.canManage, keys: [], draft: defaultDraft(), editingId: null, secret: "", loading: false, busy: false, error: "", message: "" };
  let generation = 0;
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<ApiKeyPanelState>) => { state = { ...state, ...patch }; listeners.forEach((listener) => listener()); };
  const fail = (error: unknown) => {
    const code = error && typeof error === "object" && "message" in error ? String(error.message) : "";
    publish({ error: API_KEY_ERRORS[code] ?? "عملیات انجام نشد؛ اتصال را بررسی و دوباره تلاش کنید.", message: "" });
  };
  const fetcher = options.fetcher ?? fetch;
  async function request(method: string, payload?: unknown) {
    const response = await fetcher("/api/admin/api-keys", { method, cache: "no-store", credentials: "same-origin", headers: payload === undefined ? undefined : { "Content-Type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) });
    const result = object(await response.json());
    if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "FAILED");
    return result;
  }
  const replace = (value: unknown) => { const key = safeMeta(value); return [key, ...state.keys.filter((row) => row.id !== key.id)]; };
  const controller = {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    setDraft(patch: Partial<PanelDraft>) { if (!state.busy && !state.secret) publish({ draft: { ...state.draft, ...patch }, error: "", message: "" }); },
    toggleScope(scope: ApiKeyScope) { controller.setDraft({ scopes: state.draft.scopes.includes(scope) ? state.draft.scopes.filter((value) => value !== scope) : [...state.draft.scopes, scope] }); },
    async refresh() {
      if (!state.canManage || state.busy) return;
      const current = ++generation; publish({ loading: true, secret: "", error: "", message: "" });
      try { const result = await request("GET"); if (!Array.isArray(result.keys)) throw new Error("INVALID_RESPONSE"); if (current === generation) publish({ keys: result.keys.map(safeMeta) }); }
      catch (error) { if (current === generation) fail(error); }
      finally { if (current === generation) publish({ loading: false }); }
    },
    startEdit(id: string) {
      if (state.busy || state.secret) return;
      const key = state.keys.find((row) => row.id === id);
      if (!key || key.status === "revoked") return;
      publish({ editingId: id, secret: "", error: "", message: "", draft: { label: key.label, scopes: [...key.scopes], expiresLocal: key.expiresAt && Number.isFinite(Date.parse(key.expiresAt)) ? toTehranInput(key.expiresAt) : defaultDraft().expiresLocal } });
    },
    cancelEdit() { if (!state.busy) publish({ editingId: null, draft: defaultDraft(), secret: "", error: "", message: "" }); },
    async save() {
      if (!state.canManage || state.busy || state.loading || state.secret) return;
      let draft;
      try { draft = validateApiKeyDraft({ label: state.draft.label, scopes: state.draft.scopes, expiresAt: fromTehranInput(state.draft.expiresLocal) }); }
      catch (error) { fail(error); return; }
      const current = ++generation; const editingId = state.editingId; publish({ busy: true, secret: "", error: "", message: "" });
      try {
        const result = await request(editingId ? "PATCH" : "POST", editingId ? { id: editingId, ...draft } : draft);
        const secret = editingId ? "" : result.token;
        if (typeof secret !== "string" || (!editingId && !/^bpa_live_[a-f0-9]{48}$/.test(secret))) throw new Error("INVALID_RESPONSE");
        if (current === generation) publish({ keys: replace(result.apiKey), editingId: null, draft: defaultDraft(), secret, message: editingId ? "مشخصات کلید ذخیره شد." : "کلید ساخته شد؛ آن را همین حالا کپی و نگهداری کنید." });
      } catch (error) { if (current === generation) fail(error); }
      finally { if (current === generation) publish({ busy: false }); }
    },
    async revoke(id: string) {
      if (!state.canManage || state.busy || state.loading || state.secret) return;
      const key = state.keys.find((row) => row.id === id);
      if (!key || key.status === "revoked") return;
      const current = ++generation; publish({ busy: true, secret: "", error: "", message: "" });
      try {
        if (!options.confirmRevoke || !await options.confirmRevoke(key.label) || current !== generation) return;
        const result = await request("DELETE", { id });
        if (current === generation) publish({ keys: replace(result.apiKey), editingId: null, draft: defaultDraft(), message: "کلید لغو شد؛ اتصال آن دیگر مجاز نیست." });
      } catch (error) { if (current === generation) fail(error); }
      finally { if (current === generation) publish({ busy: false }); }
    },
    acknowledge() { publish({ secret: "", message: "کلید پنهان شد و دوباره قابل نمایش نیست." }); },
    async copy() {
      if (!state.secret) return;
      try { if (!options.copyText) throw new Error("NO_CLIPBOARD"); await options.copyText(state.secret); publish({ message: "کلید کپی شد؛ آن را در محل امن نگهداری کنید." }); }
      catch { publish({ error: "کپی خودکار ممکن نشد؛ کلید را از کادر انتخاب و کپی کنید." }); }
    },
    forget() { generation++; publish({ keys: [], secret: "", busy: false, loading: false, editingId: null, draft: defaultDraft(), error: "", message: "" }); },
  };
  return controller;
}
export type ApiKeyController = ReturnType<typeof createApiKeyController>;
