export interface ValidateFn {
  (data: unknown): boolean;
  errors?: { instancePath: string; message?: string }[] | null;
}
export const validateTimeline: ValidateFn;
export const validateAccess: ValidateFn;
