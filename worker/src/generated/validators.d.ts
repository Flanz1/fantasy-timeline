export interface ValidateFn {
  (data: unknown): boolean;
  errors?: { instancePath: string; message?: string; keyword: string; params?: Record<string, unknown> }[] | null;
}
export const validateTimeline: ValidateFn;
export const validateAccess: ValidateFn;
