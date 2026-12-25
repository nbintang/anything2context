import { createContext, useContext } from "react";
import type { DashboardAuthStatus } from "@anything2context/core";
import { contextRequest } from "./context-api";
import { json } from "./workspace";

export const DashboardAuthContext = createContext<
  DashboardAuthStatus | undefined
>(undefined);
export const useDashboardAuth = () => useContext(DashboardAuthContext);

export function dashboardAuthAction(action: string, body = {}) {
  return contextRequest("/api/auth/" + action, json("POST", body));
}
