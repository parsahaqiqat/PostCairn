export const core: string;
export const mail: string;
export const submission: string;
export const management: string;
export class MailError extends Error {
  constructor(type: string, status?: number);
  type: string;
  status: number;
}
export function basic(user: string, password: string): string;
export function mailClient(base: string, authorization: string): {
  call<T = Record<string, unknown>>(method: string, arguments_: Record<string, unknown>, capabilities?: string[]): Promise<T>;
  account(): Promise<{ id: string; name: string; username: string }>;
  fetch(path: string, init?: RequestInit): Promise<Response>;
};
export function changed<T>(result: Record<string, unknown>, operation: 'created' | 'updated' | 'destroyed', key: string): T;
