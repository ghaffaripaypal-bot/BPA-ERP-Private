export function InjectionMaterialRequestNotes({notes}: {notes?: string | null}) {
  if (!notes?.trim()) return null;

  return (
    <span className="injection-request-notes">
      <span className="injection-request-notes-label">توضیحات درخواست</span>
      <bdi dir="auto">{notes}</bdi>
    </span>
  );
}
