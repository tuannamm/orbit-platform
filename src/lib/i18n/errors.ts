import { en } from "./en.ts";
import type { Messages } from "./en.ts";

export type ErrorKey = keyof typeof en.errors;
export type ErrorParams = Record<string, number>;
export function errorMessage(messages: Messages, key: ErrorKey, _params?: ErrorParams): string {
  void _params;
  return messages.errors[key];
}

export function isErrorKey(value: string): value is ErrorKey {
  return Object.hasOwn(en.errors, value);
}
