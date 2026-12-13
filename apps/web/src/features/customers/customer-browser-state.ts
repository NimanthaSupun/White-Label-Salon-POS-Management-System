import "server-only";
import {
  readWorkspaceState,
  writeWorkspaceState,
} from "@/features/workspace/browser-state";
import { customersPath } from "./customers";

export const readCustomerState = readWorkspaceState;

export function writeCustomerState(
  name: string,
  token: string,
  origin: string,
  value: unknown,
) {
  return writeWorkspaceState(name, token, origin, value, customersPath);
}
