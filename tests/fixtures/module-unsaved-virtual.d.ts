declare module "virtual:module-unsaved" {
  export function useUnsavedFormChanges(): {hasUnsavedFormChanges:boolean;discardUnsavedFormChanges:()=>void};
}
