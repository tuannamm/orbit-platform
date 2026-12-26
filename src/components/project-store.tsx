"use client";

import { createContext, useContext } from "react";

export type ProjectChoice = {
  id: string;
  name: string;
  status: "active" | "paused" | "done";
  stages: { id: string; name: string }[];
};
const Projects = createContext<ProjectChoice[]>([]);
export const ProjectProvider = Projects.Provider;
export function useProjectChoices() { return useContext(Projects); }
